// Host test: firmware edge-ML path (feature extraction + int8 MLP) must match the
// Python trainer on real pilot rows.
// Build: c++ -std=c++17 -Wall -Wextra -I../voc_esp32 test_edge_model.cpp -o /tmp/test_edge && /tmp/test_edge
#include <cmath>
#include <cstdio>
#include "voc_edge_features.h"
#include "edge_parity_vectors.h"

int main() {
  int failures = 0, checks = 0;
  const int n = sizeof(EDGE_PARITY_CASES) / sizeof(EDGE_PARITY_CASES[0]);
  double maxFeatDiff = 0.0, maxPredDiff = 0.0;
  for (int c = 0; c < n; ++c) {
    const EdgeParityCase& k = EDGE_PARITY_CASES[c];
    float feats[voc_tinyml::INPUT_DIM];
    bool ok = voc_edge::computeFeatures(k.mq2, k.mq3, k.mq135, k.mq8, k.mics_co, k.no2, k.nh3, k.pm25, k.tvoc, feats);
    ++checks;
    if (!ok) { std::printf("FAIL case %d: computeFeatures returned false\n", c); ++failures; continue; }
    for (int i = 0; i < voc_tinyml::INPUT_DIM; ++i) {
      double d = std::fabs(feats[i] - k.features[i]);
      if (d > maxFeatDiff) maxFeatDiff = d;
      ++checks;
      if (d > 1e-3) { std::printf("FAIL case %d feature %d: C++ %.6f vs Python %.6f\n", c, i, feats[i], k.features[i]); ++failures; }
    }
    float pred[voc_tinyml::OUTPUT_DIM];
    voc_tinyml::predictConcentrationsInt8(k.features, pred);
    for (int j = 0; j < voc_tinyml::OUTPUT_DIM; ++j) {
      double d = std::fabs(pred[j] - k.int8_pred[j]);
      if (d > maxPredDiff) maxPredDiff = d;
      ++checks;
      // Python uses per-batch activation scales only at calibration; inference scales are fixed
      // constants in the header, so allow rounding-level drift (1% of value or 2 ppm).
      double tol = std::fmax(2.0, 0.01 * std::fabs(k.int8_pred[j]));
      if (d > tol) { std::printf("FAIL case %d output %d: C++ %.4f vs Python %.4f\n", c, j, pred[j], k.int8_pred[j]); ++failures; }
    }
  }
  // An offline MiCS channel must disable the prediction instead of feeding garbage.
  float f[voc_tinyml::INPUT_DIM];
  ++checks;
  if (voc_edge::computeFeatures(400, 400, 400, 900, -1, 2000, 2000, 40.f, 10.f, f)) { std::printf("FAIL offline MiCS not rejected\n"); ++failures; }
  std::printf("edge model: %d cases, max feature diff %.2e, max output diff %.4f\n", n, maxFeatDiff, maxPredDiff);
  if (failures) { std::printf("%d / %d CHECKS FAILED\n", failures, checks); return 1; }
  std::printf("ALL %d EDGE MODEL CHECKS PASSED!\n", checks);
  return 0;
}
