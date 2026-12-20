/**
 * VOC / E-Nose — ESP32 Firmware (Circuit Design v2)
 * ====================================================
 * สอดคล้องกับสถาปัตยกรรม Circuit Design v2 และ voc_quality:
 * - CCS811 (Bus #1 Hardware I2C: SDA=21, SCL=22, Addr=0x5B/0x5A) -> TVOC, eCO2
 * - ADS1115 (Bus #2 TwoWire(1): SDA=32, SCL=13, Addr=0x48) -> MiCS-6814 (A0=CO, A1=NO2, A2=NH3 ในหน่วย mV)
 * - PMS5003 (UART2: RX=16, TX=17, SET=23) -> PM2.5
 * - DHT22 (GPIO 27) -> Temp, RH
 * - MQ Sensors (ADC1 3.3V) -> MQ-2(33), MQ-3(36), MQ-8(34), MQ-135(39)
 * - Fans / Relays (Active-LOW + High-Z OFF) -> Fan1 Intake (GPIO 25), Fan2 Exhaust (GPIO 26), Fan3 Sample Chamber Aux (GPIO 4)
 *
 * Dependencies (Arduino Library Manager):
 * - ArduinoJson @ 7.x
 * - DHT sensor library (Adafruit)
 * - Adafruit CCS811 Library
 * - Adafruit ADS1X15
 * - Adafruit PM25 AQI Sensor (สำหรับ PMS5003)
 */

#include <WiFi.h>
#include <WiFiMulti.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <Wire.h>
#include <DHT.h>
#include <Adafruit_CCS811.h>
#include <Adafruit_ADS1X15.h>
#include <Adafruit_PM25AQI.h>
#include <ArduinoOTA.h>
#include <ESPmDNS.h>
#include <WebServer.h>
#include <Update.h>
#include <HTTPUpdate.h>
#include <esp_ota_ops.h>
#include <esp_task_wdt.h>
#include <time.h>
#include "soc/soc.h"
#include "soc/rtc_cntl_reg.h"
#include "voc_logic.h"
// Edge ML (passive): int8 MLP trained off-device, see vocs-website/ml/train_edge_pilot.py.
// Output is logged and reported only; it never drives fans, alarms or factory equipment.
#include "voc_edge_features.h"

// F2 & SEC-02: Verify TLS certificate chain on Cloud OTA & HTTPS API traffic using ISRG/GTS root CAs.
// Set to 0 only for local lab debugging against a self-signed server.
#ifndef OTA_TLS_VERIFY
  #define OTA_TLS_VERIFY 1
#endif
#ifndef API_TLS_VERIFY
  #define API_TLS_VERIFY 1
#endif
#if OTA_TLS_VERIFY || API_TLS_VERIFY
  #include "ota_ca_bundle.h"
#endif

#if __has_include("secrets.h")
  #include "secrets.h"  // Local-only Wi-Fi credentials; see secrets.example.h
#else
  #include "secrets.example.h"
#endif

#ifndef OTA_USERNAME
  #define OTA_USERNAME "admin"
#endif
#ifndef OTA_PASSWORD
  #define OTA_PASSWORD "CHANGE_TO_STRONG_PASSWORD"
#endif
#ifndef DEVICE_BOX_ID
  #define DEVICE_BOX_ID "BOX-001"
#endif

// ─── Fans / Relays (3-Fan Experiment Configuration) ──────────
#define FAN_INTAKE    25     // พัดลมตัวที่ 1 (IN1 - GPIO 25): ดูดไอสารเข้า / Transfer Fan
#define FAN_EXHAUST   26     // พัดลมตัวที่ 2 (IN2 - GPIO 26): ระบายอากาศออก / Exhaust Fan
#define FAN_AUX       4      // พัดลมตัวที่ 3 (IN3 - GPIO 4): พัดลมเสริม / Chamber Circulation Fan

// ─── Data Structure ──────────────────────────────────────────
struct SensorData {
  float temp, rh, pm25, pm10, tvoc, eco2;
  int   mq2, mq3, mq3_spread, mq135, mq8, mics_co, no2, nh3, mics_vdd;
};

WebServer server(80);
const char* FIRMWARE_VER = "1.4.0";
const char* HW_REV       = "PROTO";
const char* BOX_ID       = DEVICE_BOX_ID;
unsigned long packetSeqNo = 0;

// ─── Phase 7: Hardware Watchdog, Local L1 Fail-safe & Offline Ring Buffer ──
const uint32_t WDT_TIMEOUT_SEC       = 30;
const float    L1_CRITICAL_TVOC_PPB  = 220.0f;
bool           fanBoostActive        = false;
unsigned long  fanBoostUntilMs       = 0;

// สถานะพัดลมทั้ง 3 ตัวสำหรับการทดลองและมอนิเตอร์ผ่านเว็บ
bool           fan1State             = false;  // GPIO 25 (IN1) เริ่มต้นปิดไว้เพื่อความปลอดภัย
bool           fan2State             = false;  // GPIO 26 (IN2)
bool           fan3State             = false;  // GPIO 4  (IN3)
bool           fanManualOverride     = false;  // เปิดโหมดควบคุมพัดลมจากการทดลองบนหน้าเว็บ
bool           fanRelayActiveLow     = true;   // true = Active LOW + High-Z OFF (สำหรับบอร์ดรีเลย์ 5V สีน้ำเงิน 4 ช่องกับ ESP32 3.3V)
// เก็บสถานะก่อนเข้า FAN_BOOST ชั่วคราว เพื่อคืนค่าเดิมหลังหมดเวลา Boost
bool           savedPreBoostValid    = false;
bool           savedPreBoostF1       = false;
bool           savedPreBoostF2       = false;
bool           savedPreBoostF3       = false;
bool           savedPreBoostManual   = false;

bool           otaEnabled            = false;
bool           hasFailedOta          = false;
String         lastFailedOtaVer      = "";
unsigned long  lastFailedOtaMs       = 0;
const unsigned long OTA_FAIL_BACKOFF_MS = 10UL * 60UL * 1000UL;  // 10-minute backoff per failed OTA version

const int OFFLINE_BUF_CAPACITY = 20;
voc_logic::OfflineRingBuffer<SensorData, OFFLINE_BUF_CAPACITY> offlineBuf;

void pushOfflineReading(const SensorData& d) {
  offlineBuf.push(d);
}

// ขับขา Relay ให้ตัดขาด 100% บนบอร์ดรีเลย์ 5V Active LOW เมื่อใช้กับ ESP32 (3.3V):
// - สั่งเปิด (ON): ตั้งเป็น OUTPUT + LOW (0V) -> ดึงกระแส Optocoupler รีเลย์ดูดทันที
// - สั่งปิด (OFF): ตั้งเป็น INPUT (High-Z / ปล่อยลอย เหมือนดึงสายออก) -> ตัดกระแสรั่วจาก 5V ขาดสนิท 100%!
void writeRelayPin(uint8_t pin, bool turnOn) {
  if (fanRelayActiveLow) {
    if (turnOn) {
      pinMode(pin, OUTPUT);
      digitalWrite(pin, LOW);
    } else {
      pinMode(pin, INPUT);
    }
  } else {
    pinMode(pin, OUTPUT);
    digitalWrite(pin, turnOn ? HIGH : LOW);
  }
}

void setFanRelayPolarity(bool activeLow) {
  if (fanRelayActiveLow == activeLow) return;
  // Transition all relay GPIOs to High-Z INPUT before flipping polarity to prevent unintended relay actuation.
  pinMode(FAN_INTAKE, INPUT);
  pinMode(FAN_EXHAUST, INPUT);
  pinMode(FAN_AUX, INPUT);
  fanRelayActiveLow = activeLow;
  Serial.printf("[Fans] Relay polarity changed -> %s (re-applying state)\n",
                fanRelayActiveLow ? "ACTIVE_LOW_HIZ" : "ACTIVE_HIGH");
  writeRelayPin(FAN_INTAKE, fan1State);
  writeRelayPin(FAN_EXHAUST, fan2State);
  writeRelayPin(FAN_AUX, fan3State);
}

void applyThreeFans(bool f1, bool f2, bool f3, bool isManual = false) {
  static bool hasLoggedFans     = false;
  static bool lastLogActiveLow  = true;

  bool prev1      = fan1State;
  bool prev2      = fan2State;
  bool prev3      = fan3State;
  bool prevManual = fanManualOverride;

  fan1State = f1;
  fan2State = f2;
  fan3State = f3;
  if (isManual) {
    fanManualOverride = true;
  }

  // สั่งปิดพัดลมที่ต้องปิดก่อนทันที (ลดโหลดไฟก่อนเปิดตัวใหม่)
  if (!fan1State) writeRelayPin(FAN_INTAKE, false);
  if (!fan2State) writeRelayPin(FAN_EXHAUST, false);
  if (!fan3State) writeRelayPin(FAN_AUX, false);

  // สั่งเปิดแบบหน่วงจังหวะ (Staggered Soft-Start 450ms ต่อตัว) เพื่อลดกระแสกระชาก (Inrush Current)
  // ป้องกันไฟ 5V วูบหรือ Power Supply ตัดตอนเปิด IN1 + IN2 พร้อมกัน
  bool turnedOneOn = false;
  if (fan1State) {
    writeRelayPin(FAN_INTAKE, true);
    if (!prev1) turnedOneOn = true;
  }
  if (fan2State) {
    if (turnedOneOn && !prev2) {
      esp_task_wdt_reset();
      delay(450);
    }
    writeRelayPin(FAN_EXHAUST, true);
    if (!prev2) turnedOneOn = true;
  }
  if (fan3State) {
    if (turnedOneOn && !prev3) {
      esp_task_wdt_reset();
      delay(450);
    }
    writeRelayPin(FAN_AUX, true);
  }

  bool stateChanged = !hasLoggedFans ||
                      prev1 != fan1State || prev2 != fan2State || prev3 != fan3State ||
                      prevManual != fanManualOverride || lastLogActiveLow != fanRelayActiveLow;
  if (stateChanged) {
    hasLoggedFans = true;
    lastLogActiveLow = fanRelayActiveLow;
    Serial.printf("[Fans] Fan1(GPIO25):%s | Fan2(GPIO26):%s | Fan3(GPIO4):%s [Mode:%s, Trigger:%s]\n",
                  fan1State ? "ON" : "OFF",
                  fan2State ? "ON" : "OFF",
                  fan3State ? "ON" : "OFF",
                  fanManualOverride ? "MANUAL_EXP" : "AUTO",
                  fanRelayActiveLow ? "ACTIVE_LOW_HIZ" : "ACTIVE_HIGH");
  }
}

