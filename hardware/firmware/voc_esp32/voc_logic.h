#pragma once
/**
 * VOC / E-Nose — Pure Logic Helpers (Header-Only, Host & ESP32 Compatible)
 * =========================================================================
 * Contains side-effect-free security, parsing, encoding, and buffering logic
 * shared directly between `voc_esp32.ino` and host C++17 unit tests
 * (`hardware/firmware/tests/test_logic.cpp`).
 */

#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstring>

#ifndef ARDUINO
#include <string>
#endif

namespace voc_logic {

// ─── Semantic Versioning (CORE_SPEC 6.5) ─────────────────────
inline bool parseSemVer(const char* verStr, int& major, int& minor, int& patch) {
  if (!verStr || verStr[0] == '\0') return false;
  while (*verStr == 'v' || *verStr == 'V' || *verStr == ' ') verStr++;
  if (*verStr < '0' || *verStr > '9') return false;
  major = 0;
  minor = 0;
  patch = 0;
  int parsed = std::sscanf(verStr, "%d.%d.%d", &major, &minor, &patch);
  if (parsed < 2) return false;
  if (major < 0 || minor < 0 || patch < 0) return false;
  return true;
}

inline bool isNewerVersion(const char* remoteVer, const char* localVer) {
  int rMaj = 0, rMin = 0, rPat = 0;
  int lMaj = 0, lMin = 0, lPat = 0;
  if (!parseSemVer(remoteVer, rMaj, rMin, rPat)) return false;
  if (!parseSemVer(localVer, lMaj, lMin, lPat)) return false;
  if (rMaj > lMaj) return true;
  if (rMaj < lMaj) return false;
  if (rMin > lMin) return true;
  if (rMin < lMin) return false;
  return rPat > lPat;
}

// ─── F1: Strict OTA Origin Whitelist ─────────────────────────
// Requires exact HTTPS origin match followed immediately by '/' and a non-empty
// path with no whitespace or control characters. Rejects host-suffix bypasses
// (e.g. `...onrender.com.evil.com/x`) and userinfo bypasses (`...onrender.com@evil.com/`).
inline bool isTrustedOtaUrl(
    const char* url,
    const char* trustedOrigin = "https://voc-backend-api.onrender.com") {
  if (!url || !trustedOrigin) return false;
  if (std::strncmp(trustedOrigin, "https://", 8) != 0) return false;
  size_t originLen = std::strlen(trustedOrigin);
  while (originLen > 8 && trustedOrigin[originLen - 1] == '/') {
    originLen--;
  }
  if (originLen <= 8) return false;
  if (std::strncmp(url, trustedOrigin, originLen) != 0) return false;
  if (url[originLen] != '/' || url[originLen + 1] == '\0') return false;
  for (const unsigned char* p = reinterpret_cast<const unsigned char*>(url + originLen); *p; ++p) {
    if (*p <= 0x20 || *p == 0x7F) return false;
  }
  return true;
}

// ─── D6: Retryable HTTP Status Classification ────────────────
// Buffer only transport/network errors (<0), 408 Request Timeout,
// 429 Too Many Requests, and 5xx server errors. Drop 4xx client errors so
// bad/unauthorized frames are not re-sent forever.
inline bool shouldBufferHttpCode(int httpCode) {
  return httpCode < 0 || httpCode >= 500 || httpCode == 408 || httpCode == 429;
}

// ─── F8: Exact NU Captive-Portal SSID Match ──────────────────
inline bool isNuNetworkSsid(const char* ssid) {
  if (!ssid) return false;
  return std::strcmp(ssid, "@NU-WiFi") == 0 || std::strcmp(ssid, "NU-WiFi") == 0;
}

// ─── F8: RFC 3986 Percent-Encoding ───────────────────────────
template <typename AppendCharFn>
inline void urlEncodeAppend(const char* input, AppendCharFn&& appendChar) {
  if (!input) return;
  static const char HEX_DIGITS[] = "0123456789ABCDEF";
  for (const unsigned char* p = reinterpret_cast<const unsigned char*>(input); *p; ++p) {
    unsigned char c = *p;
    if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') ||
        (c >= '0' && c <= '9') || c == '-' || c == '_' || c == '.' || c == '~') {
      appendChar(static_cast<char>(c));
    } else {
      appendChar('%');
      appendChar(HEX_DIGITS[(c >> 4) & 0x0F]);
      appendChar(HEX_DIGITS[c & 0x0F]);
    }
  }
}

