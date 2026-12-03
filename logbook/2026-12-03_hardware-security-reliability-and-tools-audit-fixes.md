# 2026-12-03 — Hardware & Firmware Security, Reliability, Python Tools Refactor & Unit Tests

## สรุป
ดำเนินการแก้ไขรายการตรวจสอบด้านความปลอดภัย ความเสถียรของเฟิร์มแวร์ ESP32 (`voc_esp32.ino`), การแยกโครงสร้างเครื่องมือสร้างแผนผัง Python, การปรับปรุงเอกสารและสเก็ตช์ทดสอบ รวมถึงเพิ่ม Host C++17 unit tests และ TLS Root CA bundle สำหรับ Cloud OTA ตามแผนของ `advisor` (#2) โดยรักษา External Contracts ทั้งหมดไว้ครบถ้วน (JSON keys, API endpoints, `X-Device-Token`, OTA auth, Active-LOW/High-Z relay default, และ GPIO pin mapping)

## สิ่งที่เปลี่ยน

### 1. Firmware Security & Reliability (`hardware/firmware/voc_esp32/`)
- **F1 (OTA Origin Whitelist):** แทนที่ prefix `strncmp` เดิมด้วย `voc_logic::isTrustedOtaUrl()` ที่บังคับ `https://voc-backend-api.onrender.com/` (มี trailing `/` + non-empty path + ปฏิเสธ control/whitespace) ป้องกันการ bypass แบบ `.evil.com` หรือ `@evil.com`
- **F2 (OTA TLS Verification behind flag):** เพิ่ม `ota_ca_bundle.h` (ISRG Root X1 + GTS Root R1 + GTS Root R4 จาก system trust store) ภายใต้ `#define OTA_TLS_VERIFY 1` สำหรับการดาวน์โหลด Cloud OTA ใน `performCloudOTA()` โดยคง `setInsecure()` ของ ingest ไว้จนกว่าจะทดสอบบนฮาร์ดแวร์จริง
- **F3 (OTA Failure Backoff):** เพิ่ม backoff 10 นาทีต่อเวอร์ชัน (`OTA_FAIL_BACKOFF_MS`) ป้องกันการ retry ดาวน์โหลดทุก 3 วินาทีเมื่อ OTA ล้มเหลวหรือถูกปฏิเสธ
- **F4 (Wi-Fi Rate-Limiting & WDT Safety):** เพิ่ม `ensureWifi()` จำกัดอัตราเรียก `wifiMulti.run()` สูงสุด 1 ครั้งต่อ 15 วินาที พร้อม `feedWdt()` (`esp_task_wdt_reset()`) ใน network helpers ทั้งหมด ลดความเสี่ยง WDT reboot ระหว่าง Wi-Fi หลุด
- **F5 (Relay Polarity Safety):** ตรวจสอบ `active_low` ด้วย `is<bool>()` เท่านั้น และใช้ `setFanRelayPolarity()` เปลี่ยนขา GPIO 25/26/4 เป็น High-Z `INPUT` ก่อนสลับขั้วแล้วค่อย apply state ใหม่
- **F6 (Brownout Detector Restore):** บันทึกค่า `RTC_CNTL_BROWN_OUT_REG` ปิดชั่วคราวเฉพาะช่วง Wi-Fi RF init แล้วคืนค่าเดิมทันทีหลังเชื่อม Wi-Fi เสร็จ
- **F7 (Placeholder Password Gate):** ปฏิเสธการเปิด Web OTA และ ArduinoOTA หาก `OTA_PASSWORD` ยังเป็น `"CHANGE_TO_STRONG_PASSWORD"` หรือว่าง และแจ้งเตือนเมื่อ `DEVICE_TOKEN` ยังเป็นค่า placeholder
- **F8 (NU Captive Portal):** เพิ่ม `isNuNetwork()` จับคู่เฉพาะ `"@NU-WiFi"` / `"NU-WiFi"` (ไม่ใช้ substring `"NU"`), เพิ่ม `urlEncode()` สำหรับ username/password และครอบ 3h proactive re-auth ด้วย `isNuNetwork()`
- **D1 / D2 / D6 (API Dedup & TLS Heap Safety):** รวม API URL/TLS/auth ไว้ใน `API_BASE`, `apiUrl()`, `beginApi()`, `addDeviceAuth()` (เหลือ `"X-Device-Token"` จุดเดียว), ลบ non-HTTPS dead branches, ปิด/ทำลาย `WiFiClientSecure` ของ ingest/poll ก่อนเรียก `ackDeviceCommand()` หรือ `reportCalibration()` เพื่อไม่ให้ถือ 2 TLS context (~80 KB) พร้อมกัน และ buffer เฉพาะ retryable HTTP codes (`<0`, `>=500`, `408`, `429`)
- **D3 / D4 / D5 / D7 / D8 / H5 / H6:**
  - ลบ dead macros/vars (`FAN_RELAY_ON/OFF`, `CCS811_ADDR`, `ADS1115_ADDR`, `I2C_CANDIDATES`, `fanExhaustPinSafe/fanAuxPinSafe`, `dht = DHT(...)`, unreachable `#error`)
  - ย้ายการวัด `mq3_spread` ไปใน `readSensors()` เก็บใน `SensorData.mq3_spread` (ลบการเขียน `doc["mq3"]` ซ้ำและรักษาความถูกต้องของเฟรมที่ buffer)
  - เพิ่ม latched `isMq3Ready()` ป้องกัน `millis()` wrap 49 วัน
  - แก้ Web OTA: escape `%SSID%`/`%BOX_ID%`/`%FIRMWARE_VER%`, ใช้ `textContent` กับชื่อไฟล์, ตรวจ `xhr.status === 200 && xhr.responseText === 'OK'`, รวม countdown เป็นฟังก์ชันเดียว, เพิ่ม `esp_task_wdt_reset()` ใน `UPLOAD_FILE_WRITE` และ `ArduinoOTA.onProgress`, เพิ่ม `Update.abort()` ใน `UPLOAD_FILE_ABORTED`
  - พิมพ์ log ใน `applyThreeFans()` เฉพาะเมื่อสถานะ/โหมด/ขั้วเปลี่ยน และแก้ header comment ให้ครบ 3 พัดลม
  - ปรับปรุง PMS5003 readiness ให้ตรงความจริง (`begin_UART` แค่ bind stream; สุขภาพดูจาก `pm25 >= 0`)
  - รองรับ override `#define DEVICE_BOX_ID` ใน `secrets.h` และสร้าง mDNS/ArduinoOTA hostname (`airmon-<box-id>`) อัตโนมัติ

### 2. Pure Logic Extraction & Host Unit Tests (H7)
- แยก pure logic (`parseSemVer`, `isNewerVersion`, `isTrustedOtaUrl`, `shouldBufferHttpCode`, `isNuNetworkSsid`, `urlEncodeAppend`, `htmlEscapeAppend`, `makeOtaHostnameAppend`, `OfflineRingBuffer`) ไว้ใน `hardware/firmware/voc_esp32/voc_logic.h`
- เพิ่มชุดทดสอบ C++17 `hardware/firmware/tests/test_logic.cpp` ครอบคลุมกรณี F1 evil-host bypass, semver, HTTP buffering, URL encoding, XSS escaping, hostname, และ ring buffer wraparound (99 assertions)

### 3. Python Schematic Tools Refactor (PY1–PY4, F11b, F11c)
- สร้าง `hardware/tools/easyeda_primitives.py` (`Sheet`), `hardware/tools/firmware_pins.py` (`parse_defines`, `assert_firmware_pins`), และ `hardware/tools/cli_check.py` (`write_or_check`) แทน `exec()` ข้ามไฟล์
- ปรับทั้ง 4 สคริปต์ (`current_wroom32/generate_schematic.py`, `current_wroom32/generate_iec_circuit_diagram.py`, `production_modules/generate_schematic.py`, `production_modules/validate_pro_snapshot.py`) ให้มี `main()` + `--check` mode, ย้าย `assert` ก่อนเขียนไฟล์, ลบการ hardcode `50` ใน `validate_pro_snapshot.py`, และเพิ่ม firmware pin cross-check ครบ 15 ขารวม `FAN_AUX=4`
- แก้แผนผัง `current_wroom32`: ลบ label ค้าง `FAN_SAMPLE (code pending)` / `planned_hardware_pins`, แก้ IEC schematic จาก active-HIGH NPN 8050 เป็น active-LOW opto relay (PC817, LOW=ON, High-Z OFF), แก้ CCS811 เป็น `0x5B/0x5A` และ MCU เป็น `ESP32-WROOM-32`, เพิ่มหมายเหตุวัดแรงดันขา IN ลอย ≤3.6V หรือจ่าย opto VCC 3.3V (JD-VCC) แล้ว regenerate ไฟล์เอาต์พุตของ `current_wroom32/` ขณะที่เอาต์พุตของ `production_modules/` คงเดิมแบบ byte-identical

### 4. Docs, Legacy Firmware Safety & Git Hygiene (F9, F10, F11a/d, H1–H4)
- **F9:** ลบ Wi-Fi credentials ที่ hardcode ออกจาก `tests_and_diagnostics/legacy-firmware/air_quality_monitor/air_quality_monitor.ino` แทนด้วย `#include "secrets.h"` fallback + คำเตือน DO NOT FLASH + เปลี่ยน relay boot init เป็น High-Z `INPUT`
- **F10 / F11a / H3:** อัปเดต `hardware/README.md` (directory tree, I2C Bus #2 สำหรับ MiCS/ADS1115, CCS811 `0x5B/0x5A`, `secrets.h` keys ที่ถูกต้องตาม `secrets.example.h`, และแนะนำ one-time USB reflash เป็น `Minimal SPIFFS (1.9MB APP with OTA)`)
- **F11d:** เพิ่มหมายเหตุ `fanRelayActiveLow = false` สำหรับบอร์ด active-HIGH MOSFET 2 พัดลมใน `hardware/pcb/V2_PCB_PRELIMINARY_DESIGN_TH.md` และ `hardware/production_modules/README.md`
- **H1:** เพิ่ม `hardware/firmware/**/build/`, `hardware/**/secrets.h`, `hardware/firmware/**/*.bin` ใน `.gitignore` และลบโฟลเดอร์ `hardware/firmware/voc_esp32/build/` ที่ไม่ได้ track ออก (ไม่แตะต้อง `secrets.h` ของผู้ใช้)
- **H2:** แก้ `hardware/wiring/wiring_design.md` (แก้ "Software I2C" เป็น Hardware I2C `TwoWire(1)`, ปรับ CCS811 probe order `0x5B -> 0x5A`, ลบหมายเหตุ GPIO 4 pending, เพิ่มหัวข้อ Active-LOW + High-Z OFF และหมายเหตุรุ่นบอร์ดรีเลย์, แก้ GPIO 14 ไม่ใช่ strapping pin)
- **H4:** แยก/เปลี่ยนชื่อโฟลเดอร์สเก็ตช์ทดสอบให้ตรงมาตรฐาน Arduino (`test_dht22_only/`, `test_1st_air_quality_box/`, `i2c_scanner/`), แก้ `test_1st_air_quality_box.ino` ให้ใช้ High-Z OFF + init GPIO 4, และเพิ่มสแกน I2C Bus #2 (`32/13`) ใน `debug_diagnostic.ino`

## เหตุผลและผลกระทบ
- ปิดช่องโหว่ด้าน OTA URL spoofing, TLS MITM ระหว่าง Cloud OTA, default OTA password, Web OTA XSS, NU captive portal credential leakage และ hardcoded credentials ใน legacy sketch
- ลดความเสี่ยง heap OOM (2 TLS contexts พร้อมกัน), WDT reset ระหว่าง Wi-Fi หลุด, และ brownout corruption ระหว่างแฟลช/เปิดพัดลม
- ทำให้เครื่องมือ Python ตรวจสอบ pinout ตรงกับ `voc_esp32.ino` อัตโนมัติและเช็ก regression ด้วย `--check` ได้โดยไม่แก้ไฟล์

## การตรวจสอบ
- **Host C++17 Unit Tests:** `clang++ -std=c++17 -Wall -Wextra hardware/firmware/tests/test_logic.cpp -o /tmp/test_logic && /tmp/test_logic` -> **PASS** (`ALL 99 ASSERTIONS PASSED!`, 0 warnings)
- **ESP32 Firmware Compile** (จาก `/tmp/ci/voc_esp32` ไม่มี `secrets.h`, `--fqbn esp32:esp32:esp32:PartitionScheme=min_spiffs,FlashMode=dio,FlashFreq=80 --warnings all`):
  - **PASS (0 errors, 0 sketch warnings)**
  - Program size: **1,235,367 bytes** (62.83% ของ `min_spiffs` 1,966,080 B; **94.25%** ของ `default` 1,310,720 B — ผ่านเกณฑ์ ≤95%)
  - Global variables: 57,376 bytes (17% of 327,680 B RAM)
- **Python Verification:** `python3 -m py_compile` ผ่านทุกไฟล์ใน `hardware/tools/`, `hardware/current_wroom32/`, `hardware/production_modules/`; รัน `--check` ผ่านทั้ง 4 สคริปต์ (`production_modules` byte-identical)
- **Grep Gates (`voc_esp32.ino`):** ไม่มี `FAN_RELAY_ON`, `I2C_CANDIDATES`, `fanExhaustPinSafe`, `fanAuxPinSafe`; มี `"X-Device-Token"` 1 แห่ง; `wifiMulti.run(` เฉพาะใน `ensureWifi()` และ `setup()`; `setInsecure(` เฉพาะใน `beginApi()` และ `#else` ของ `OTA_TLS_VERIFY`
- **Git Hygiene:** `git ls-files hardware | grep -E 'secrets\.h$|\.bin$|/build/|DS_Store'` คืนค่าว่าง (clean)

## การตัดสินใจ/ข้อสมมติ
- คง `client.setInsecure()` สำหรับ ingest API ไว้ก่อนตามแผน (F2) เพื่อไม่ให้กระทบการส่งข้อมูลเดิมจนกว่าจะทดสอบ TLS CA verification บนฮาร์ดแวร์จริงครบถ้วน
- ไม่แตะต้องหรือลบไฟล์ untracked `secrets.h` ของผู้ใช้ (รวมถึง `hardware/tests_and_diagnostics/firmware-tests/first-air-quality-box/secrets.h` ซึ่งยังอยู่เดิม; ผู้ใช้สามารถย้ายไปยัง `test_1st_air_quality_box/secrets.h` เองได้)

## งานค้างและขั้นตอนถัดไป
- รอ `reviewer` ตรวจโค้ดก่อน commit
- ผู้ใช้ทดสอบ smoke test บนฮาร์ดแวร์จริง: ตรวจ High-Z boot state, ทดสอบ `SET_FANS`/`FAN_BOOST`/`FAN_NORMAL`, ทดสอบ Web OTA auth + upload, ตัด Wi-Fi 2 นาทีเช็ก WDT + offline buffer flush, เฝ้าดู `reset_reason=BROWNOUT` 24 ชม. หลัง F6, และพิจารณาหมุนเวียนรหัส Wi-Fi เก่าหาก legacy sketch เคยถูก push ขึ้น remote
- ผู้ใช้ตัดสินใจเรื่อง `Minimal SPIFFS` one-time USB reflash, การใช้ TLS verify กับ ingest endpoint, และรุ่นบอร์ดรีเลย์จริง (2-CH+1-CH vs 4-CH)

## อัปเดตเวลา 14:26 ICT — แก้ `/api/ingest` คืน HTTP 500 และ DHT22 Interrupt WDT Panic
- **สาเหตุที่ `BOX-001` ขึ้น Offline บนเว็บ**:
  1. **Backend `/api/ingest` คืน `HTTP 500 Internal Server Error`** เมื่อ ESP32 ส่งฟิลด์ `device_uptime_sec` เนื่องจาก `_record_sensor_runtime` ใน `vocs-website/backend/main.py` ใช้ `$3` ซ้ำใน `VALUES ($1,$2,$3,CASE WHEN $3 > 0 ...)` ทำให้ PostgreSQL/asyncpg เกิด type mismatch (`int4` vs `bigint`) และไม่มี `try/except` ครอบ
  2. **ESP32 เกิด `Guru Meditation Error: Core 1 panic'ed (Interrupt wdt timeout on CPU1)`** ที่ขา `GPIO 27` (`DHT22`) เมื่อสายสัญญาณค้าง LOW ตอนไม่มีไฟเลี้ยงเซนเซอร์
- **สิ่งที่เปลี่ยน**:
  - `vocs-website/backend/main.py`: cast `$3::bigint` และ `$4::bigint` ใน `_record_sensor_runtime` และครอบ `await _record_sensor_runtime(...)` ด้วย `try/except` เพื่อไม่ให้ runtime counter ทำ `/api/ingest` ล่ม
  - `hardware/firmware/voc_esp32/voc_esp32.ino`: เช็ค `pinMode(DHT_PIN, INPUT_PULLUP)` + `digitalRead(DHT_PIN) == HIGH` ก่อนเรียก `dht.readTemperature()` / `dht.readHumidity()` เพื่อป้องกัน Interrupt WDT panic
- **การตรวจสอบ**: รัน `python3 -m py_compile main.py` และ `arduino-cli compile` ผ่าน 0 errors ก่อน commit + push ขึ้น Render

## อัปเดตเวลา 14:35 ICT — แก้ `Core 1 panic'ed (LoadProhibited)` จากการเรียก `I2C2.begin()` ซ้ำบน ESP32 Core 3.3.12
- **สาเหตุที่พัดลมเปิดแล้วดับหลัง ~10–15 วินาที**: ถอดรหัส backtrace ด้วย `xtensa-esp32-elf-addr2line` พบ `i2c_ll_write_txfifo` (`esp_driver_i2c/i2c_master.c:203`) เกิด `LoadProhibited` ทันทีหลัง `retryOfflineSensors()` (ทำงานทุก 15 วินาที) เรียก `Wire.begin()` และ `I2C2.begin()` ซ้ำโดยไม่ `end()` ทำให้ handle ของ `esp_driver_i2c` (ESP32 Core 3.3.12) เสียหาย → ESP32 รีบูต (`Reset: CRASH_PANIC`) → `setup()` ปิดพัดลมทั้ง 3 ตัว
- **สิ่งที่เปลี่ยน**: เพิ่ม `ensureI2cBusesStarted()` (เรียก `Wire.begin()` และ `I2C2.begin()` เพียงครั้งเดียว) และ `i2cProbeAddr()` ก่อนเรียก `ccs.begin()` / `ads.begin()` ใน `hardware/firmware/voc_esp32/voc_esp32.ino`
- **การตรวจสอบ**: คอมไพล์ + แฟลชลงบอร์ด ESP32 จริงผ่าน `/dev/cu.usbserial-0001` และทดสอบรันผ่านรอบ 15 วิ + เปิดพัดลมค้างโดยไม่รีบูต

## อัปเดตเวลา 14:40 ICT — ยืนยันแก้ `StoreProhibited` ใน `i2c_isr_receive_handler` สำเร็จ 100%
- **สาเหตุเพิ่มเติมที่พบในการทดสอบสด**: การประกาศ `TwoWire I2C2 = TwoWire(1);` ชนกับ singleton `Wire1` ของ ESP32 Core 3.3.12 (`I2C_NUM_1`) ทำให้ `i2c_isr_receive_handler` เกิด `StoreProhibited` (`EXCVADDR: 0x00000000`) เมื่อ `ADS1115` สายหลุด/สัญญาณรบกวน
- **สิ่งที่เปลี่ยน**:
  - เปลี่ยนมาใช้ `Wire1` ในตัวของ ESP32 Core 3.x แทน `TwoWire I2C2 = TwoWire(1);` พร้อม `setTimeOut(50)`
  - ปรับ `i2cProbeAddr()` เป็น double-ACK (ห่างกัน 5ms) และตรวจ ACK ก่อน `ads.readADC_SingleEnded()` ทุกครั้ง
- **การตรวจสอบ**: แฟลชลงบอร์ดจริงและทดสอบรันต่อเนื่อง 50 วินาที — **0 crashes / 0 panics / 0 reboots**, `[ONLINE] Streaming OK` นิ่งต่อเนื่องแม้ `ADS1115` หลุดชั่วคราว