void setFansState(bool boostOrFailSafe) {
  if (boostOrFailSafe) {
    applyThreeFans(true, true, true, false);
    return;
  }
  if (fanManualOverride) {
    // รักษาสถานะพัดลมที่ผู้ทดลองสั่งเปิด-ปิดจากหน้าเว็บ
    writeRelayPin(FAN_INTAKE, fan1State);
    writeRelayPin(FAN_EXHAUST, fan2State);
    writeRelayPin(FAN_AUX, fan3State);
    return;
  }
  applyThreeFans(false, false, false, false);
}

void evaluateLocalFailSafe(const SensorData& d) {
  if (!fanManualOverride) {
    bool l1Triggered = (d.tvoc >= L1_CRITICAL_TVOC_PPB);
    if (l1Triggered) {
      Serial.printf("[L1 FAIL-SAFE] Critical TVOC %.1f ppb >= %.1f ppb -> Forcing All Fans HIGH!\n",
                    d.tvoc, L1_CRITICAL_TVOC_PPB);
      setFansState(true);
      return;
    }
  }
  if (fanBoostActive && (long)(millis() - fanBoostUntilMs) >= 0) {
    fanBoostActive = false;
    Serial.println("[Fan] Boost timer expired; returning to previous fan mode.");
    if (savedPreBoostValid) {
      savedPreBoostValid = false;
      applyThreeFans(savedPreBoostF1, savedPreBoostF2, savedPreBoostF3, savedPreBoostManual);
      return;
    }
  }
  setFansState(fanBoostActive);
}

// Helper: ดึงสาเหตุการรีเซ็ตของ ESP32 เพื่อตรวจจับไฟตก/Brownout หรือ WDT
const char* getResetReasonStr() {
  esp_reset_reason_t r = esp_reset_reason();
  switch (r) {
    case ESP_RST_POWERON:   return "POWERON";
    case ESP_RST_SW:        return "SW_RESTART";
    case ESP_RST_PANIC:     return "CRASH_PANIC";
    case ESP_RST_INT_WDT:   return "WDT_INTERRUPT";
    case ESP_RST_TASK_WDT:  return "WDT_TASK";
    case ESP_RST_WDT:       return "WDT_OTHER";
    case ESP_RST_DEEPSLEEP: return "DEEP_SLEEP";
    case ESP_RST_BROWNOUT:  return "BROWNOUT";
    case ESP_RST_SDIO:      return "SDIO";
    default:                return "UNKNOWN";
  }
}

SensorData readSensors();
bool sendData(const SensorData& d, bool allowBuffer = true);
void flushOfflineBuffer();
void ackDeviceCommand(int commandId, const char* status, const char* detail);
void reportOtaStatus(const char* status, int errCode, const char* errDetail);
bool performCloudOTA(const char* ota_url);
void pollDeviceCommand();
void reportCalibration(int calibrationId);

bool isNuNetwork(const String& ssid) {
  return voc_logic::isNuNetworkSsid(ssid.c_str());
}

bool isNuNetwork() {
  return WiFi.status() == WL_CONNECTED && isNuNetwork(WiFi.SSID());
}

String urlEncode(const char* input) {
  if (!input) return "";
  String out;
  out.reserve(strlen(input) * 3);
  voc_logic::urlEncodeAppend(input, [&out](char c) { out += c; });
  return out;
}

using voc_logic::isTrustedOtaUrl;
using voc_logic::parseSemVer;
using voc_logic::isNewerVersion;
using voc_logic::shouldBufferHttpCode;