// ─── D7: HTML Escaping (XSS Defense for Web OTA Page) ────────
template <typename AppendStrFn, typename AppendCharFn>
inline void htmlEscapeAppend(const char* input, AppendStrFn&& appendStr, AppendCharFn&& appendChar) {
  if (!input) return;
  for (const char* p = input; *p; ++p) {
    switch (*p) {
      case '&':  appendStr("&amp;");  break;
      case '<':  appendStr("&lt;");   break;
      case '>':  appendStr("&gt;");   break;
      case '"':  appendStr("&quot;"); break;
      case '\'': appendStr("&#39;");  break;
      default:   appendChar(*p);      break;
    }
  }
}

// ─── H6: Derived mDNS / ArduinoOTA Hostname ──────────────────
template <typename AppendStrFn, typename AppendCharFn>
inline void makeOtaHostnameAppend(const char* boxId, AppendStrFn&& appendStr, AppendCharFn&& appendChar) {
  appendStr("airmon-");
  if (boxId && boxId[0] != '\0') {
    for (const char* p = boxId; *p; ++p) {
      char c = *p;
      if (c >= 'A' && c <= 'Z') appendChar(static_cast<char>(c - 'A' + 'a'));
      else if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-') appendChar(c);
      else appendChar('-');
    }
  } else {
    appendStr("box-001");
  }
}

#ifndef ARDUINO
inline std::string urlEncode(const char* input) {
  std::string out;
  if (input) out.reserve(std::strlen(input) * 3);
  urlEncodeAppend(input, [&out](char c) { out.push_back(c); });
  return out;
}

inline std::string htmlEscape(const char* input) {
  std::string out;
  if (input) out.reserve(std::strlen(input) + 16);
  htmlEscapeAppend(
      input,
      [&out](const char* s) { out.append(s); },
      [&out](char c) { out.push_back(c); });
  return out;
}

inline std::string makeOtaHostname(const char* boxId) {
  std::string out;
  makeOtaHostnameAppend(
      boxId,
      [&out](const char* s) { out.append(s); },
      [&out](char c) { out.push_back(c); });
  return out;
}
#endif

// ─── M-01..M-03: Sensor Circuit Physics & Calibration Helpers ──
// Converts factory eFuse-calibrated mV (from analogReadMilliVolts) back into
// normalized 12-bit ADC counts [0..4095] relative to 3.30V full scale so
// backend/frontend contracts stay uniform while eliminating SAR ADC non-linearity.
inline int milliVoltsToAdc12Bit(int mv, int vrefMv = 3300) {
  if (mv <= 0 || vrefMv <= 0) return 0;
  int scaled = static_cast<int>(std::lround((static_cast<double>(mv) * 4095.0) / static_cast<double>(vrefMv)));
  if (scaled < 0) return 0;
  if (scaled > 4095) return 4095;
  return scaled;
}

// Empirical on-board load resistances RL_board measured across AOUT-GND (unplugged) on BOX-001 (2026-12-14):
constexpr double MQ3_BOARD_RL_OHMS   = 8000.0;  // Multimeter AOUT-GND = 8.00 kOhm -> RL_eff = 6060.61 Ohm
constexpr double MQ2_BOARD_RL_OHMS   = 990.0;   // Multimeter AOUT-GND = 0.99 kOhm -> RL_eff = 952.29 Ohm
constexpr double MQ8_BOARD_RL_OHMS   = 980.0;   // Multimeter AOUT-GND = 0.98 kOhm -> RL_eff = 943.03 Ohm
constexpr double MQ135_BOARD_RL_OHMS = 980.0;   // Multimeter AOUT-GND = 0.98 kOhm -> RL_eff = 943.03 Ohm

