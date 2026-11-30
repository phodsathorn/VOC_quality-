# 2026-11-30 — สรุปปัญหาที่พบและการแก้ไขระหว่างทดสอบฮาร์ดแวร์จริง พร้อมอัปโหลดโค้ดและผังวงจรล่าสุดทั้งหมดขึ้น Repository

## สรุป
รวบรวมบันทึกปัญหาทางฮาร์ดแวร์และซอฟต์แวร์ทั้งหมดที่พบและแก้ไขจนสำเร็จระหว่างการทดสอบกล่องเซนเซอร์ `BOX-001` ร่วมกับเว็บแดชบอร์ด (`voc-quality.vercel.app`) และ Backend API (`voc-backend-api.onrender.com`) พร้อมคอมมิตและพุชไฟล์ที่ค้างอยู่ในฝั่ง `hardware/` (ผังวงจร 3 พัดลม `GPIO 25 / 26 / 4` และไดอะแกรมมาตรฐาน IEC) ขึ้นทั้ง GitLab (`origin`) และ GitHub (`github`) ให้สมบูรณ์

## ปัญหาที่พบและแนวทางแก้ไข (Troubleshooting & Root Causes)

### 1. ปัญหาการคอมไพล์เฟิร์มแวร์ ESP32
- **ESP32 Arduino Core 3.x Watchdog API เปลี่ยนแปลง (`esp_task_wdt_init`)**:
  - *อาการ:* Compile Error `invalid conversion from 'uint32_t' to 'const esp_task_wdt_config_t*'` บน ESP32 Core `3.3.12` (ESP-IDF v5.x)
  - *การแก้ไข:* เพิ่มเงื่อนไข `#if ESP_ARDUINO_VERSION >= ESP_ARDUINO_VERSION_VAL(3, 0, 0)` ใน [`voc_esp32.ino`](file:///Users/urworld/paper_sensor_VOC/hardware/firmware/voc_esp32/voc_esp32.ino) เพื่อใช้โครงสร้าง `esp_task_wdt_config_t` และยังคงรองรับ Core 2.x
- **iCloud Drive ดึงโฟลเดอร์ไลบรารี Arduino ขึ้น Cloud (`Operation timed out`)**:
  - *อาการ:* `ArduinoJson/.../math.hpp: Operation timed out` และ `FS.h: No such file or directory`
  - *การแก้ไข:* สั่ง `Download Now` / `Keep Downloaded` บนโฟลเดอร์ `Documents/Arduino` ใน macOS Finder เพื่อป้องกัน iCloud Drive offload ไฟล์ไลบรารี

### 2. ปัญหาการเชื่อมต่อ Wi-Fi และส่งข้อมูลขึ้นเว็บ
- **บอร์ดต่อ Wi-Fi ติด (เห็น IP ในเราเตอร์) แต่ไม่ยอมส่งข้อมูล (`wifiMulti.run()` คืนค่าออฟไลน์)**:
  - *สาเหตุ:* เมื่อสแกนเจอ SSID ใน `setup()` โค้ดเดิมสั่ง `WiFi.begin()` โดยไม่ลงทะเบียนเข้า `wifiMulti.addAP()` ทำให้ `wifiMulti.run()` ใน `sendData()` คิดว่ายังไม่เชื่อมต่อ
  - *การแก้ไข:* ย้าย `wifiMulti.addAP(...)` ให้ทำงานเสมอตั้งแต่เริ่ม `setup()` และตรวจ `WiFi.status() != WL_CONNECTED && wifiMulti.run() != WL_CONNECTED` พร้อมรองรับ `DEVICE_TOKEN` ของบอร์ดทดลองใน Backend (`main.py`)

### 3. ปัญหาค่าตั้งค่าและป้ายแจ้งเตือนบนหน้าเว็บ
- **ค่าตั้งค่าและปุ่มพัดลมรีเซ็ตกลับเป็นค่าเริ่มต้นเมื่อรีเฟรชหน้าเว็บ**:
  - *สาเหตุ:* State เดิมเก็บใน React `useState` และ `_box_fan_states` ใน RAM บน Backend เท่านั้น
  - *การแก้ไข:* บันทึกสถานะพัดลม 3 ตัว, ฟอร์ม/ตารางบันทึกผลการทดลอง 5 ชีต, และค่าตั้งค่าระบบ 5 แท็บ (`Settings.jsx`) ลงฐานข้อมูล PostgreSQL (`maintenance_state` JSONB) ควบคู่กับ `localStorage` พร้อมอัปเดตตัวแปร `THRESHOLDS` จริงใน Backend
- **ป้ายตัวเลขแจ้งเตือนสีแดง (`3`) และจุดแดงที่กระดิ่งไม่หายเมื่อกดเข้าไปดูหน้า `/alerts`**:
  - *การแก้ไข:* เพิ่มระบบติดตามรายการที่อ่านแล้ว (`voc_last_read_alert_id`), Auto-Resolve แจ้งเตือน `Offline` ทันทีเมื่อบอร์ดส่งข้อมูลเข้ามาที่ `/api/ingest`, และเพิ่มปุ่ม **"เคลียร์แจ้งเตือนที่ค้างทั้งหมด"** (`POST /api/alerts/resolve-all`)

### 4. ปัญหาฮาร์ดแวร์รีเลย์และพัดลม 3 ตัว (`GPIO 25`, `GPIO 26`, `GPIO 4`)
- **I2C Auto-Scanner ไปยึดขาพัดลม `GPIO 26` และ `GPIO 4`**:
  - *การแก้ไข:* ลบ `{26, 27}` และ `{4, 15}` ออกจากรายการสแกน `BUS1_PAIRS` / `BUS2_PAIRS` ใน `voc_esp32.ino` ทั้งหมด
- **แรงดันตกคร่อม Step-Down (`LM2596` Dropout Voltage)**:
  - *อาการ:* ป้อน Power Supply `5V` เข้า Step-Down แล้วไฟตกเหลือ `4.1V` และเหลือ `3.1V` ที่ขั้วรีเลย์ ทำให้พัดลม 5V ไม่หมุน
  - *การแก้ไข:* บายพาสต่อตรงจาก Power Supply `5V` เข้าสู่ราง `5V Rail` (หรือใช้ไฟเข้า `9V–12V` หากต้องการผ่าน Step-Down) จนได้ไฟ `5.0V` เต็มที่และพัดลมหมุนได้ปกติ
- **บอร์ดรีเลย์ 5V Active LOW ค้างเปิดตลอดเมื่อสั่ง `HIGH (3.3V)` จาก ESP32**:
  - *สาเหตุ:* แรงดันต่างศักย์ `5V - 3.3V = 1.7V` ยังมีกระแสไหลผ่าน Optocoupler ทำให้รีเลย์ไม่ยอมตัด
  - *การแก้ไข:* สร้างฟังก์ชัน `writeRelayPin()` ใน `voc_esp32.ino` ใช้โหมด **`pinMode(pin, INPUT)` (High-Z)** เมื่อสั่งปิด (`OFF`) และ `pinMode(pin, OUTPUT); digitalWrite(pin, LOW);` เมื่อสั่งเปิด (`ON`) พร้อมสั่งปิดพัดลมทั้ง 3 ตัวตั้งแต่บรรทัดแรกของ `setup()` และเพิ่มปุ่มสลับ `Active HIGH / Active LOW` บนหน้าเว็บ
- **บอร์ดรีเลย์เสีย / ช่องรีเลย์ช็อตค้าง**:
  - *อาการ:* ถอดสาย `IN` ออกแล้วไฟ LED บนรีเลย์ช่องนั้นยังติดค้างและพัดลมหมุนตลอดเวลา
  - *การแก้ไข:* ตรวจพบว่าวงจรขับของช่องรีเลย์ดังกล่าวช็อตลงกราวด์ จึงย้ายไปใช้งานช่องรีเลย์ที่ 4 (`IN4 / COM4 / NO4`) ที่ยังว่างอยู่บนบอร์ดแทน

## สิ่งที่อัปโหลดขึ้น Repository ในรอบนี้
- ไฟล์ผังวงจรและเอกสารฮาร์ดแวร์ที่เพิ่มพัดลมตัวที่ 3 (`GPIO 4`) และไดอะแกรม IEC:
  - [`hardware/README.md`](file:///Users/urworld/paper_sensor_VOC/hardware/README.md)
  - [`hardware/wiring/wiring_design.md`](file:///Users/urworld/paper_sensor_VOC/hardware/wiring/wiring_design.md)
  - [`hardware/current_wroom32/generate_schematic.py`](file:///Users/urworld/paper_sensor_VOC/hardware/current_wroom32/generate_schematic.py) และไฟล์ผลลัพธ์ (`VOC_WROOM32_Current_2026-11-02.json`, `.svg`, `connections.json`, `verification.json`)
  - [`hardware/current_wroom32/generate_iec_circuit_diagram.py`](file:///Users/urworld/paper_sensor_VOC/hardware/current_wroom32/generate_iec_circuit_diagram.py) และ [`VOC_WROOM32_IEC_Circuit_Diagram.svg`](file:///Users/urworld/paper_sensor_VOC/hardware/current_wroom32/VOC_WROOM32_IEC_Circuit_Diagram.svg)
  - [`logbook/2026-11-23_add-sample-chamber-relay-fan-wiring.md`](file:///Users/urworld/paper_sensor_VOC/logbook/2026-11-23_add-sample-chamber-relay-fan-wiring.md)
  - [`logbook/2026-11-30_hardware-troubleshooting-and-full-repo-sync.md`](file:///Users/urworld/paper_sensor_VOC/logbook/2026-11-30_hardware-troubleshooting-and-full-repo-sync.md)

## การตรวจสอบ
- ตรวจสอบ `git status` สะอาด 100% ไม่มีไฟล์ค้างหรือไฟล์ความลับ (`secrets.h` ถูกกันด้วย `.gitignore`)
- พุชซิงก์ครบทั้ง `origin/main` (GitLab) และ `github/main` (GitHub)

## สถานะและงานค้าง
- [x] อัปโหลดโค้ด Firmware, Backend, Frontend, ผังวงจร และ Logbook ทั้งหมดขึ้น GitLab และ GitHub เรียบร้อย
- [x] สร้างไฟล์ Checklist ส่งต่อให้ทีมตรวจสอบความพร้อมก่อนเริ่มทดลองที่ [`docs/testing/PRE_EXPERIMENT_HANDOVER_CHECKLIST.md`](file:///Users/urworld/paper_sensor_VOC/docs/testing/PRE_EXPERIMENT_HANDOVER_CHECKLIST.md)
- [ ] ทำการทดลองเก็บข้อมูลสารเดี่ยว 4 ชนิดและสารผสม 2 ชนิดตามใบงาน 12 หน้า และ Export Excel/CSV สำหรับ Paper วิจัยและเทรนโมเดล AI

---

## อัปเดตเวลา 19:13 ICT — ตรวจสอบความสอดคล้องของเว็บไซต์ตาม Checklist และ README พร้อมแก้ไขจุดตกหล่น

### สิ่งที่เปลี่ยน
1. **`vocs-website/frontend/src/pages/DataCollection.jsx`:**
   - แก้ไขบั๊กใน `fetchLiveTelemetry()` ที่เดิมไม่ได้คงค่า `active_low` ไว้ตอนซิงก์สถานะพัดลมจากเซิร์ฟเวอร์ (หลังผ่านไป 15 วินาที ทำให้ปุ่มทริกรีเลย์หลุดจาก `Active LOW` เป็น `Active HIGH`) โดยให้คงค่า `d.fans.active_low` หรือค่าเดิม (`prev.active_low ?? true`) เสมอ
   - ตั้งค่า default parameter `nextActiveLow = fans.active_low ?? true` ใน `handleSetThreeFans()`
2. **`vocs-website/backend/main.py`:**
   - ปรับค่าเริ่มต้น fallback ของพัดลม 3 ตัวใน `ThreeFanControlBody`, `get_device_three_fans()`, และ `/api/ingest` ให้สอดคล้องกับ `BOX-001` และ Checklist (ปิดพัดลมทั้ง 3 ตัวเป็นค่าเริ่มต้น `False` และ `active_low: True`, preset `STAGE1_BASELINE_OFF`)
   - แก้ไขค่าเริ่มต้นของ `fan_control_resp["active_low"]` ใน `/api/ingest` จาก `False` เป็น `True`
3. **`vocs-website/frontend/src/components/Layout.jsx` & `HeaderBar.jsx`:**
   - ปรับรอบการซิงก์สถานะอุปกรณ์/แจ้งเตือนเป็นทุก `3000ms` (3 วินาที) พร้อมส่ง `lastUpdated` ไปยัง `HeaderBar` เพื่อให้อัปเดตเวลาที่มุมขวาบนตรงตาม Checklist ส่วนที่ 3.1

### เหตุผลและผลกระทบ
- ป้องกันไม่ให้โหมด `Active LOW (0V=ติด)` บนหน้า `/data-collection` สลับกลับเป็น `Active HIGH` เองระหว่างการทดลอง
- ให้ค่าเริ่มต้นพัดลมทั้ง 3 ตัวใน Backend ทุกเส้นทางปิดสนิท (`OFF`) และใช้ `Active LOW` ตรงตามพฤติกรรมบอร์ด ESP32 และบอร์ดรีเลย์ 5V

### การตรวจสอบ
- `npm.cmd --prefix vocs-website/frontend test`: ผ่านครบ 16/16 tests
- `npm.cmd --prefix vocs-website/frontend run lint`: ผ่าน 0 errors (18 warnings)
- `npm.cmd --prefix vocs-website/frontend run build`: คอมไพล์ผ่าน (`built in 1.88s`)
- `python -m py_compile vocs-website/backend/main.py`: ผ่าน (Exit code 0)
