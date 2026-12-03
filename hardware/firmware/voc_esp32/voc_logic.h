#pragma once
/**
 * VOC / E-Nose — Pure Logic Helpers (Header-Only, Host & ESP32 Compatible)
 * =========================================================================
 * Contains side-effect-free security, parsing, encoding, and buffering logic
 * shared directly between `voc_esp32.ino` and host C++17 unit tests
 * (`hardware/firmware/tests/test_logic.cpp`).
 */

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

}  // namespace voc_logic