inline constexpr double computeMqEffectiveRl(double boardRlOhms, double dividerTotalOhms = 25000.0) {
  return (boardRlOhms > 0.0 && dividerTotalOhms > 0.0)
             ? (boardRlOhms * dividerTotalOhms) / (boardRlOhms + dividerTotalOhms)
             : 7142.857142857;
}

// Reconstructs true MQ AOUT voltage (0..4.99V) behind external 10k/15k voltage divider (gain = 0.6).
inline double mqAdcToVaout(int adc, double dividerGain = 0.6, double vcVolts = 5.0) {
  if (adc <= 0 || dividerGain <= 0.0) return 0.0;
  double vAdc = (static_cast<double>(adc) / 4095.0) * 3.3;
  double vAout = vAdc / dividerGain;
  double maxV = vcVolts - 0.01;
  return (vAout > maxV) ? maxV : vAout;
}

// Computes true MQ sensing resistance Rs (Ohms) using effective load RL_eff = RL_board || 25k.
inline double mqAdcToRs(int adc, double rlEffOhms = 7142.857142857, double dividerGain = 0.6, double vcVolts = 5.0) {
  double vAout = mqAdcToVaout(adc, dividerGain, vcVolts);
  if (vAout <= 0.01) return 0.0;
  return rlEffOhms * ((vcVolts - vAout) / vAout);
}

// Sliding freshness TTL check for digital sensors (DHT22 / CCS811 / PMS5003):
// Returns true ONLY if at least one real hardware reading succeeded AND elapsed
// time since lastValidMs is within ttlMs (wraparound-safe unsigned subtraction).
// Prevents unplugged sensors from emitting synthetic fallback constants forever.
inline bool isSensorCacheFresh(
    bool hasEverRead,
    uint32_t lastValidMs,
    uint32_t nowMs,
    uint32_t ttlMs = 30000U) {
  if (!hasEverRead) return false;
  return static_cast<uint32_t>(nowMs - lastValidMs) <= ttlMs;
}

// Reconnect-safe offline transition check for I2C sensors (CCS811 / ADS1115):
// Prevents the instant-kill death loop where a sensor reconnects successfully
// (`isReady = true`), but its old `lastValidMs` is still > ttlMs ago so the very
// next loop marks it offline before it gets time to produce its first fresh sample.
// Requires BOTH (now - lastValidMs) > ttlMs AND (now - lastInitMs) > ttlMs.
inline bool shouldMarkSensorOffline(
    bool isReady,
    uint32_t lastValidMs,
    bool hasEverRead,
    uint32_t lastInitMs,
    uint32_t nowMs,
    uint32_t ttlMs = 30000U) {
  if (!isReady) return false;
  bool initGraceExpired = static_cast<uint32_t>(nowMs - lastInitMs) > ttlMs;
  if (!initGraceExpired) return false;
  if (!hasEverRead) return true;
  return static_cast<uint32_t>(nowMs - lastValidMs) > ttlMs;
}

// Computes true MiCS-6814 sensing resistance Rs (Ohms) with ADS1115 input impedance compensation:
//   1 / Rs = (V_DD - V_s) / (R_p * V_s) - (1 / R_in)
inline double micsMvToRs(int mv, double rpOhms, int vddMv = 3300, double adsRinOhms = 6000000.0) {
  if (mv <= 0 || rpOhms <= 0.0) return 0.0;
  double effVdd = (vddMv >= 2500 && vddMv <= 3600) ? static_cast<double>(vddMv) : 3300.0;
  double vs = static_cast<double>(mv);
  if (vs < 1.0) vs = 1.0;
  if (vs > effVdd - 5.0) vs = effVdd - 5.0;
  double gEq = (effVdd - vs) / (rpOhms * vs);
  double gIn = (adsRinOhms > 0.0) ? (1.0 / adsRinOhms) : 0.0;
  double gSensor = gEq - gIn;
  if (gSensor < 1e-9) gSensor = 1e-9;  // Cap at 1 GOhm
  return 1.0 / gSensor;
}

