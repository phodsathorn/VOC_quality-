#include <cassert>
#include <cmath>
#include <cstdio>
#include <string>

#include "../voc_esp32/voc_logic.h"

using namespace voc_logic;

static int g_passed = 0;

#define CHECK(expr)                                                           \
  do {                                                                        \
    if (!(expr)) {                                                            \
      std::fprintf(stderr, "FAIL [%s:%d]: %s\n", __FILE__, __LINE__, #expr);  \
      return 1;                                                               \
    }                                                                         \
    g_passed++;                                                               \
  } while (0)

static int test_semver() {
  int maj = -1, min = -1, pat = -1;
  CHECK(parseSemVer("1.2.1", maj, min, pat) && maj == 1 && min == 2 && pat == 1);
  CHECK(parseSemVer("v2.10.3", maj, min, pat) && maj == 2 && min == 10 && pat == 3);
  CHECK(parseSemVer("V0.9.0", maj, min, pat) && maj == 0 && min == 9 && pat == 0);
  CHECK(parseSemVer(" 1.4", maj, min, pat) && maj == 1 && min == 4 && pat == 0);

  CHECK(!parseSemVer(nullptr, maj, min, pat));
  CHECK(!parseSemVer("", maj, min, pat));
  CHECK(!parseSemVer("abc", maj, min, pat));
  CHECK(!parseSemVer("1", maj, min, pat));
  CHECK(!parseSemVer("-1.2.3", maj, min, pat));

  CHECK(isNewerVersion("1.2.2", "1.2.1"));
  CHECK(isNewerVersion("1.3.0", "1.2.9"));
  CHECK(isNewerVersion("2.0.0", "1.9.9"));
  CHECK(isNewerVersion("v1.2.2", "1.2.1"));
  CHECK(!isNewerVersion("1.2.1", "1.2.1"));
  CHECK(!isNewerVersion("1.2.0", "1.2.1"));
  CHECK(!isNewerVersion("0.9.9", "1.0.0"));
  CHECK(!isNewerVersion("invalid", "1.2.1"));
  CHECK(!isNewerVersion("1.2.2", "invalid"));
  return 0;
}

static int test_ota_url_whitelist() {
  const char* origin = "https://voc-backend-api.onrender.com";

  // Valid trusted URLs
  CHECK(isTrustedOtaUrl("https://voc-backend-api.onrender.com/api/ota/download/1.2.2", origin));
  CHECK(isTrustedOtaUrl("https://voc-backend-api.onrender.com/fw.bin?token=abc", origin));
  CHECK(isTrustedOtaUrl("https://voc-backend-api.onrender.com/a", "https://voc-backend-api.onrender.com/"));

  // F1 evil-host bypass cases (must ALL be rejected)
  CHECK(!isTrustedOtaUrl("https://voc-backend-api.onrender.com.evil.com/x", origin));
  CHECK(!isTrustedOtaUrl("https://voc-backend-api.onrender.com.attacker.io/fw.bin", origin));
  CHECK(!isTrustedOtaUrl("https://voc-backend-api.onrender.com@evil.com/fw.bin", origin));
  CHECK(!isTrustedOtaUrl("https://voc-backend-api.onrender.com:8443/fw.bin", origin));
  CHECK(!isTrustedOtaUrl("https://voc-backend-api.onrender.com?evil=1", origin));
  CHECK(!isTrustedOtaUrl("https://voc-backend-api.onrender.com#evil", origin));

  // Protocol / bare-origin / embedded-origin / control-char cases
  CHECK(!isTrustedOtaUrl("http://voc-backend-api.onrender.com/api/ota/fw.bin", origin));
  CHECK(!isTrustedOtaUrl("https://voc-backend-api.onrender.com", origin));
  CHECK(!isTrustedOtaUrl("https://voc-backend-api.onrender.com/", origin));
  CHECK(!isTrustedOtaUrl("https://evil.com/https://voc-backend-api.onrender.com/fw.bin", origin));
  CHECK(!isTrustedOtaUrl("https://voc-backend-api.onrender.com/fw.bin\r\nX-Test: 1", origin));
  CHECK(!isTrustedOtaUrl("https://voc-backend-api.onrender.com/fw bin", origin));
  CHECK(!isTrustedOtaUrl(nullptr, origin));
  CHECK(!isTrustedOtaUrl("", origin));
  CHECK(!isTrustedOtaUrl("https://voc-backend-api.onrender.com/fw.bin", "http://voc-backend-api.onrender.com"));
  CHECK(!isTrustedOtaUrl("https://voc-backend-api.onrender.com/fw.bin", "https://"));
  return 0;
}

static int test_http_buffering() {
  // Retryable codes -> buffer
  CHECK(shouldBufferHttpCode(-1));
  CHECK(shouldBufferHttpCode(-11));
  CHECK(shouldBufferHttpCode(408));
  CHECK(shouldBufferHttpCode(429));
  CHECK(shouldBufferHttpCode(500));
  CHECK(shouldBufferHttpCode(502));
  CHECK(shouldBufferHttpCode(503));
  CHECK(shouldBufferHttpCode(504));

  // Non-retryable / success / 4xx client errors -> do NOT buffer
  CHECK(!shouldBufferHttpCode(200));
  CHECK(!shouldBufferHttpCode(201));
  CHECK(!shouldBufferHttpCode(301));
  CHECK(!shouldBufferHttpCode(302));
  CHECK(!shouldBufferHttpCode(400));
  CHECK(!shouldBufferHttpCode(401));
  CHECK(!shouldBufferHttpCode(403));
  CHECK(!shouldBufferHttpCode(404));
  CHECK(!shouldBufferHttpCode(422));
  return 0;
}

static int test_nu_network_and_urlencode() {
  CHECK(isNuNetworkSsid("@NU-WiFi"));
  CHECK(isNuNetworkSsid("NU-WiFi"));
  CHECK(!isNuNetworkSsid("NU-Guest"));
  CHECK(!isNuNetworkSsid("@NU-WiFi-Evil"));
  CHECK(!isNuNetworkSsid("MyNUWiFi"));
  CHECK(!isNuNetworkSsid("NU"));
  CHECK(!isNuNetworkSsid(""));
  CHECK(!isNuNetworkSsid(nullptr));

  CHECK(urlEncode("abcXYZ019-_.~") == "abcXYZ019-_.~");
  CHECK(urlEncode("a&b=c+d%e f") == "a%26b%3Dc%2Bd%25e%20f");
  CHECK(urlEncode("p@ss/w?r#d!") == "p%40ss%2Fw%3Fr%23d%21");
  CHECK(urlEncode("") == "");
  CHECK(urlEncode(nullptr) == "");
  return 0;
}

static int test_html_escape_and_hostname() {
  CHECK(htmlEscape("<script>alert(\"x\")</script>&'ok'") ==
        "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&amp;&#39;ok&#39;");
  CHECK(htmlEscape("SafeSSID_2.4G") == "SafeSSID_2.4G");
  CHECK(htmlEscape(nullptr) == "");

  CHECK(makeOtaHostname("BOX-001") == "airmon-box-001");
  CHECK(makeOtaHostname("LAB_02/A") == "airmon-lab-02-a");
  CHECK(makeOtaHostname("") == "airmon-box-001");
  CHECK(makeOtaHostname(nullptr) == "airmon-box-001");
  return 0;
}

static int test_ring_buffer() {
  OfflineRingBuffer<int, 3> rb;
  CHECK(rb.empty());
  CHECK(!rb.full());
  CHECK(rb.size() == 0);
  CHECK(rb.capacity() == 3);

  int out = -1;
  CHECK(!rb.peek(out));
  CHECK(!rb.pop(out));

  rb.push(10);
  rb.push(20);
  CHECK(rb.size() == 2);
  CHECK(!rb.full());
  CHECK(rb.peek(out) && out == 10);

  rb.push(30);
  CHECK(rb.full());
  CHECK(rb.size() == 3);

  // Overflow: overwrites oldest (10), retains 20, 30, 40
  rb.push(40);
  CHECK(rb.full());
  CHECK(rb.size() == 3);
  CHECK(rb.peek(out) && out == 20);

  // Overflow again: overwrites 20, retains 30, 40, 50
  rb.push(50);
  CHECK(rb.pop(out) && out == 30);
  CHECK(rb.pop(out) && out == 40);
  CHECK(rb.size() == 1);

  // Push after wraparound
  rb.push(60);
  rb.push(70);
  CHECK(rb.full());
  CHECK(rb.dropOldest());
  CHECK(rb.pop(out) && out == 60);
  CHECK(rb.pop(out) && out == 70);
  CHECK(rb.empty());
  CHECK(!rb.dropOldest());

  rb.push(99);
  rb.clear();
  CHECK(rb.empty());
  CHECK(rb.size() == 0);
  return 0;
}

static int test_circuit_physics() {
  // eFuse mV -> 12-bit ADC scaling
  CHECK(milliVoltsToAdc12Bit(0) == 0);
  CHECK(milliVoltsToAdc12Bit(-15) == 0);
  CHECK(milliVoltsToAdc12Bit(3300) == 4095);
  CHECK(milliVoltsToAdc12Bit(3600) == 4095);
  CHECK(milliVoltsToAdc12Bit(1650) == 2048);

  // MQ 10k/15k divider inverse (gain = 0.6): V_ADC = 1.8V (ADC ~ 2234) -> V_AOUT = 3.0V
  double vAout = mqAdcToVaout(2234);
  CHECK(std::fabs(vAout - 3.000) < 0.01);
  // At V_AOUT = 2.5V (ADC ~ 1861), Rs == RL_eff (~7142.86 Ohms)
  double rsMid = mqAdcToRs(1861);
  CHECK(std::fabs(rsMid - 7142.86) < 25.0);
  // High saturation clamps safely below 5.0V with non-negative Rs
  CHECK(mqAdcToVaout(4095) <= 4.9901);
  CHECK(mqAdcToRs(4095) > 0.0);

  // MiCS-6814 Pull-up + ADS1115 R_in (6 MOhm) compensation
  // NO2 empirical verification: Rp = 10 kOhm, V0 = 892 mV, VDD = 3300 mV -> R0 ~ 3704 Ohms
  double r0No2 = micsMvToRs(892, 10000.0, 3300, 6000000.0);
  CHECK(std::fabs(r0No2 - 3704.0) < 10.0);

  // High-impedance CO channel: Rp = 100 kOhm, V0 = 2800 mV, VDD = 3300 mV
  // Without R_in comp: 100k * (2800 / 500) = 560 kOhm
  // With 6 MOhm R_in comp: 1 / (1/560k - 1/6000k) = 617.6 kOhm (> 560k!)
  double r0CoNoComp = micsMvToRs(2800, 100000.0, 3300, 0.0);
  double r0CoComp = micsMvToRs(2800, 100000.0, 3300, 6000000.0);
  CHECK(std::fabs(r0CoNoComp - 560000.0) < 50.0);
  CHECK(r0CoComp > 615000.0 && r0CoComp < 620000.0);

  // Ratiometric A3 V_DD tracking (e.g., 3260 mV vs 3300 mV changes numerator properly)
  double r0CoLowVdd = micsMvToRs(2800, 100000.0, 3260, 6000000.0);
  CHECK(r0CoLowVdd > r0CoComp);

  // Empirical BOX-001 MQ board load resistances (8.00k, 0.99k, 0.98k, 0.98k || 25k)
  CHECK(std::fabs(voc_logic::computeMqEffectiveRl(voc_logic::MQ3_BOARD_RL_OHMS) - 6060.61) < 0.05);
  CHECK(std::fabs(voc_logic::computeMqEffectiveRl(voc_logic::MQ2_BOARD_RL_OHMS) - 952.29) < 0.05);
  CHECK(std::fabs(voc_logic::computeMqEffectiveRl(voc_logic::MQ8_BOARD_RL_OHMS) - 943.03) < 0.05);
  CHECK(std::fabs(voc_logic::computeMqEffectiveRl(voc_logic::MQ135_BOARD_RL_OHMS) - 943.03) < 0.05);

  // Sensor freshness cache TTL (prevents infinite fake 25C/55% or 10ppb/400ppm on unplugged DHT22/CCS811)
  CHECK(!voc_logic::isSensorCacheFresh(false, 0UL, 1000UL, 30000UL));
  CHECK(voc_logic::isSensorCacheFresh(true, 10000UL, 39999UL, 30000UL));
  CHECK(!voc_logic::isSensorCacheFresh(true, 10000UL, 40001UL, 30000UL));
  // millis() 32-bit uint32_t wraparound safety (identical across 32-bit ESP32 & 64-bit host)
  uint32_t nearMax = 0xFFFFFFFFU - 5000U;
  uint32_t afterWrap = 10000U;  // elapsed = 15001 ms <= 30000 ms
  CHECK(voc_logic::isSensorCacheFresh(true, nearMax, afterWrap, 30000U));

  // Regression: CCS811 reconnect-then-instant-kill loop prevention (shouldMarkSensorOffline)
  // 1. Sensor was valid at t=10s, dropped offline at t=45s, reconnected at t=60s (`lastInitMs=60000`):
  //    At t=60.5s (`nowMs=60500`), old `lastValidMs=10000` is >30s old, BUT init grace (500ms <= 30s) MUST keep it alive!
  CHECK(!voc_logic::shouldMarkSensorOffline(true, 10000U, true, 60000U, 60500U, 30000U));
  CHECK(!voc_logic::shouldMarkSensorOffline(true, 10000U, true, 60000U, 90000U, 30000U));
  // 2. If still no fresh sample >30s AFTER reconnect (t=90.001s), NOW mark offline so retry loop can try again.
  CHECK(voc_logic::shouldMarkSensorOffline(true, 10000U, true, 60000U, 90001U, 30000U));
  // 3. If a fresh sample arrived at t=62s after reconnect, keep alive at t=91s (29s since sample), offline at t=93s.
  CHECK(!voc_logic::shouldMarkSensorOffline(true, 62000U, true, 60000U, 91000U, 30000U));
  CHECK(voc_logic::shouldMarkSensorOffline(true, 62000U, true, 60000U, 93000U, 30000U));
  // 4. Never-read sensor right after boot (t=5s) stays alive during grace, offline after >30s with 0 samples.
  CHECK(!voc_logic::shouldMarkSensorOffline(true, 0U, false, 0U, 5000U, 30000U));
  CHECK(voc_logic::shouldMarkSensorOffline(true, 0U, false, 0U, 31000U, 30000U));
  // 5. Already offline sensor returns false.
  CHECK(!voc_logic::shouldMarkSensorOffline(false, 0U, true, 0U, 100000U, 30000U));
  return 0;
}

static int test_fail_safe_latch() {
  using voc_logic::FailSafeLatch;
  // Trigger threshold; invalid samples never trigger
  FailSafeLatch t;
  CHECK(!t.update(219.9f, 0U));
  CHECK(!t.update(-1.0f, 1000U));
  CHECK(!t.update(NAN, 2000U));
  CHECK(t.update(220.0f, 3000U));
  CHECK(t.active());

  // Minimum hold: clean air from t=3 s still keeps fans on until 60 s
  FailSafeLatch h;
  CHECK(h.update(830.0f, 0U));
  CHECK(h.update(20.0f, 3000U));
  CHECK(h.update(20.0f, 59999U));
  CHECK(!h.update(20.0f, 60000U));

  // Chatter seen on 2026-12-23 (160 <-> 830 ppb every 3 s) and around 220: never switches off
  FailSafeLatch c;
  bool stayedOn = true;
  for (uint32_t i = 0; i < 200; ++i) stayedOn = c.update((i % 2) ? 160.0f : 830.0f, i * 3000U) && stayedOn;
  CHECK(stayedOn);
  FailSafeLatch e;
  stayedOn = true;
  for (uint32_t i = 0; i < 200; ++i) stayedOn = e.update((i % 2) ? 219.0f : 221.0f, i * 3000U) && stayedOn;
  CHECK(stayedOn);

  // Release needs 10 s continuously below 180 ppb; 180 itself resets the window
  FailSafeLatch r;
  CHECK(r.update(300.0f, 0U));
  CHECK(r.update(200.0f, 70000U));
  CHECK(r.update(179.0f, 73000U));
  CHECK(r.update(180.0f, 80000U));
  CHECK(r.update(179.0f, 81000U));
  CHECK(r.update(179.0f, 90999U));
  CHECK(!r.update(179.0f, 91000U));
  CHECK(!r.update(200.0f, 94000U));
  CHECK(r.update(220.0f, 97000U));

  // Invalid TVOC: restarts the clean window, releases only at the 5 min cap
  FailSafeLatch v;
  CHECK(v.update(300.0f, 0U));
  CHECK(v.update(100.0f, 65000U));
  CHECK(v.update(-1.0f, 70000U));
  CHECK(v.update(100.0f, 76000U));
  CHECK(v.update(-1.0f, 80000U));
  CHECK(v.update(NAN, 375999U));
  CHECK(!v.update(-1.0f, 376000U));
  CHECK(!v.update(-1.0f, 379000U));

  // clear() (manual override) drops the latch at once
  FailSafeLatch m;
  CHECK(m.update(300.0f, 0U));
  m.clear();
  CHECK(!m.active());
  CHECK(!m.update(200.0f, 3000U));

  // millis() rollover inside hold, clean window and invalid cap
  const uint32_t s = 0xFFFFFFFFU - 5000U;
  FailSafeLatch w;
  CHECK(w.update(300.0f, s));
  CHECK(w.update(100.0f, s + 3000U));
  CHECK(w.update(100.0f, s + 59999U));
  CHECK(!w.update(100.0f, s + 60000U));
  FailSafeLatch x;
  CHECK(x.update(300.0f, s));
  CHECK(x.update(-1.0f, s + 299999U));
  CHECK(!x.update(-1.0f, s + 300000U));

  // Latched for a full millis() period: the minimum hold must not restart
  FailSafeLatch l;
  CHECK(l.update(300.0f, 1000U));
  CHECK(l.update(300.0f, 0x80000000U));
  CHECK(l.update(100.0f, 2000U));
  CHECK(!l.update(100.0f, 12000U));
  return 0;
}

int main() {
  if (test_semver() != 0) return 1;
  if (test_ota_url_whitelist() != 0) return 1;
  if (test_http_buffering() != 0) return 1;
  if (test_nu_network_and_urlencode() != 0) return 1;
  if (test_html_escape_and_hostname() != 0) return 1;
  if (test_ring_buffer() != 0) return 1;
  if (test_circuit_physics() != 0) return 1;
  if (test_fail_safe_latch() != 0) return 1;
  std::printf("ALL %d ASSERTIONS PASSED!\n", g_passed);
  return 0;
}
