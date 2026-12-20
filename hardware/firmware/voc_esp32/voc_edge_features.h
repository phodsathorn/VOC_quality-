#pragma once
// Edge ML feature extraction for the int8 model in voc_tinyml_int8_model.h.
//
// Must match extract_physics_features() in vocs-website/ml/train_regression_benchmark.py
// exactly, or the on-device prediction drifts from the trained model. The host test
// hardware/firmware/tests/test_edge_model.cpp checks this against Python output.
//
// Feature order (9): -ln(Rs/R_clean) for mq2, mq3, mq135, mq8, mics_co, no2, nh3,
//                    then log1p(pm25/100), log1p(tvoc/1000).
//
// The model is PASSIVE: its output is logged and reported only. It never drives fans,
// alarms or any factory equipment.

#include <cmath>
#include "voc_logic.h"
#include "voc_tinyml_int8_model.h"

namespace voc_edge {

// Same circuit constants as the Python trainer.
constexpr double VC_VOLTS = 5.0;
constexpr double VREF_VOLTS = 3.3;
constexpr double ADC_MAX = 4095.0;
constexpr double DIVIDER_TOTAL_OHMS = 25000.0;
constexpr double DIVIDER_GAIN = 15000.0 / DIVIDER_TOTAL_OHMS;  // 0.6
constexpr double MICS_RP_CO_OHMS = 100000.0;
constexpr double MICS_RP_NO2_OHMS = 10000.0;
constexpr double MICS_RP_NH3_OHMS = 100000.0;
// The pilot training CSV had no mics_vdd column, so training used 3300 mV.
// Keep the device on the same value until the model is retrained with measured VDD.
constexpr int TRAINING_MICS_VDD_MV = 3300;

// Python mq_adc_to_rs(): clamp ADC to [1, 4095] and Vaout to [0.02, 4.99] V.
inline double mqRsLikeTrainer(int adc, double boardRlOhms) {
  double rlEff = (boardRlOhms * DIVIDER_TOTAL_OHMS) / (boardRlOhms + DIVIDER_TOTAL_OHMS);
  double a = static_cast<double>(adc);
  if (a < 1.0) a = 1.0;
  if (a > ADC_MAX) a = ADC_MAX;
  double vAdc = (a / ADC_MAX) * VREF_VOLTS;
  double vAout = vAdc / DIVIDER_GAIN;
  if (vAout < 0.02) vAout = 0.02;
  if (vAout > VC_VOLTS - 0.01) vAout = VC_VOLTS - 0.01;
  return rlEff * ((VC_VOLTS - vAout) / vAout);
}

// Python clips MiCS mV to >= 1 instead of treating 0 as "no reading".
inline int atLeast1(int mv) { return mv < 1 ? 1 : mv; }

inline float negLnRatio(double rs, float rClean) {
  double ratio = rs / static_cast<double>(rClean);
  if (ratio < 1e-4) ratio = 1e-4;
  if (ratio > 1e4) ratio = 1e4;
  return static_cast<float>(-std::log(ratio));
}

inline float log1pScaled(float v, float scale) {
  double x = (v > 0.0f) ? static_cast<double>(v) : 0.0;
  return static_cast<float>(std::log1p(x / static_cast<double>(scale)));
}

// Returns false when an input the model needs is missing (negative = sensor offline).
inline bool computeFeatures(int mq2, int mq3, int mq135, int mq8,
                            int micsCo, int no2, int nh3,
                            float pm25, float tvoc,
                            float out[voc_tinyml::INPUT_DIM]) {
  static_assert(voc_tinyml::INPUT_DIM == 9, "Feature layout changed: update voc_edge_features.h");
  static_assert(voc_tinyml::RS_FEATURES == 7, "Rs feature layout changed: update voc_edge_features.h");
  if (micsCo < 0 || no2 < 0 || nh3 < 0) return false;
  const float* rc = voc_tinyml::R_CLEAN_OHMS;
  out[0] = negLnRatio(mqRsLikeTrainer(mq2, voc_logic::MQ2_BOARD_RL_OHMS), rc[0]);
  out[1] = negLnRatio(mqRsLikeTrainer(mq3, voc_logic::MQ3_BOARD_RL_OHMS), rc[1]);
  out[2] = negLnRatio(mqRsLikeTrainer(mq135, voc_logic::MQ135_BOARD_RL_OHMS), rc[2]);
  out[3] = negLnRatio(mqRsLikeTrainer(mq8, voc_logic::MQ8_BOARD_RL_OHMS), rc[3]);
  out[4] = negLnRatio(voc_logic::micsMvToRs(atLeast1(micsCo), MICS_RP_CO_OHMS, TRAINING_MICS_VDD_MV), rc[4]);
  out[5] = negLnRatio(voc_logic::micsMvToRs(atLeast1(no2), MICS_RP_NO2_OHMS, TRAINING_MICS_VDD_MV), rc[5]);
  out[6] = negLnRatio(voc_logic::micsMvToRs(atLeast1(nh3), MICS_RP_NH3_OHMS, TRAINING_MICS_VDD_MV), rc[6]);
  out[7] = log1pScaled(pm25, voc_tinyml::AUX_SCALE_PM25);
  out[8] = log1pScaled(tvoc, voc_tinyml::AUX_SCALE_TVOC);
  return true;
}

}  // namespace voc_edge