// ─── Offline Reading Ring Buffer ─────────────────────────────
template <typename T, size_t Capacity>
class OfflineRingBuffer {
 public:
  static_assert(Capacity > 0, "Capacity must be positive");

  void push(const T& item) {
    size_t idx = (head_ + count_) % Capacity;
    if (count_ == Capacity) {
      head_ = (head_ + 1) % Capacity;
    } else {
      count_++;
    }
    buf_[idx] = item;
  }

  bool peek(T& out) const {
    if (count_ == 0) return false;
    out = buf_[head_];
    return true;
  }

  bool pop(T& out) {
    if (count_ == 0) return false;
    out = buf_[head_];
    head_ = (head_ + 1) % Capacity;
    count_--;
    return true;
  }

  bool dropOldest() {
    if (count_ == 0) return false;
    head_ = (head_ + 1) % Capacity;
    count_--;
    return true;
  }

  void clear() {
    head_ = 0;
    count_ = 0;
  }

  size_t size() const { return count_; }
  constexpr size_t capacity() const { return Capacity; }
  bool empty() const { return count_ == 0; }
  bool full() const { return count_ == Capacity; }

 private:
  T buf_[Capacity] = {};
  size_t head_ = 0;
  size_t count_ = 0;
};

// L1 fail-safe latch: without hysteresis the fans switched every ~3 s because running them pulled
// TVOC back under the trigger. Trigger at >= triggerPpb, hold for minHoldMs, then release only after
// TVOC has stayed below releasePpb for belowMs. Invalid TVOC (negative/NaN) never counts as "clean",
// but a sensor that stays invalid for invalidCapMs releases the latch so fans cannot run forever.
// All times use uint32_t subtraction, so millis() rollover is safe.
struct FailSafeLatchConfig {
  float triggerPpb = 220.0f;
  float releasePpb = 180.0f;
  uint32_t minHoldMs = 60000U;
  uint32_t belowMs = 10000U;
  uint32_t invalidCapMs = 300000U;
};

class FailSafeLatch {
 public:
  FailSafeLatch() = default;
  explicit FailSafeLatch(const FailSafeLatchConfig& cfg) : cfg_(cfg) {}

  // Feed one TVOC sample; returns true while the fans must be forced ON.
  bool update(float tvocPpb, uint32_t nowMs) {
    const bool valid = tvocPpb >= 0.0f;  // false for NaN too
    if (!active_) {
      if (!valid || tvocPpb < cfg_.triggerPpb) return false;
      active_ = true;
      holdDone_ = false;
      below_ = false;
      sinceMs_ = nowMs;
      lastValidMs_ = nowMs;
      return true;
    }

    // Sticky, so a latch held longer than one millis() period does not restart the minimum hold.
    if ((uint32_t)(nowMs - sinceMs_) >= cfg_.minHoldMs) holdDone_ = true;

    if (!valid) {
      below_ = false;
      if ((uint32_t)(nowMs - lastValidMs_) >= cfg_.invalidCapMs) clear();
      return active_;
    }
    lastValidMs_ = nowMs;

    if (tvocPpb >= cfg_.releasePpb) {
      below_ = false;
      return true;
    }
    if (!below_) {
      below_ = true;
      belowSinceMs_ = nowMs;
    }
    if (holdDone_ && (uint32_t)(nowMs - belowSinceMs_) >= cfg_.belowMs) clear();
    return active_;
  }

  void clear() {
    active_ = false;
    holdDone_ = false;
    below_ = false;
  }

  bool active() const { return active_; }

 private:
  FailSafeLatchConfig cfg_;
  bool active_ = false;
  bool holdDone_ = false;
  bool below_ = false;
  uint32_t sinceMs_ = 0;
  uint32_t belowSinceMs_ = 0;
  uint32_t lastValidMs_ = 0;
};

}  // namespace voc_logic