// ─── Premium Glassmorphic Web OTA Template (Stored in Flash PROGMEM) ──
const char OTA_PAGE[] PROGMEM = R"rawliteral(
<!DOCTYPE html>
<html lang="th">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>VOC E-Nose — Firmware OTA</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  body { min-height: 100vh; background: radial-gradient(circle at top, #1e293b 0%, #090d16 100%); color: #f8fafc; display: flex; align-items: center; justify-content: center; padding: 20px; }
  .card { width: 100%; max-width: 520px; background: rgba(30, 41, 59, 0.7); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 20px; padding: 32px; box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5); }
  .header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 24px; padding-bottom: 16px; border-bottom: 1px solid rgba(255, 255, 255, 0.08); }
  .title-group h1 { font-size: 1.25rem; font-weight: 700; color: #fff; display: flex; align-items: center; gap: 8px; }
  .title-group p { font-size: 0.8rem; color: #94a3b8; margin-top: 2px; }
  .badge { display: inline-flex; align-items: center; gap: 6px; font-size: 0.75rem; font-weight: 600; padding: 4px 10px; border-radius: 9999px; background: rgba(16, 185, 129, 0.15); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.3); }
  .dot { width: 8px; height: 8px; background: #10b981; border-radius: 50%; box-shadow: 0 0 10px #10b981; animation: pulse 2s infinite; }
  @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
  .stats-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 24px; }
  .stat-box { background: rgba(15, 23, 42, 0.6); border: 1px solid rgba(255, 255, 255, 0.05); padding: 12px 14px; border-radius: 12px; }
  .stat-label { font-size: 0.7rem; color: #64748b; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600; margin-bottom: 4px; }
  .stat-val { font-size: 0.95rem; font-weight: 700; color: #e2e8f0; font-family: ui-monospace, SFMono-Regular, monospace; }
  .drop-zone { border: 2px dashed rgba(56, 189, 248, 0.3); border-radius: 16px; padding: 28px 20px; text-align: center; cursor: pointer; transition: all 0.2s ease; background: rgba(15, 23, 42, 0.4); margin-bottom: 20px; }
  .drop-zone:hover, .drop-zone.dragover { border-color: #38bdf8; background: rgba(56, 189, 248, 0.05); }
  .drop-icon { font-size: 2.2rem; margin-bottom: 8px; display: block; }
  .drop-text { font-size: 0.88rem; color: #cbd5e1; font-weight: 500; }
  .drop-sub { font-size: 0.75rem; color: #64748b; margin-top: 4px; }
  .file-info { display: none; margin-top: 10px; font-size: 0.8rem; color: #38bdf8; font-weight: 600; word-break: break-all; }
  input[type="file"] { display: none; }
  .btn-submit { width: 100%; padding: 14px; border: none; border-radius: 12px; font-weight: 700; font-size: 0.95rem; cursor: pointer; background: linear-gradient(135deg, #0284c7 0%, #0ea5e9 100%); color: #fff; box-shadow: 0 4px 15px rgba(14, 165, 233, 0.3); transition: all 0.2s; display: flex; align-items: center; justify-content: center; gap: 8px; }
  .btn-submit:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 6px 20px rgba(14, 165, 233, 0.45); }
  .btn-submit:disabled { opacity: 0.5; cursor: not-allowed; }
  .progress-wrap { display: none; margin-top: 20px; }
  .progress-bar { width: 100%; height: 8px; background: rgba(255, 255, 255, 0.1); border-radius: 9999px; overflow: hidden; }
  .progress-fill { width: 0%; height: 100%; background: linear-gradient(90deg, #38bdf8, #10b981); transition: width 0.15s ease; border-radius: 9999px; }
  .progress-text { display: flex; justify-content: space-between; font-size: 0.78rem; color: #94a3b8; margin-top: 8px; font-weight: 600; }
  .status-modal { display: none; margin-top: 20px; padding: 16px; border-radius: 12px; background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3); text-align: center; }
  .status-title { font-size: 1rem; font-weight: 700; color: #34d399; margin-bottom: 4px; }
  .status-desc { font-size: 0.8rem; color: #a7f3d0; }
</style>
</head>
<body>
<div class="card">
  <div class="header">
    <div class="title-group">
      <h1>⚡ E-Nose Firmware OTA</h1>
      <p>ระบบอัปเดตเฟิร์มแวร์ไร้สายความเร็วสูง</p>
    </div>
    <div class="badge"><div class="dot"></div> ESP32 ONLINE</div>
  </div>

  <div class="stats-grid">
    <div class="stat-box">
      <div class="stat-label">Device Box ID</div>
      <div class="stat-val">%BOX_ID%</div>
    </div>
    <div class="stat-box">
      <div class="stat-label">Current Version</div>
      <div class="stat-val" style="color:#38bdf8">%FIRMWARE_VER%</div>
    </div>
    <div class="stat-box">
      <div class="stat-label">Wi-Fi Network</div>
      <div class="stat-val">%SSID%</div>
    </div>
    <div class="stat-box">
      <div class="stat-label">Free Heap RAM</div>
      <div class="stat-val">%FREE_HEAP% KB</div>
    </div>
  </div>

  <form id="uploadForm">
    <div class="drop-zone" id="dropZone" onclick="document.getElementById('fileInput').click()">
      <span class="drop-icon">🚀</span>
      <div class="drop-text">คลิกเพื่อเลือกไฟล์ <strong>.bin</strong> หรือลากไฟล์มาวางที่นี่</div>
      <div class="drop-sub">Compiled Binary จาก Arduino IDE (Cmd + Option + S)</div>
      <div class="file-info" id="fileInfo"></div>
    </div>
    <input type="file" id="fileInput" name="update" accept=".bin" onchange="handleFileSelect(this.files)">
    <button type="submit" class="btn-submit" id="btnSubmit" disabled>
      ⚡ เริ่มต้นแฟลชเฟิร์มแวร์ (Flash Firmware)
    </button>
  </form>

  <div class="progress-wrap" id="progressWrap">
    <div class="progress-bar"><div class="progress-fill" id="progressFill"></div></div>
    <div class="progress-text"><span id="progressStatus">กำลังส่งข้อมูล...</span><span id="progressPct">0%</span></div>
  </div>

  <div class="status-modal" id="statusModal">
    <div class="status-title" id="statusTitle">✅ แฟลชเฟิร์มแวร์สำเร็จเรียบร้อย!</div>
    <div class="status-desc" id="countdownDesc">กำลังรีบูต ESP32 และเชื่อมต่อเครือข่ายใหม่... (10 วินาที)</div>
  </div>
</div>

<script>
  let selectedFile = null;
  function handleFileSelect(files) {
    if (!files.length) return;
    selectedFile = files[0];
    const info = document.getElementById('fileInfo');
    info.style.display = 'block';
    const sizeMb = (selectedFile.size / 1024 / 1024).toFixed(2);
    info.textContent = '📄 ' + selectedFile.name + ' (' + sizeMb + ' MB)';
    document.getElementById('btnSubmit').disabled = false;
  }

  function startRebootCountdown() {
    const modal = document.getElementById('statusModal');
    const title = document.getElementById('statusTitle');
    const desc = document.getElementById('countdownDesc');
    modal.style.display = 'block';
    title.textContent = '✅ แฟลชเฟิร์มแวร์สำเร็จเรียบร้อย!';
    let sec = 10;
    desc.textContent = 'กำลังรีบูต ESP32 และเชื่อมต่อใหม่... (' + sec + ' วินาที)';
    const timer = setInterval(() => {
      sec--;
      desc.textContent = 'กำลังรีบูต ESP32 และเชื่อมต่อใหม่... (' + sec + ' วินาที)';
      if (sec <= 0) {
        clearInterval(timer);
        location.href = '/update';
      }
    }, 1000);
  }

  const dropZone = document.getElementById('dropZone');
  ['dragenter', 'dragover'].forEach(e => dropZone.addEventListener(e, (ev) => { ev.preventDefault(); dropZone.classList.add('dragover'); }));
  ['dragleave', 'drop'].forEach(e => dropZone.addEventListener(e, (ev) => { ev.preventDefault(); dropZone.classList.remove('dragover'); }));
  dropZone.addEventListener('drop', (ev) => {
    ev.preventDefault();
    if (ev.dataTransfer.files.length) {
      document.getElementById('fileInput').files = ev.dataTransfer.files;
      handleFileSelect(ev.dataTransfer.files);
    }
  });

  document.getElementById('uploadForm').addEventListener('submit', function(e) {
    e.preventDefault();
    if (!selectedFile) return;
    const btn = document.getElementById('btnSubmit');
    btn.disabled = true;
    btn.textContent = '⏳ กำลังส่งไฟล์เข้าสู่ชิป ESP32...';

    const pWrap = document.getElementById('progressWrap');
    const pFill = document.getElementById('progressFill');
    const pPct  = document.getElementById('progressPct');
    const pStat = document.getElementById('progressStatus');
    pWrap.style.display = 'block';

    const fd = new FormData();
    fd.append('update', selectedFile);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/update', true);

    xhr.upload.onprogress = function(ev) {
      if (ev.lengthComputable) {
        const pct = Math.round((ev.loaded / ev.total) * 100);
        pFill.style.width = pct + '%';
        pPct.textContent = pct + '%';
        pStat.textContent = 'อัปโหลด: ' + (ev.loaded / 1024 / 1024).toFixed(1) + ' MB / ' + (ev.total / 1024 / 1024).toFixed(1) + ' MB';
      }
    };

    xhr.onload = function() {
      if (xhr.status === 200 && xhr.responseText === 'OK') {
        pFill.style.width = '100%';
        pPct.textContent = '100%';
        startRebootCountdown();
      } else {
        const modal = document.getElementById('statusModal');
        const title = document.getElementById('statusTitle');
        const desc = document.getElementById('countdownDesc');
        modal.style.display = 'block';
        title.textContent = '❌ แฟลชเฟิร์มแวร์ไม่สำเร็จ';
        desc.textContent = 'HTTP ' + xhr.status + ': ' + (xhr.responseText || 'Upload rejected');
        btn.disabled = false;
        btn.textContent = '⚡ ลองแฟลชเฟิร์มแวร์อีกครั้ง (Retry)';
      }
    };

    xhr.onerror = function() {
      startRebootCountdown();
    };

    xhr.send(fd);
  });
</script>
</body>
</html>
)rawliteral";

String htmlEscape(const String& input) {
  String out;
  out.reserve(input.length() + 16);
  voc_logic::htmlEscapeAppend(
      input.c_str(),
      [&out](const char* s) { out += s; },
      [&out](char c) { out += c; });
  return out;
}

String makeOtaHostname(const char* boxId) {
  String h;
  voc_logic::makeOtaHostnameAppend(
      boxId,
      [&h](const char* s) { h += s; },
      [&h](char c) { h += c; });
  return h;
}

void handleServeOTA() {
  if (!server.authenticate(OTA_USERNAME, OTA_PASSWORD)) {
    return server.requestAuthentication();
  }
  String html = FPSTR(OTA_PAGE);
  html.replace("%BOX_ID%", htmlEscape(String(BOX_ID)));
  html.replace("%FIRMWARE_VER%", htmlEscape(String(FIRMWARE_VER)));
  html.replace("%SSID%", htmlEscape(WiFi.SSID().length() > 0 ? WiFi.SSID() : String("N/A")));
  html.replace("%FREE_HEAP%", String(ESP.getFreeHeap() / 1024));
  server.send(200, "text/html; charset=utf-8", html);
}

// ─── WiFi Multi (รองรับทั้งเน็ตแล็บ robot_club และเน็ตมือถือ) ─
WiFiMulti wifiMulti;
const unsigned long WIFI_RETRY_INTERVAL_MS = 15000UL;
bool          hasAttemptedWifi  = false;
unsigned long lastWifiAttemptMs = 0;
bool          wdtRegistered     = false;

inline void feedWdt() {
  if (wdtRegistered) {
    esp_task_wdt_reset();
  }
}

bool ensureWifi(bool forceRetry = false) {
  if (WiFi.status() == WL_CONNECTED) return true;
  unsigned long now = millis();
  if (!forceRetry && hasAttemptedWifi && (now - lastWifiAttemptMs) < WIFI_RETRY_INTERVAL_MS) {
    return false;
  }
  hasAttemptedWifi = true;
  lastWifiAttemptMs = now;
  feedWdt();
  bool ok = (wifiMulti.run() == WL_CONNECTED);
  feedWdt();
  return ok;
}

// ─── API Helpers ─────────────────────────────────────────────
static const char API_BASE[] = "https://voc-backend-api.onrender.com";

String apiUrl(const char* pathAndQuery) {
  return String(API_BASE) + pathAndQuery;
}

void addDeviceAuth(HTTPClient& http) {
#ifdef DEVICE_TOKEN
  if (strlen(DEVICE_TOKEN) > 0) {
    http.addHeader("X-Device-Token", DEVICE_TOKEN);
  }
#endif
}

// Synchronize UTC clock via SNTP so X.509 certificate validity dates can be verified by mbedTLS.
bool isClockSynced() {
  return time(nullptr) >= 1700000000L;
}

void ensureNtpClockSynced(uint16_t maxWaitMs = 4000) {
  if (isClockSynced() || WiFi.status() != WL_CONNECTED) return;
  static unsigned long lastNtpAttemptMs = 0;
  unsigned long nowMs = millis();
  if (lastNtpAttemptMs != 0 && (nowMs - lastNtpAttemptMs) < 30000UL) return;
  lastNtpAttemptMs = nowMs;

  configTime(0, 0, "pool.ntp.org", "time.google.com", "time.cloudflare.com");
  unsigned long startWait = millis();
  while (!isClockSynced() && (millis() - startWait) < maxWaitMs) {
    feedWdt();
    delay(200);
  }
  if (isClockSynced()) {
    Serial.println("[NTP] UTC clock synchronized for X.509 TLS verification");
  }
}

bool beginApi(HTTPClient& http, WiFiClientSecure& client, const String& url, uint16_t timeoutMs, bool isJson) {
#if API_TLS_VERIFY
  ensureNtpClockSynced(1500);
  if (isClockSynced()) {
    client.setCACert(OTA_ROOT_CA_BUNDLE);
  } else {
    Serial.println("[TLS WARN] Clock not yet synced via NTP; deferring HTTPS request until valid UTC clock");
    return false;
  }
#else
  client.setInsecure();
#endif
  if (!http.begin(client, url)) {
    return false;
  }
  http.setTimeout(timeoutMs);
  if (isJson) {
    http.addHeader("Content-Type", "application/json");
  }
  addDeviceAuth(http);
  return true;
}

int         SESSION_ID          = 0;
String      SESSION_LABEL       = "";
// Fallback only: since 1.4.0 the session comes back with every /api/ingest reply. The old 10 s
// blocking poll (a fresh TLS handshake each time) stretched frame gaps from 3 s to 5-6 s.
const unsigned long SESSION_POLL_MS = 60000;
unsigned long lastSessionPoll = 0;

// ─── Pin Mapping (Circuit Design v2) ─────────────────────────
#define DHT_PIN       27     // DHT22 DATA (GPIO 27 ตาม Circuit Design v2)
#define DHT_TYPE      DHT22

// บันทึกตำแหน่งบัสและแอดเดรสที่ตรวจพบจริง
int adsFoundSda = -1, adsFoundScl = -1;
int ccsFoundSda = -1, ccsFoundScl = -1;
uint8_t ccsActiveAddr = 0;
bool isAdsReady = false;
bool isCcsReady = false;
unsigned long lastCcsInitMs = 0;
unsigned long lastAdsInitMs = 0;
uint8_t adsConsecutiveMisses = 0;

// UART2 (PMS5003)
#define PMS_RX        16
#define PMS_TX        17
#define PMS_SET_PIN   23     // PMS5003 SET pin (HIGH = ทำงานปกติ)

// Analog MQs (ADC1 - ปลอดภัยเมื่อเปิด Wi-Fi)
#define MQ2_PIN       33
#define MQ3_PIN       36
#define MQ8_PIN       34
#define MQ135_PIN     39

// ─── Settings ────────────────────────────────────────────────
const unsigned long SEND_INTERVAL_MS = 3000;
const unsigned long WARMUP_TIME_MS   = 30000; // อุ่นเครื่องเริ่มต้น 30 วินาที
// MQ-3 datasheet specifies >48 h preheat for a calibrated measurement.
// Keep streaming during this period, but mark MQ-3 as not ready so the server
// cannot turn an unconditioned sensor into an alcohol alarm.
const unsigned long MQ3_PREHEAT_TIME_MS = 48UL * 60UL * 60UL * 1000UL;

// Latch readiness once reached so a 49-day millis() wraparound never resets MQ-3 back to not-ready.
bool isMq3Ready() {
  static bool readyLatched = false;
  if (!readyLatched && millis() >= MQ3_PREHEAT_TIME_MS) {
    readyLatched = true;
  }
  return readyLatched;
}

// ─── Objects ─────────────────────────────────────────────────
DHT dht(DHT_PIN, DHT_TYPE);
// ใช้ Wire1 ในตัวของ ESP32 Arduino Core 3.x สำหรับ I2C_NUM_1 (ห้ามสร้าง TwoWire(1) ซ้ำซึ่งชนกับ Wire1)
TwoWire* adsActiveBus = nullptr;
Adafruit_CCS811 ccs;
Adafruit_ADS1115 ads;         // 16-bit ADC สำหรับ MiCS-6814
Adafruit_PM25AQI aqi = Adafruit_PM25AQI();

unsigned long lastSend = 0;
unsigned long lastNuReauth = 0;
// ออโต้รีเฟรชการยืนยันตัวตน Captive Portal ทุก 3 ชั่วโมง (ป้องกันการตัด session 10 ชม. ของมหาวิทยาลัย)
const unsigned long NU_REAUTH_INTERVAL_MS = 3UL * 3600UL * 1000UL;
bool isWarmup = true;
unsigned long lastCommandPoll = 0;
const unsigned long COMMAND_POLL_MS = 10000;

// Median + factory eFuse millivolt calibration rejects one-off ADC spikes and ESP32 SAR non-linearity.
int readMedianAdc(uint8_t pin, int *spread = nullptr) {
  const uint8_t samples = 9;
  int values[samples];
  for (uint8_t i = 0; i < samples; ++i) {
    int mv = analogReadMilliVolts(pin);
    values[i] = voc_logic::milliVoltsToAdc12Bit(mv);
    delay(2);
  }
  for (uint8_t i = 0; i < samples - 1; ++i) {
    for (uint8_t j = i + 1; j < samples; ++j) {
      if (values[j] < values[i]) {
        int t = values[i]; values[i] = values[j]; values[j] = t;
      }
    }
  }
  if (spread) *spread = values[samples - 1] - values[0];
  return values[samples / 2];
}

// ─── Fetch Active Session ─────────────────────────────────────
void fetchActiveSession() {
  if (!ensureWifi()) return;

  feedWdt();
  int code = -1;
  String body;
  {
    WiFiClientSecure client;
    HTTPClient http;
    String url = apiUrl("/api/active-session?box_id=") + BOX_ID;
    if (!beginApi(http, client, url, 8000, false)) return;
    code = http.GET();
    if (code == 200) {
      body = http.getString();
    }
    http.end();
  }
  feedWdt();

  if (code == 200) {
    JsonDocument doc;
    if (deserializeJson(doc, body) == DeserializationError::Ok) {
      bool active = doc["active"] | false;
      if (active) {
        int newId = doc["session_id"] | 0;
        if (newId != SESSION_ID) {
          SESSION_ID    = newId;
          SESSION_LABEL = doc["label"].as<String>();
          Serial.printf("[Session] Active: #%d — %s\n", SESSION_ID, SESSION_LABEL.c_str());
        }
      } else {
        if (SESSION_ID != 0) {
          Serial.println("[Session] No active session — realtime mode");
          SESSION_ID    = 0;
          SESSION_LABEL = "";
        }
      }
    }
  }
}

// Baseline capture is intentionally initiated only from the web UI.  The user
// must first ensure clean air and a conditioned sensor; this is not a forced
// zero calibration of a gas concentration.
void reportCalibration(int calibrationId) {
  if (!ensureWifi()) return;
  SensorData d = readSensors();
  JsonDocument doc;
  doc["box_id"] = BOX_ID;
  doc["calibration_id"] = calibrationId;
  bool mq3Ready = isMq3Ready();
  doc["mq3_ready"] = mq3Ready;
  JsonObject b = doc["baselines"].to<JsonObject>();
  b["mq2"] = d.mq2; b["mq3"] = d.mq3; b["mq8"] = d.mq8; b["mq135"] = d.mq135;
  if (d.mics_co >= 0) b["mics_co"] = d.mics_co; else b["mics_co"] = nullptr;
  if (d.no2 >= 0)     b["no2"]     = d.no2;     else b["no2"]     = nullptr;
  if (d.nh3 >= 0)     b["nh3"]     = d.nh3;     else b["nh3"]     = nullptr;
  if (d.tvoc >= 0.0f) b["tvoc"] = d.tvoc; else b["tvoc"] = nullptr;
  if (d.eco2 >= 0.0f) b["eco2"] = d.eco2; else b["eco2"] = nullptr;
  if (d.pm25 >= 0.0f) b["pm25"] = d.pm25; else b["pm25"] = nullptr;
  if (d.temp > -100.0f) b["temp"] = d.temp; else b["temp"] = nullptr;
  if (d.rh >= 0.0f)     b["rh"]   = d.rh;   else b["rh"]   = nullptr;
  doc["detail"] = mq3Ready
    ? "Baseline capture requested from web UI; verify clean-air conditions before use."
    : "MQ-3 conditioning is incomplete; values must not be used as a baseline.";
  String payload; serializeJson(doc, payload);

  feedWdt();
  int code = -1;
  {
    WiFiClientSecure client;
    HTTPClient http;
    if (beginApi(http, client, apiUrl("/api/calibration/report"), 5000, true)) {
      code = http.POST(payload);
      http.end();
    }
  }
  feedWdt();
  Serial.printf("[Calibration] Report #%d -> HTTP %d\n", calibrationId, code);
}

void ackDeviceCommand(int commandId, const char* status, const char* detail) {
  if (!ensureWifi() || commandId <= 0) return;
  JsonDocument doc;
  doc["box_id"] = BOX_ID;
  doc["status"] = status;
  doc["detail"] = detail;
  String payload;
  serializeJson(doc, payload);

  feedWdt();
  int code = -1;
  {
    WiFiClientSecure client;
    HTTPClient http;
    String url = apiUrl("/api/device-command/") + String(commandId) + "/ack";
    if (beginApi(http, client, url, 8000, true)) {
      code = http.POST(payload);
      http.end();
    }
  }
  feedWdt();
  Serial.printf("[CMD ACK] #%d %s -> HTTP %d\n", commandId, status, code);
}

void pollDeviceCommand() {
  if (!ensureWifi()) return;

  feedWdt();
  int code = -1;
  String body;
  {
    WiFiClientSecure client;
    HTTPClient http;
    String url = apiUrl("/api/device-command?box_id=") + BOX_ID;
    if (!beginApi(http, client, url, 8000, false)) return;
    code = http.GET();
    if (code == 200) {
      body = http.getString();
    }
    http.end();
  }
  feedWdt();

  if (code != 200) return;

  JsonDocument doc;
  if (deserializeJson(doc, body) != DeserializationError::Ok) return;

  JsonObject cmd = doc["command"].as<JsonObject>();
  int cmdId = cmd["id"] | 0;
  const char* action = cmd["action"] | "";
  if (strcmp(action, "CALIBRATE_BASELINE") == 0) {
    int calibrationId = cmd["calibration_id"] | 0;
    if (calibrationId > 0) reportCalibration(calibrationId);
  } else if (strcmp(action, "SET_FANS") == 0) {
    bool f1 = cmd["fan1"] | false;
    bool f2 = cmd["fan2"] | false;
    bool f3 = cmd["fan3"] | false;
    if (cmd["active_low"].is<bool>()) {
      setFanRelayPolarity(cmd["active_low"].as<bool>());
    }
    fanBoostActive = false;
    savedPreBoostValid = false;
    applyThreeFans(f1, f2, f3, true);
    Serial.printf("[Fan] Remote SET_FANS executed -> Fan1(25):%d, Fan2(26):%d, Fan3(4):%d [ActiveLow:%d]\n", f1, f2, f3, fanRelayActiveLow);
    ackDeviceCommand(cmdId, "COMPLETE", "3-fan state applied");
  } else if (strcmp(action, "FAN_BOOST") == 0) {
    unsigned long durSec = cmd["duration_seconds"] | 300UL;
    if (durSec < 30) durSec = 30;
    if (durSec > 3600) durSec = 3600;
    if (!fanBoostActive) {
      savedPreBoostValid  = true;
      savedPreBoostF1     = fan1State;
      savedPreBoostF2     = fan2State;
      savedPreBoostF3     = fan3State;
      savedPreBoostManual = fanManualOverride;
    }
    fanBoostActive = true;
    fanBoostUntilMs = millis() + (durSec * 1000UL);
    applyThreeFans(true, true, true, false);
    Serial.printf("[Fan] Remote FAN_BOOST activated for %lu s\n", durSec);
    ackDeviceCommand(cmdId, "COMPLETE", "Fan boost relay activated");
  } else if (strcmp(action, "FAN_NORMAL") == 0) {
    fanBoostActive = false;
    savedPreBoostValid = false;
    fanManualOverride = false;
    setFansState(false);
    Serial.println("[Fan] Remote FAN_NORMAL command received.");
    ackDeviceCommand(cmdId, "COMPLETE", "Fan returned to normal mode");
  }
}

#if defined(NU_USERNAME) && defined(NU_PASSWORD)
// ─── NU Captive Portal Auto-Login (login6.nu.ac.th) ───────────
void performNuWebLogin() {
  Serial.println("\n[NU Net] Sending Captive Portal Auto-Login to login6.nu.ac.th...");
  WiFiClient client;
  HTTPClient http;

  const char* endpoints[] = {
    "http://login6.nu.ac.th/login",
    "http://login6.nu.ac.th:1000/login",
    "http://10.0.0.1/login"
  };

  String postPayload = "username=" + urlEncode(NU_USERNAME) +
                       "&password=" + urlEncode(NU_PASSWORD) +
                       "&magic=1&4Tredir=";

  for (const char* url : endpoints) {
    feedWdt();
    if (http.begin(client, url)) {
      http.addHeader("Content-Type", "application/x-www-form-urlencoded");
      http.setTimeout(8000);
      int code = http.POST(postPayload);
      Serial.printf("[NU Net] POST %s -> HTTP %d\n", url, code);
      http.end();
      feedWdt();
      if (code == 200 || code == 302) {
        Serial.println("[NU Net] Auto-login request dispatched successfully!");
        break;
      }
    }
  }
}
#endif

// ─── Direct Pin Init + Background Auto-Retry (ไม่ต้องสแกนทุกขาแล้ว) ──
#define CCS_SDA_PIN   21
#define CCS_SCL_PIN   22
#define ADS_SDA_PIN   32
#define ADS_SCL_PIN   13

// Note: Adafruit_PM25AQI::begin_UART() only binds the Stream pointer and always returns true.
// Actual PMS5003 health is reflected by whether valid 32-byte UART frames are received (pm25 >= 0 vs -1).
bool isPmsUartBound = false;
unsigned long lastSensorRetryMs = 0;
const unsigned long SENSOR_RETRY_INTERVAL_MS = 15000;

void ensureI2cBusesStarted() {
  // บน ESP32 Arduino Core 3.x (esp_driver_i2c / i2c-ng) ใช้ Wire และ Wire1 ในตัว และเรียก begin() เพียงครั้งเดียว
  static bool busesStarted = false;
  if (busesStarted) return;
  busesStarted = true;
  Wire.begin(CCS_SDA_PIN, CCS_SCL_PIN, 100000);
  Wire.setTimeOut(50);
  Wire1.begin(ADS_SDA_PIN, ADS_SCL_PIN, 100000);
  Wire1.setTimeOut(50);
}

bool i2cProbeAddr(TwoWire& bus, uint8_t addr) {
  bus.beginTransmission(addr);
  if (bus.endTransmission() != 0) return false;
  delay(5);
  bus.beginTransmission(addr);
  return (bus.endTransmission() == 0);
}

bool initCcs811Direct() {
  ensureI2cBusesStarted();
  if (i2cProbeAddr(Wire, 0x5B) && ccs.begin(0x5B, &Wire)) {
    isCcsReady = true; ccsFoundSda = CCS_SDA_PIN; ccsFoundScl = CCS_SCL_PIN; ccsActiveAddr = 0x5B;
    lastCcsInitMs = millis();
    return true;
  }
  if (i2cProbeAddr(Wire, 0x5A) && ccs.begin(0x5A, &Wire)) {
    isCcsReady = true; ccsFoundSda = CCS_SDA_PIN; ccsFoundScl = CCS_SCL_PIN; ccsActiveAddr = 0x5A;
    lastCcsInitMs = millis();
    return true;
  }
  return false;
}

bool initAds1115Direct() {
  ensureI2cBusesStarted();
  if (i2cProbeAddr(Wire1, 0x48) && ads.begin(0x48, &Wire1)) {
    ads.setGain(GAIN_ONE); // ±4.096V (0.125 mV/bit, R_in = 6.0 MOhm) สำหรับย่าน 0..3.3V Pull-up
    isAdsReady = true; adsActiveBus = &Wire1; adsFoundSda = ADS_SDA_PIN; adsFoundScl = ADS_SCL_PIN;
    lastAdsInitMs = millis();
    adsConsecutiveMisses = 0;
    return true;
  }
  // รองรับกรณีต่อ ADS1115 (0x48) ร่วมบัส I2C1 (SDA:21, SCL:22) กับ CCS811 ด้วย
  if (i2cProbeAddr(Wire, 0x48) && ads.begin(0x48, &Wire)) {
    ads.setGain(GAIN_ONE);
    isAdsReady = true; adsActiveBus = &Wire; adsFoundSda = CCS_SDA_PIN; adsFoundScl = CCS_SCL_PIN;
    lastAdsInitMs = millis();
    adsConsecutiveMisses = 0;
    return true;
  }
  return false;
}

void retryOfflineSensors() {
  if (!isCcsReady && initCcs811Direct()) {
    Serial.printf("[OK] CCS811 กลับมาทำงานแล้ว (SDA:%d, SCL:%d, 0x%02X)\n", ccsFoundSda, ccsFoundScl, ccsActiveAddr);
  }
  if (!isAdsReady && initAds1115Direct()) {
    Serial.printf("[OK] ADS1115 กลับมาทำงานแล้ว (SDA:%d, SCL:%d, 0x48)\n", adsFoundSda, adsFoundScl);
  }
}

// ─── Setup ───────────────────────────────────────────────────
void setup() {
  // ปิด Brownout Detector ชั่วคราวเฉพาะช่วง Wi-Fi RF Calibration แล้วคืนค่าเดิมทันทีหลังเชื่อม Wi-Fi เสร็จ
  uint32_t savedBrownoutReg = READ_PERI_REG(RTC_CNTL_BROWN_OUT_REG);
  WRITE_PERI_REG(RTC_CNTL_BROWN_OUT_REG, 0);

  // ปิดพัดลมทั้ง 3 ตัวทันทีตั้งแต่บรรทัดแรกของ setup() (High-Z INPUT) กันรีเลย์กระตุกติดตอนบูต
  applyThreeFans(false, false, false, false);

  Serial.begin(115200);
  Serial2.setRxBufferSize(512);
  Serial2.begin(9600, SERIAL_8N1, PMS_RX, PMS_TX); // PMS5003

  // Wake up PMS5003
  pinMode(PMS_SET_PIN, OUTPUT);
  digitalWrite(PMS_SET_PIN, HIGH);

  // 0. ADC Configuration for MQ Analog Sensors (ADC1: GPIO 33, 34, 36, 39)
  analogReadResolution(12);
  analogSetAttenuation(ADC_11db);

  Serial.printf("\n[VOC] Booting %s (v%s) | Reset: %s\n", BOX_ID, FIRMWARE_VER, getResetReasonStr());

  // 1. เปิดใช้งานเซนเซอร์ตามขาจริงโดยตรงทันที (ตัวไหนไม่พร้อมจะข้ามไปก่อนแล้วค่อยกลับมา retry ทีหลัง)
  if (initCcs811Direct()) Serial.printf("[OK] CCS811  (SDA:%d, SCL:%d, 0x%02X)\n", ccsFoundSda, ccsFoundScl, ccsActiveAddr);
  else                    Serial.println("[ERR] CCS811 ยังไม่พร้อม (ข้ามไปก่อน จะลองต่อใหม่ทุก 15 วิ)");

  if (initAds1115Direct()) Serial.printf("[OK] ADS1115 (SDA:%d, SCL:%d, 0x48)\n", adsFoundSda, adsFoundScl);
  else                     Serial.println("[ERR] ADS1115 ยังไม่พร้อม (ข้ามไปก่อน จะลองต่อใหม่ทุก 15 วิ)");

  // 2. Init DHT22 & bind PMS5003 UART stream (live sensor presence is reported via pm25 >= 0)
  dht.begin();
  isPmsUartBound = aqi.begin_UART(&Serial2);
  Serial.printf("[PMS5003] UART2 stream bound (%s); live readiness indicated by pm25 >= 0\n",
                isPmsUartBound ? "OK" : "FAIL");

  // 3. Wi-Fi Connection (ใช้กำลังส่ง 17dBm เพื่อสัญญาณเสถียรและไม่กระชากเกินไป)
  WiFi.mode(WIFI_STA);
  WiFi.setTxPower(WIFI_POWER_17dBm);
  wifiMulti.addAP(WIFI_SSID_1, WIFI_PASS_1);
  if (strlen(WIFI_SSID_2) > 0) wifiMulti.addAP(WIFI_SSID_2, WIFI_PASS_2);
  wifiMulti.addAP("@NU-WiFi", "");
  wifiMulti.addAP("NU-WiFi", "");

  Serial.printf("[WiFi] Connecting to %s ...\n", WIFI_SSID_1);
  if (strlen(WIFI_PASS_1) == 0) {
    WiFi.begin(WIFI_SSID_1);
  } else {
    WiFi.begin(WIFI_SSID_1, WIFI_PASS_1);
  }

  int wifiRetry = 0;
  while (WiFi.status() != WL_CONNECTED && wifiRetry < 20) {
    delay(500);
    wifiRetry++;
  }
  if (WiFi.status() != WL_CONNECTED) {
    wifiMulti.run();
  }

  // Restore Hardware Brownout Detector after Wi-Fi RF init finishes (F6)
  WRITE_PERI_REG(RTC_CNTL_BROWN_OUT_REG, savedBrownoutReg);

  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("[WiFi] Connected: %s | IP: %s\n", WiFi.SSID().c_str(), WiFi.localIP().toString().c_str());
#if defined(NU_USERNAME) && defined(NU_PASSWORD)
    if (isNuNetwork()) {
      performNuWebLogin();
    }
#endif
    ensureNtpClockSynced(4000);

    // CORE_SPEC 6.5: Verify Dual-Partition Boot & Cancel Hardware Rollback
    const esp_partition_t *runningPart = esp_ota_get_running_partition();
    esp_ota_img_states_t ota_state;
    if (esp_ota_get_state_partition(runningPart, &ota_state) == ESP_OK) {
      if (ota_state == ESP_OTA_IMG_PENDING_VERIFY) {
        Serial.println("[OTA] New firmware verified -> VALID");
        esp_ota_mark_app_valid_cancel_rollback();
        reportOtaStatus("SUCCESS", 0, "Dual-partition boot verified and confirmed");
      }
    }
  } else {
    Serial.println("[ERR] WiFi ยังเชื่อมต่อไม่ได้ (จะพยายามต่อใหม่ในเบื้องหลัง)");
  }
  
  // 4. Init Web OTA & ArduinoOTA (Refuse to start if OTA_PASSWORD is still template placeholder)
  #ifdef DEVICE_TOKEN
  if (strlen(DEVICE_TOKEN) == 0 || strcmp(DEVICE_TOKEN, "CHANGE_TO_UNIQUE_DEVICE_TOKEN") == 0) {
    Serial.println("[SECURITY WARNING] DEVICE_TOKEN is empty or using the template placeholder! Set a unique token in secrets.h!");
  }
  #else
  Serial.println("[SECURITY WARNING] DEVICE_TOKEN is not defined in secrets.h!");
  #endif

  bool otaPassPlaceholder = (strlen(OTA_PASSWORD) == 0 || strcmp(OTA_PASSWORD, "CHANGE_TO_STRONG_PASSWORD") == 0);
  if (otaPassPlaceholder) {
    otaEnabled = false;
    Serial.println("[SECURITY] Refusing to start Web OTA & ArduinoOTA: OTA_PASSWORD is using the template placeholder! Set a unique strong password in secrets.h.");
  } else {
    String otaHost = makeOtaHostname(BOX_ID);
    if (MDNS.begin(otaHost.c_str())) {
      Serial.printf("[mDNS] Responder started: http://%s.local\n", otaHost.c_str());
    }
    server.on("/", HTTP_GET, handleServeOTA);
    server.on("/update", HTTP_GET, handleServeOTA);
    server.on("/update", HTTP_POST, []() {
      if (!server.authenticate(OTA_USERNAME, OTA_PASSWORD)) {
        return server.requestAuthentication();
      }
      bool ok = !Update.hasError();
      server.sendHeader("Connection", "close");
      server.send(200, "text/plain; charset=utf-8", ok ? "OK" : "FAIL");
      if (ok) {
        delay(1000);
        ESP.restart();
      }
    }, []() {
      if (!server.authenticate(OTA_USERNAME, OTA_PASSWORD)) {
        return;
      }
      HTTPUpload& upload = server.upload();
      if (upload.status == UPLOAD_FILE_START) {
        esp_task_wdt_reset();
        Serial.printf("[Web OTA] Update: %s\n", upload.filename.c_str());
        if (!Update.begin(UPDATE_SIZE_UNKNOWN)) Update.printError(Serial);
      } else if (upload.status == UPLOAD_FILE_WRITE) {
        esp_task_wdt_reset();
        if (Update.write(upload.buf, upload.currentSize) != upload.currentSize) Update.printError(Serial);
      } else if (upload.status == UPLOAD_FILE_END) {
        esp_task_wdt_reset();
        if (Update.end(true)) Serial.printf("[Web OTA] Success: %u bytes\n", upload.totalSize);
        else Update.printError(Serial);
      } else if (upload.status == UPLOAD_FILE_ABORTED) {
        Update.abort();
        Serial.println("[Web OTA] Upload aborted by client");
      }
    });
    server.begin();
    ArduinoOTA.setHostname(otaHost.c_str());
    ArduinoOTA.setPassword(OTA_PASSWORD);
    ArduinoOTA.onProgress([](unsigned int progress, unsigned int total) {
      (void)progress;
      (void)total;
      esp_task_wdt_reset();
    });
    ArduinoOTA.begin();
    otaEnabled = true;
    Serial.printf("[OTA] Web OTA ready at http://%s.local/update and Arduino IDE Network Port (Password Protected)\n",
                  otaHost.c_str());
  }

  // Initialize Hardware Task Watchdog Timer (30s) to recover from network/TLS hangs
  // รองรับทั้ง ESP32 Arduino Core 3.x (ESP-IDF v5.x struct config) และ Core 2.x
#if ESP_ARDUINO_VERSION >= ESP_ARDUINO_VERSION_VAL(3, 0, 0)
  esp_task_wdt_config_t twdt_config = {
    .timeout_ms = WDT_TIMEOUT_SEC * 1000,
    .idle_core_mask = (1 << portNUM_PROCESSORS) - 1,
    .trigger_panic = true,
  };
  if (esp_task_wdt_reconfigure(&twdt_config) != ESP_OK) {
    esp_task_wdt_init(&twdt_config);
  }
#else
  esp_task_wdt_init(WDT_TIMEOUT_SEC, true);
#endif
  esp_task_wdt_add(NULL);
  wdtRegistered = true;
  Serial.printf("[WDT] Hardware Task Watchdog enabled (%lu s timeout)\n", (unsigned long)WDT_TIMEOUT_SEC);

  Serial.println("[System] Warming up MQ sensors (30s)...");
}

// ─── Read Sensors ────────────────────────────────────────────
SensorData readSensors() {
  SensorData d = {0};

  // DHT22 (ป้องกันค่าหลุด NaN หรือ -1, เช็คขาไม่ให้ค้าง LOW กัน Interrupt WDT Panic,
  // และจำกัดอายุ Cache สูงสุด 30 วินาที: หากสายหลุดหรือยังไม่เคยอ่านสำเร็จจะส่ง nullptr แทนค่าปลอม 25.0/55.0)
  const unsigned long SENSOR_CACHE_TTL_MS = 30000UL;
  static float lastValidTemp = 0.0f;
  static float lastValidRh   = 0.0f;
  static bool hasValidDht    = false;
  static unsigned long lastValidDhtMs = 0;
  pinMode(DHT_PIN, INPUT_PULLUP);
  delayMicroseconds(30);
  if (digitalRead(DHT_PIN) == HIGH) {
    float t = dht.readTemperature();
    float h = dht.readHumidity();
    if (!isnan(t) && t >= -10.0f && t <= 80.0f && !isnan(h) && h >= 0.0f && h <= 100.0f) {
      lastValidTemp  = t;
      lastValidRh    = h;
      hasValidDht    = true;
      lastValidDhtMs = millis();
    }
  }
  if (voc_logic::isSensorCacheFresh(hasValidDht, lastValidDhtMs, millis(), SENSOR_CACHE_TTL_MS)) {
    d.temp = lastValidTemp;
    d.rh   = lastValidRh;
  } else {
    d.temp = -999.0f;
    d.rh   = -1.0f;
  }

  // CCS811 (TVOC/eCO2)
  // ชดเชยอุณหภูมิ/ความชื้นทุก 60 วินาที เฉพาะเมื่อ DHT22 มีค่าจริงสดอยู่
  static unsigned long lastEnvUpdate = 0;
  if (isCcsReady && d.temp > -40.0f && d.rh >= 0.0f && (millis() - lastEnvUpdate >= 60000UL)) {
    lastEnvUpdate = millis();
    ccs.setEnvironmentalData((uint8_t)d.rh, d.temp);
  }

  static float lastValidTvoc = 0.0f;
  static float lastValidEco2 = 0.0f;
  static bool hasValidCcs    = false;
  static unsigned long lastValidCcsMs = 0;

  if (isCcsReady) {
    if (ccs.checkError()) {
      // เคลียร์ ERROR_ID register ที่ค้างบนชิป CCS811 (เช่นจาก I2C glitch ตอนรีเลย์สับ)
      ccs.readData();
    } else if (ccs.available() && !ccs.readData()) {
      uint16_t raw_tvoc = ccs.getTVOC();
      uint16_t raw_eco2 = ccs.geteCO2();
      // กรองขยะ I2C bus error frames (เช่น 64319, 39064, 32800) ซึ่งทำให้ AI ทายแอลกอฮอล์ผิดพลาด
      // ช่วงสเปกปกติของ CCS811: TVOC = 0 - 1187 ppb (สูงสุดไม่เกิน 2000), eCO2 = 400 - 8192 ppm
      if (raw_tvoc <= 2000 && raw_eco2 >= 400 && raw_eco2 <= 8192) {
        lastValidTvoc  = (float)raw_tvoc;
        lastValidEco2  = (float)raw_eco2;
        hasValidCcs    = true;
        lastValidCcsMs = millis();
      }
    }
  }
  if (voc_logic::isSensorCacheFresh(hasValidCcs, lastValidCcsMs, millis(), SENSOR_CACHE_TTL_MS)) {
    d.tvoc = lastValidTvoc;
    d.eco2 = lastValidEco2;
  } else {
    // ต้องพ้นทั้งเวลาจากข้อมูลล่าสุด และพ้นเวลาตั้งตัวหลัง reconnect (lastCcsInitMs) เกิน 30 วิ จึงจะตัด offline
    // ป้องกันลูปตายที่ retry ต่อสำเร็จแล้วโดนตัด offline ทันทีในลูปถัดไปก่อนชิปส่งเฟรมแรก
    if (voc_logic::shouldMarkSensorOffline(isCcsReady, lastValidCcsMs, hasValidCcs, lastCcsInitMs, millis(), SENSOR_CACHE_TTL_MS)) {
      isCcsReady = false;
      Serial.println("[ERR] CCS811 ไม่มีข้อมูลใหม่เกิน 30 วิ (จะลองต่อใหม่ทุก 15 วิ)");
    }
    d.tvoc = -1.0f;
    d.eco2 = -1.0f;
  }

  // PMS5003 (PM2.5 & PM10) — จัดหัวเฟรม 0x42 อัตโนมัติ + วนอ่านจนได้เฟรมล่าสุด และจำค่าล่าสุดไว้สูงสุด 20 วิกันกระพริบ -1
  static float lastValidPm25 = -1.0f;
  static float lastValidPm10 = -1.0f;
  static unsigned long lastValidPmMs = 0;
  PM25_AQI_Data pmData;
  int pmFrames = 0;
  while (Serial2.available() >= 32 && pmFrames < 12) {
    int skipped = 0;
    while (Serial2.available() > 0 && Serial2.peek() != 0x42 && skipped < 256) {
      Serial2.read();
      skipped++;
    }
    if (Serial2.available() < 32) break;
    if (aqi.read(&pmData)) {
      lastValidPm25 = pmData.pm25_env;
      lastValidPm10 = pmData.pm100_env;
      lastValidPmMs = millis();
    } else if (Serial2.available() > 0) {
      Serial2.read(); // ข้ามไบต์ 0x42 ปลอมเพื่อหาหัวเฟรมถัดไป
    }
    pmFrames++;
  }
  if (lastValidPmMs > 0 && (millis() - lastValidPmMs <= 20000)) {
    d.pm25 = lastValidPm25;
    d.pm10 = lastValidPm10;
  } else {
    d.pm25 = -1;
    d.pm10 = -1;
  }

  // Analog MQs (ESP32 ADC) — capture MQ-3 spread at sample time so buffered frames stay accurate
  d.mq2    = readMedianAdc(MQ2_PIN);
  d.mq3    = readMedianAdc(MQ3_PIN, &d.mq3_spread);
  d.mq8    = readMedianAdc(MQ8_PIN);
  d.mq135  = readMedianAdc(MQ135_PIN);

  // MiCS-6814 ผ่าน ADS1115 (16-bit ADC @ GAIN_ONE ±4.096V, R_in = 6.0 MOhm)
  // อ่าน A0=CO, A1=NO2, A2=NH3 และ A3=V_DD (3.3V Ratiometric Reference ถ้าต่อสายไว้)
  // ป้องกันไฟกระชากจังหวะรีเลย์สับทำให้ค่าตกเป็น 0 mV ชั่วคราว: ลอง probe ซ้ำทันที 1 รอบ + ใช้ sliding cache 15 วิ ก่อนส่ง -1 (nullptr)
  static int lastValidCo = -1, lastValidNo2 = -1, lastValidNh3 = -1, lastValidVdd = 3300;
  static bool hasValidAds = false;
  static unsigned long lastValidAdsMs = 0;
  const unsigned long ADS_CACHE_TTL_MS = 15000UL;

  bool adsResponsive = (isAdsReady && adsActiveBus != nullptr && i2cProbeAddr(*adsActiveBus, 0x48));
  if (!adsResponsive && isAdsReady && adsActiveBus != nullptr) {
    delay(5);
    adsResponsive = i2cProbeAddr(*adsActiveBus, 0x48);
  }
  if (adsResponsive) {
    adsConsecutiveMisses = 0;
    int v0 = (int)(ads.computeVolts(ads.readADC_SingleEnded(0)) * 1000.0f);
    int v1 = (int)(ads.computeVolts(ads.readADC_SingleEnded(1)) * 1000.0f);
    int v2 = (int)(ads.computeVolts(ads.readADC_SingleEnded(2)) * 1000.0f);
    int v3 = (int)(ads.computeVolts(ads.readADC_SingleEnded(3)) * 1000.0f);
    lastValidCo  = max(0, v0);
    lastValidNo2 = max(0, v1);
    lastValidNh3 = max(0, v2);
    lastValidVdd = (v3 >= 2500 && v3 <= 3600) ? v3 : 3300;
    hasValidAds  = true;
    lastValidAdsMs = millis();
  } else if (isAdsReady) {
    adsConsecutiveMisses++;
    if (adsConsecutiveMisses >= 3) {
      isAdsReady = false;
      Serial.println("[ERR] ADS1115 ขาดการเชื่อมต่อ 3 รอบติด (จะลองต่อใหม่ทุก 15 วิ)");
    }
  }
  if (voc_logic::isSensorCacheFresh(hasValidAds, lastValidAdsMs, millis(), ADS_CACHE_TTL_MS)) {
    d.mics_co  = lastValidCo;
    d.no2      = lastValidNo2;
    d.nh3      = lastValidNh3;
    d.mics_vdd = lastValidVdd;
  } else {
    d.mics_co  = -1;
    d.no2      = -1;
    d.nh3      = -1;
    d.mics_vdd = 3300;
  }

  return d;
}

// ─── OTA Diagnostic Report ───────────────────────────────────
void reportOtaStatus(const char* status, int errCode, const char* errDetail) {
  if (!ensureWifi()) return;
  JsonDocument doc;
  doc["box_id"] = BOX_ID;
  doc["version"] = FIRMWARE_VER;
  doc["status"] = status;
  doc["error_code"] = errCode;
  doc["error_detail"] = errDetail;
  String payload;
  serializeJson(doc, payload);

  feedWdt();
  int code = -1;
  {
    WiFiClientSecure client;
    HTTPClient http;
    if (beginApi(http, client, apiUrl("/api/ota/report"), 8000, true)) {
      code = http.POST(payload);
      http.end();
    }
  }
  feedWdt();
  Serial.printf("[OTA Report] %s (ver %s) -> HTTP %d\n", status, FIRMWARE_VER, code);
}

// ─── Send to API ─────────────────────────────────────────────
bool sendData(const SensorData& d, bool allowBuffer) {
  if (!ensureWifi()) {
    if (allowBuffer) {
      pushOfflineReading(d);
      Serial.printf("[Buffer] Wi-Fi offline; buffered reading (%u/%d)\n",
                    (unsigned)offlineBuf.size(), OFFLINE_BUF_CAPACITY);
    }
    return false;
  }

  JsonDocument doc;
  doc["box_id"]            = BOX_ID;
  doc["hw_rev"]            = HW_REV;
  doc["firmware_ver"]      = FIRMWARE_VER;
  doc["seq_no"]            = ++packetSeqNo;
  // Monotonic device runtime lets the backend account actual sensor operating
  // hours and identify ESP32 reboots without relying on server wall-clock.
  doc["device_uptime_sec"] = millis() / 1000UL;
  doc["wifi_rssi"]         = (WiFi.status() == WL_CONNECTED) ? WiFi.RSSI() : 0;
  doc["free_heap_kb"]      = (int)(ESP.getFreeHeap() / 1024);
  doc["reset_reason"]      = getResetReasonStr();
  if (d.temp > -100.0f) doc["temp"] = d.temp; else doc["temp"] = nullptr;
  if (d.rh >= 0.0f)     doc["rh"]   = d.rh;   else doc["rh"]   = nullptr;
  if (d.pm25 >= 0.0f)   doc["pm25"] = d.pm25; else doc["pm25"] = nullptr;
  if (d.pm10 >= 0.0f)   doc["pm10"] = d.pm10; else doc["pm10"] = nullptr;
  if (d.tvoc >= 0.0f)   doc["tvoc"] = d.tvoc; else doc["tvoc"] = nullptr;
  if (d.eco2 >= 0.0f)   doc["eco2"] = d.eco2; else doc["eco2"] = nullptr;
  doc["fan1"]              = fan1State;
  doc["fan2"]              = fan2State;
  doc["fan3"]              = fan3State;
  
  // Note: Backend might need update to save mq2 if needed
  doc["mq2"]        = d.mq2;
  // MQ-3 median and stability spread captured together in readSensors(). A spread
  // above 150 ADC counts means this frame is too noisy for an alcohol alert.
  doc["mq3"]        = d.mq3;
  doc["mq3_spread"] = d.mq3_spread;
  doc["mq3_ready"]  = isMq3Ready();
  doc["mq135"]      = d.mq135;
  doc["mq8"]      = d.mq8;
  if (d.mics_co >= 0) doc["mics_co"] = d.mics_co; else doc["mics_co"] = nullptr;
  if (d.no2 >= 0)     doc["no2"]     = d.no2;     else doc["no2"]     = nullptr;
  if (d.nh3 >= 0)     doc["nh3"]     = d.nh3;     else doc["nh3"]     = nullptr;
  doc["mics_vdd"] = d.mics_vdd;

  // Edge ML (passive): on-chip int8 prediction, reported for comparison with the server model.
  {
    float edgeFeat[voc_tinyml::INPUT_DIM];
    if (voc_edge::computeFeatures(d.mq2, d.mq3, d.mq135, d.mq8, d.mics_co, d.no2, d.nh3,
                                  d.pm25, d.tvoc, edgeFeat)) {
      float edgeOut[voc_tinyml::OUTPUT_DIM];
      uint32_t t0 = micros();
      voc_tinyml::predictConcentrationsInt8(edgeFeat, edgeOut);
      uint32_t inferUs = micros() - t0;
      doc["edge_model"]        = voc_tinyml::MODEL_ID;
      doc["edge_alcohol_ppm"]  = edgeOut[0];
      doc["edge_infer_us"]     = inferUs;
      static uint32_t edgeLogCount = 0;
      if ((edgeLogCount++ % 20U) == 0U) {
        Serial.printf("[EdgeML] %s alcohol=%.1f ppm (%lu us)\n", voc_tinyml::MODEL_ID, edgeOut[0], (unsigned long)inferUs);
      }
    } else {
      doc["edge_model"] = nullptr;
    }
  }

  if (SESSION_ID > 0) doc["session_id"] = SESSION_ID;
  else doc["session_id"] = nullptr;

  String payload;
  serializeJson(doc, payload);

  static int consecutiveFailures = 0;
  static bool hasLoggedFirstOk = false;
  static String lastAiPred = "";

  // Close the ingest TLS session before acting on commands/OTA so we never hold two ~40 KB TLS contexts concurrently.
  feedWdt();
  int code = -1;
  String resp;
  {
    WiFiClientSecure client;
    HTTPClient http;
    if (beginApi(http, client, apiUrl("/api/ingest"), 8000, true)) {
      code = http.POST(payload);
      if (code == 200) {
        resp = http.getString();
      }
      http.end();
    }
  }
  feedWdt();

  if (code == 200) {
    bool recoveredFromError = (consecutiveFailures > 0);
    consecutiveFailures = 0;
    // พิมพ์สถานะปกติแค่ครั้งแรก หรือตอนเพิ่งกู้คืนจาก Error เท่านั้น (ไม่ให้รก Serial Monitor)
    if (!hasLoggedFirstOk || recoveredFromError) {
      hasLoggedFirstOk = true;
      Serial.printf("[ONLINE] Streaming OK -> T:%.1f RH:%.0f | TVOC:%.0f PM25:%.0f | MQ3:%d CO:%d\n",
                    d.temp, d.rh, d.tvoc, d.pm25, d.mq3, d.mics_co);
    }
    
    // Parse AI prediction (พิมพ์เฉพาะเมื่อผลทำนายเปลี่ยนไปจากเดิม)
    JsonDocument resp_doc;
    if (deserializeJson(resp_doc, resp) == DeserializationError::Ok) {
      const char* pred = resp_doc["ai"]["prediction"] | "—";
      float conf       = resp_doc["ai"]["confidence"] | 0.0;
      if (lastAiPred != String(pred)) {
        lastAiPred = String(pred);
        Serial.printf("[AI] Status changed -> %s (%.1f%%)\n", pred, conf);
      }

      // ─── Session piggyback (backend >= 2026-12-20): 0 = no open session ───
      if (resp_doc["session_id"].is<int>()) {
        int sid = resp_doc["session_id"].as<int>();
        if (sid != SESSION_ID) {
          SESSION_ID    = sid;
          SESSION_LABEL = sid > 0 ? String(resp_doc["session_label"] | "") : String("");
          if (sid > 0) Serial.printf("[Session] Active: #%d — %s\n", SESSION_ID, SESSION_LABEL.c_str());
          else         Serial.println("[Session] Ended");
        }
      }

      // ─── Instant 3-Fan Remote Actuation Piggyback ────────────
      if (resp_doc["fan_control"].is<JsonObject>()) {
        JsonObject fc = resp_doc["fan_control"].as<JsonObject>();
        if (fc["active_low"].is<bool>()) {
          setFanRelayPolarity(fc["active_low"].as<bool>());
        }
        if (fc["apply"] | false) {
          bool f1 = fc["fan1"] | false;
          bool f2 = fc["fan2"] | false;
          bool f3 = fc["fan3"] | false;
          bool isAuto = fc["auto_mode"] | false;
          fanBoostActive = false;
          savedPreBoostValid = false;
          if (isAuto) {
            fanManualOverride = false;
            setFansState(false);
          } else {
            applyThreeFans(f1, f2, f3, true);
          }
          int cmdId = fc["command_id"] | 0;
          if (cmdId > 0) {
            ackDeviceCommand(cmdId, "COMPLETE", "3-fan state applied via ingest response");
          }
        }
      }

      // ─── Cloud Pull OTA Auto Update (CORE_SPEC 6.5) ──────────
      bool otaAvailable = resp_doc["ota"]["available"] | false;
      const char* otaVer = resp_doc["ota"]["version"] | "";
      const char* otaUrl = resp_doc["ota"]["url"] | "";
      bool isRollback    = resp_doc["ota"]["rollback"] | false;

      bool shouldUpdate = false;
      if (otaAvailable && strlen(otaVer) > 0 && strlen(otaUrl) > 0) {
        if (isRollback && strcmp(otaVer, FIRMWARE_VER) != 0) {
          shouldUpdate = true;
          Serial.printf("\n[Cloud OTA] Rollback target detected: %s (current: %s)\n", otaVer, FIRMWARE_VER);
        } else if (isNewerVersion(otaVer, FIRMWARE_VER)) {
          shouldUpdate = true;
          Serial.printf("\n[Cloud OTA] Newer version available: %s (current: %s)\n", otaVer, FIRMWARE_VER);
        }
      }

      if (shouldUpdate) {
        if (hasFailedOta && lastFailedOtaVer == String(otaVer) &&
            (millis() - lastFailedOtaMs) < OTA_FAIL_BACKOFF_MS) {
          static unsigned long lastBackoffLogMs = 0;
          if (millis() - lastBackoffLogMs >= 60000UL) {
            lastBackoffLogMs = millis();
            unsigned long remainSec = (OTA_FAIL_BACKOFF_MS - (millis() - lastFailedOtaMs)) / 1000UL;
            Serial.printf("[Cloud OTA] Skipping failed version %s (backoff %lu s remaining)\n", otaVer, remainSec);
          }
        } else {
          if (!performCloudOTA(otaUrl)) {
            hasFailedOta = true;
            lastFailedOtaVer = String(otaVer);
            lastFailedOtaMs = millis();
          }
          return true;
        }
      }
    }
    return true;
  } else {
    consecutiveFailures++;
    Serial.printf("[ERR] HTTP %d (Failures: %d)\n", code, consecutiveFailures);
    if (allowBuffer && shouldBufferHttpCode(code)) {
      pushOfflineReading(d);
      Serial.printf("[Buffer] HTTP %d retryable; buffered reading (%u/%d)\n",
                    code, (unsigned)offlineBuf.size(), OFFLINE_BUF_CAPACITY);
    } else if (allowBuffer) {
      Serial.printf("[Buffer] HTTP %d non-retryable; dropping frame\n", code);
    }

    // หากต่อ @NU-WiFi/NU-WiFi แล้วพบ Redirect (301, 302) หรือล้มเหลว 2 ครั้งติด ให้ re-auth เฉพาะตอนต่อเน็ต NU เท่านั้น
    bool isNuWifi = isNuNetwork();
    if (isNuWifi && (code == 301 || code == 302 || consecutiveFailures == 2)) {
      Serial.println("[NU Net] Captive session expired! Re-authenticating automatically...");
#if defined(NU_USERNAME) && defined(NU_PASSWORD)
      performNuWebLogin();
#endif
    } else if (consecutiveFailures >= 6) {
      Serial.println("[WiFi] Multiple transmission failures. Reconnecting Wi-Fi stack...");
      WiFi.disconnect();
      feedWdt();
      delay(1000);
      feedWdt();
      if (ensureWifi(true)) {
#if defined(NU_USERNAME) && defined(NU_PASSWORD)
        if (isNuNetwork()) {
          performNuWebLogin();
        }
#endif
      }
      consecutiveFailures = 0;
    }
  }
  return false;
}

void flushOfflineBuffer() {
  int flushed = 0;
  SensorData oldest;
  while (offlineBuf.peek(oldest) && flushed < 3) {
    esp_task_wdt_reset();
    if (!sendData(oldest, false)) break;
    offlineBuf.dropOldest();
    flushed++;
  }
  if (flushed > 0) {
    Serial.printf("[Buffer] Flushed %d buffered readings (remaining: %u)\n",
                  flushed, (unsigned)offlineBuf.size());
  }
}

// ─── Cloud Pull OTA Execution ────────────────────────────────
bool performCloudOTA(const char* ota_url) {
  Serial.printf("[Cloud OTA] Pulling firmware from Cloud: %s\n", ota_url);

  // Security Gate 1: Enforce HTTPS Protocol
  if (!ota_url || strncmp(ota_url, "https://", 8) != 0) {
    Serial.println("[Cloud OTA Security] REJECTED: Firmware URL must use secure HTTPS!");
    reportOtaStatus("REJECTED_INSECURE_PROTOCOL", 403, "HTTPS required");
    return false;
  }

  // Security Gate 2: Strict Origin Whitelist (requires trailing '/' after host)
  if (!isTrustedOtaUrl(ota_url, API_BASE)) {
    Serial.println("[Cloud OTA Security] REJECTED: Firmware URL is not from a trusted whitelisted server!");
    reportOtaStatus("REJECTED_UNTRUSTED_HOST", 403, "Untrusted domain");
    return false;
  }

  // Prepare authenticated download request (SEC-03: Send DEVICE_TOKEN in HTTP Authorization header only, never in URL query)
  String targetUrl = String(ota_url);
  #ifdef DEVICE_TOKEN
  if (strlen(DEVICE_TOKEN) > 0) {
    httpUpdate.setAuthorization("device", DEVICE_TOKEN);
  }
  #endif

  // พัก Hardware Task Watchdog ชั่วคราวระหว่างดาวน์โหลด/แฟลช 1.2MB ผ่าน HTTPS เพื่อไม่ให้ WDT 30 วิตัดกลางทาง
  if (wdtRegistered) {
    esp_task_wdt_delete(NULL);
    wdtRegistered = false;
  }

  WiFiClientSecure otaClient;
#if OTA_TLS_VERIFY
  otaClient.setCACert(OTA_ROOT_CA_BUNDLE);
#else
  otaClient.setInsecure();
#endif
  otaClient.setTimeout(30);
  httpUpdate.rebootOnUpdate(true);
  httpUpdate.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);

  t_httpUpdate_return ret = httpUpdate.update(otaClient, targetUrl.c_str());
  esp_task_wdt_add(NULL);
  wdtRegistered = true;
  esp_task_wdt_reset();

  if (ret == HTTP_UPDATE_FAILED) {
    int errCode = httpUpdate.getLastError();
    String errStr = httpUpdate.getLastErrorString();
    Serial.printf("[Cloud OTA] Failed! Error (%d): %s\n", errCode, errStr.c_str());
    reportOtaStatus("FAILED", errCode, errStr.c_str());
    return false;
  } else if (ret == HTTP_UPDATE_OK) {
    Serial.println("[Cloud OTA] Update success! Rebooting into new firmware...");
    return true;
  }
  return false;
}

// ─── Loop ────────────────────────────────────────────────────
void loop() {
  // Feed Hardware Task Watchdog every iteration
  esp_task_wdt_reset();

  // OTA Server handlers (only when OTA password is configured safely)
  if (otaEnabled) {
    server.handleClient();
    ArduinoOTA.handle();
  }

  unsigned long now = millis();

  // 1. Session Polling & Background Retry สำหรับเซนเซอร์ที่ยังไม่พร้อม
  if ((!isCcsReady || !isAdsReady) && (now - lastSensorRetryMs >= SENSOR_RETRY_INTERVAL_MS)) {
    lastSensorRetryMs = now;
    retryOfflineSensors();
  }
  if (now - lastSessionPoll >= SESSION_POLL_MS) {
    lastSessionPoll = now;
    fetchActiveSession();
  }
  if (now - lastCommandPoll >= COMMAND_POLL_MS) {
    lastCommandPoll = now;
    pollDeviceCommand();
  }

  // 2. Warmup Check
  if (isWarmup) {
    if (now >= WARMUP_TIME_MS) {
      isWarmup = false;
      Serial.println("[System] Warmup complete! Starting data stream...");
    } else {
      // สามารถใส่ LED กระพริบตรงนี้ได้
      return; 
    }
  }

  // 3. Sensor Reading, Local L1 Fail-safe & Cloud Sending
  if (now - lastSend >= SEND_INTERVAL_MS) {
    lastSend = now;
    SensorData d = readSensors();
    evaluateLocalFailSafe(d);
    if (SESSION_ID > 0) {
      Serial.printf("[Rec] Session #%d — %s\n", SESSION_ID, SESSION_LABEL.c_str());
    }
    if (sendData(d, true) && !offlineBuf.empty()) {
      flushOfflineBuffer();
    }
  }

#if defined(NU_USERNAME) && defined(NU_PASSWORD)
  // 4. Proactive NU Net Session Refresh ทุก 3 ชม. (รีเซ็ตเวลาก่อนโดนตัดรอบ 10 ชม.)
  if (isNuNetwork() && (now - lastNuReauth >= NU_REAUTH_INTERVAL_MS)) {
    lastNuReauth = now;
    Serial.println("\n[NU Net] Proactive session keep-alive (3h timer)...");
    performNuWebLogin();
  }
#endif
}
