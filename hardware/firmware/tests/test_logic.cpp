#include <cassert>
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

int main() {
  if (test_semver() != 0) return 1;
  if (test_ota_url_whitelist() != 0) return 1;
  if (test_http_buffering() != 0) return 1;
  if (test_nu_network_and_urlencode() != 0) return 1;
  if (test_html_escape_and_hostname() != 0) return 1;
  if (test_ring_buffer() != 0) return 1;
  std::printf("ALL %d ASSERTIONS PASSED!\n", g_passed);
  return 0;
}
