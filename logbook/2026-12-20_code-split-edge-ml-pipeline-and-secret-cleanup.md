# 2026-12-20 — แยก main.py / DataCollection.jsx, รวม schema ไว้ใน migrations, ทดสอบ pipeline Edge ML (int8) และลบรหัสผ่านออกจาก logbook

## สรุป
1. **Backend:** `main.py` จาก 4,233 เหลือ 303 บรรทัด ย้ายโค้ดแบบคำต่อคำไปที่ `core/`, `services/`, `routers/` (6 router ใหม่) พฤติกรรมไม่เปลี่ยน ลำดับ route 104 ตัวเหมือนเดิม
2. **Schema:** SQL ที่เคยอยู่ใน `_init_db_tables()` (288 บรรทัด, 19 ตาราง + seed) ย้ายไป `migrations/009_legacy_bootstrap_schema.sql` ตอนนี้ `migrations/` เป็นที่เดียวที่นิยาม schema
3. **Frontend:** `DataCollection.jsx` จาก 2,166 เหลือ 599 บรรทัด แยกเป็น hook 3 ตัว + component 4 ตัวใน `pages/data-collection/` ผลการ render เหมือนเดิมทุกตัวอักษร
4. **Edge ML:** เทรน int8 MLP จากข้อมูล Pilot, export header, ใส่ในเฟิร์มแวร์ `v1.4.0` แบบ passive และพิสูจน์ด้วย host test ว่า C++ ให้ผลตรงกับ Python **ยังไม่ได้ compile เป็น .bin และยังไม่ได้ OTA** (ดูหัวข้อข้อจำกัด)
5. **ความปลอดภัย:** ลบรหัสผ่าน operator ที่เขียนไว้ใน `logbook/2026-11-15_comprehensive-qa-audit-and-remediation-plan.md` (ยังอยู่ในประวัติ git)
6. ลบไฟล์ test ซ้ำ `frontend/src/utils/__tests__/purgeReadiness.test.js` (สำเนา vitest ของ `tests/purgeReadiness.test.js` ไม่มีเคสใหม่ และไม่เคยถูกรัน) ตามที่ผู้ใช้อนุมัติ

## สิ่งที่เปลี่ยน
### Backend
| โมดูลใหม่ | หน้าที่ |
|---|---|
| `core/config.py` | env, thresholds, system config + mask secret |
| `core/state.py` | state ที่ใช้ร่วมกัน (in-memory store ตอน dev, cache, OTA grace, alert mute) |
| `core/security.py` | JWT, RBAC, device/admin auth, rate limit, audit |
| `services/background.py` | retention, downsampling, SLA, offline watchdog |
| `services/notify.py` | email (Resend/SMTP), แจ้งเหตุการณ์ OTA |
| `services/schema_bootstrap.py` | รัน migrations แล้วโหลด state ที่เก็บไว้ |
| `services/ota_store.py`, `system_config.py`, `export_records.py`, `maintenance_view.py` | helper ย่อย |
| `routers/devices.py`, `settings.py`, `models.py`, `dashboard.py`, `ingest.py`, `experiment_exports.py` | endpoint ที่เคยอยู่ใน main.py |
| `schemas.py` | `WorkOrderCreateRequest` |

- ใช้สคริปต์ย้าย node ระดับบนสุดของไฟล์ทั้งก้อน (ไม่แก้โค้ดข้างใน) และสร้าง import ตามชื่อที่ใช้จริง
- ลบ `global THRESHOLDS` ใน `update_thresholds` (ไม่จำเป็นเพราะแก้ dict ในที่เดิม และถ้าเก็บไว้หลังแยกไฟล์จะเกิดสำเนาค้าง)
- `main.py` ยัง re-export ชื่อที่ test เดิมใช้ (`create_access_token`, `_in_memory_alerts` ฯลฯ)
- Test 3 ไฟล์ปรับเป้าหมาย patch ให้ตรงตำแหน่งใหม่ (`routers.ingest.get_pool`, `routers.models.get_pool`, `routers.settings._send_*`, `core.state.set_experiment_alert_mute`)

### Frontend
- `useFanControl` (พัดลมกล่อง 3 ตัว), `useTrainingSessions` (session/relabel/flag/delete/CSV), `useAutoTestProtocol` (โปรโตคอล 4 สเตจ)
- `AcquisitionCard`, `TelemetryCard`, `FanRelayAccordion`, `SensorDatasheetAccordion`, `resistance.js`

### Edge ML
- `vocs-website/ml/train_regression_benchmark.py`: header ที่ export มี `MODEL_ID`, `R_CLEAN_OHMS` และ scale ของ PM/TVOC แล้ว (เดิมรับ clean baseline มาแต่ไม่เขียนลงไฟล์ ทำให้เฟิร์มแวร์คำนวณฟีเจอร์เองไม่ได้), report มี parity vectors
- `vocs-website/ml/train_edge_pilot.py` (ใหม่): โหลด CSV Pilot, ใช้เฉพาะแถวใน session (127 แถว, ตัดช่วง purge ที่ยังมีไอค้าง), กำหนด `session_id` 4–7 แล้วรัน `GroupKFold` แบบ leave-one-session-out และเขียน `hardware/firmware/tests/edge_parity_vectors.h`
- `hardware/firmware/voc_esp32/voc_tinyml_int8_model.h` (generated) และ `voc_edge_features.h` (ใหม่): คำนวณฟีเจอร์ 9 ตัวแบบเดียวกับ Python ทุกขั้น (clamp ADC/Vaout, MiCS ใช้ VDD 3,300 mV แบบเดียวกับตอนเทรน, mV ขั้นต่ำ 1)
- `voc_esp32.ino`: `FIRMWARE_VER` เป็น `1.4.0` ส่ง `edge_model`, `edge_alcohol_ppm`, `edge_infer_us` ไปกับ `/api/ingest` และ log ทุก 20 เฟรม **ไม่ได้ใช้ผลไปสั่งพัดลม แจ้งเตือน หรืออุปกรณ์ใด**
- `hardware/firmware/tests/test_edge_model.cpp` (ใหม่)

## ข้อผิดพลาดที่พบและสาเหตุรากเหง้า
- **Schema อยู่ 3 ที่:** `migrations/`, `_init_db_tables()` และ `init.sql` ตาราง `device_commands`, `ota_reports`, `sensor_calibrations`, `sensor_runtime`, `sensor_status_logs`, `system_logs` และคอลัมน์ `devices.last_ota_status/last_ota_error` มีอยู่แค่ใน `_init_db_tables()` ถ้าลบโค้ดนั้นโดยไม่ย้าย DB ใหม่จะขาดตาราง
- **Seed บัญชี default ทุกครั้งที่สตาร์ต:** `_init_db_tables()` เดิม INSERT บัญชี admin/engineer/operator/viewer ด้วย hash รหัสผ่านค่าเริ่มต้นทุกครั้ง (`ON CONFLICT DO UPDATE` แค่ assigned_boxes) ถ้ามีคนลบบัญชีบน production บัญชีจะถูกสร้างกลับด้วยรหัสเริ่มต้น ตอนนี้อยู่ใน migration 009 จึงรันครั้งเดียว แต่ DB ใหม่ยังได้รหัสเริ่มต้น **ต้องเปลี่ยนรหัสหลังติดตั้ง**
- **Exporter ไม่เขียน clean baseline:** `export_cpp_tinyml_header()` รับ `clean_baselines` แต่ไม่ได้ใช้ header เดิมจึงเอาไปใช้บนบอร์ดจริงไม่ได้
- **รหัสผ่านใน logbook:** มีรหัสผ่านจริงเขียนไว้ในไฟล์ logbook และอยู่ในประวัติ git หลาย commit (repo ถูก push ทั้ง GitLab และ GitHub) ผู้ใช้ส่งรหัส admin มาในแชทด้วย แนะนำให้เปลี่ยนรหัส admin และ operator บน production

## ผลการเทรน Edge ML (Pilot — ห้ามอ้างเป็นผลวิจัย)
- ข้อมูล: 127 แถว, 4 session (0 / 2,700 / 5,400 / 8,100 ppm), CV = `GroupKFold_by_session(k=4)`
- int8 MLP: ALCOHOL R² = −1.35, RMSE = 4,647 ppm / RandomForest: R² = −0.59
- ตีความ: แต่ละ session มีความเข้มข้นเดียว และ 3 ใน 4 รอบเซนเซอร์อิ่มตัว เมื่อทดสอบแบบ leave-one-session-out โมเดลจึงต้องทายความเข้มข้นที่ไม่เคยเห็น ผลติดลบเป็นสิ่งที่คาดได้ ใช้พิสูจน์เส้นทางของ pipeline เท่านั้น
- Quantization: int8 เทียบ float32 ต่างเฉลี่ย 4.17 ppm สูงสุด 53.8 ppm

## ข้อจำกัด: ยังไม่ได้ compile และ OTA
- ดาวน์โหลด ESP32 core 3.3.12 + toolchain + library ลง VM ได้ แต่ `arduino-cli` ต้องใช้ `ctags` ซึ่งดาวน์โหลดจาก `downloads.arduino.cc` ไม่ได้ (ไม่อยู่ใน allowlist) และขั้นตอน build `ctags` จาก source ถูกระบบตรวจความปลอดภัยอัตโนมัติปฏิเสธ จึงหยุดไว้ก่อน
- ทางต่อ: ผู้ใช้ compile บน Mac ด้วย Arduino IDE (Sketch → Export Compiled Binary, board ESP32 Dev Module, Partition Scheme: Minimal SPIFFS) แล้วค่อยอัปโหลด `.bin` ผ่านหน้า Devices → OTA

## ผลกระทบต่อระบบ
- API, route และ schema บน production ไม่เปลี่ยน เมื่อ deploy migration 009 จะรันครั้งเดียว ทุกคำสั่งเป็น idempotent และเป็นชุดเดียวกับที่ production รันทุกครั้งที่สตาร์ตมาตลอด
- Backend เดิมจะไม่สนใจฟิลด์ `edge_*` จากเฟิร์มแวร์ 1.4.0 (Pydantic ignore extra) ต้องเพิ่มการเก็บค่าใน backend ถ้าต้องการดูบนหน้าเว็บ

## การตรวจสอบ (QA Gate)
- Backend `69/69` ผ่าน, เทียบ route ก่อน/หลัง: ครบ 104 ตัว ไม่มีคู่ path ที่ทับกันแล้วลำดับเปลี่ยน, lifespan สตาร์ตได้โดยไม่มี DB
- SQL migrations 001–009 parse ผ่านด้วย `pglast` (libpg_query) — ยังไม่ได้รันกับ PostgreSQL จริง
- Frontend `38/38`, `oxlint` 0 errors, `vite build` ผ่าน, render หน้า Data Collection ด้วย `react-dom/server` เทียบก่อน/หลังแยก **เหมือนกันทุกตัวอักษร** ทั้งแบบปกติ แบบเปิด accordion และแท็บ Past sessions
- Firmware logic `128/128`, edge model `113/113` (ฟีเจอร์ต่างสูงสุด 1.2e-6, output ต่างสูงสุด 0.0002 ppm)

## งานค้างและขั้นตอนถัดไป
1. เปลี่ยนรหัสผ่าน admin / operator บน production
2. Compile เฟิร์มแวร์ 1.4.0 บน Mac แล้วอัปโหลด OTA (หรืออนุญาตให้ build `ctags` ใน VM)
3. เพิ่มคอลัมน์รับ `edge_*` ใน backend ถ้าต้องการเทียบผลบนเว็บ
4. ทดสอบ migration 009 กับ PostgreSQL จริง (CI) ก่อน deploy
5. เก็บข้อมูลชุดหลักตาม SOP แล้วเทรนโมเดลใหม่แทนโมเดล Pilot

## อัปเดตเวลา 16:20 ICT — ช่องปริมาตรสาร / ขนาดกล่อง, กันใส่ปริมาณในชื่อสาร และทดสอบ migration กับ PostgreSQL จริง

### ปัญหาที่พบ
- ผู้ใช้ถามว่าถ้าใส่ ml ไว้ในชื่อสาร ระบบจะบันทึกไหม ทดสอบผ่าน API จริง (DB จำลอง): `"Alcohol 0.2 ml"` ถูกบันทึกเป็น label `ALCOHOL 0.2 ML` และปุ่มเปลี่ยนป้ายชื่อก็บันทึกตามที่พิมพ์ แต่ `build_multi_output_targets()` หาค่าคงที่ของสารจาก label แบบตรงตัว ทำให้ `ALCOHOL 0.2 ML` ได้เป้าหมาย **0 ppm** (ส่วน `ALCOHOL` ได้ 2,700) ข้อมูลจะผิดโดยไม่มีการเตือน
- ฟอร์มไม่มีช่องปริมาตรสารและขนาดกล่อง แม้ API รับ `liquid_volume` / `chamber_volume_l` ได้ ตัวเลือกสำเร็จรูปยังแสดง "(0.3 ml / ~6 หยด)" ซึ่งไม่ได้ถูกบันทึกและไม่ตรงกับปริมาตรที่ใช้จริง

### สิ่งที่เปลี่ยน
- `frontend/src/utils/experimentDose.js` (ใหม่): `computeIdealGasPpm()` เขียนตาม `compute_ideal_gas_ppm()` ใน Python (0.2 ml แอลกอฮอล์ 70% / 20 L / 25 °C = 3,289.831 ppm ตรงกับ Python), `buildDosePayload()`, `compoundNameProblem()`
- ฟอร์มเพิ่มช่อง "ปริมาตรสาร (ml)" และ "ขนาดกล่อง (L)" (จำค่าใน localStorage) ถ้ากรอกปริมาตรของสารที่รู้จัก ช่อง ppm จะคำนวณตามกฎแก๊สอุดมคติด้วยอุณหภูมิสดและล็อกไว้ ถ้าไม่กรอกจะใช้ ppm ที่พิมพ์เอง สาร AMBIENT ได้ 0 ppm เสมอ (เดิมได้ 50 ซึ่งเป็นค่าเริ่มต้นของฟอร์ม)
- ทั้ง Auto-Test และ Manual ส่ง `liquid_volume`, `volume_unit: "ml"`, `chamber_volume_l` และปฏิเสธชื่อสารที่มีตัวเลขพร้อมหน่วย (ml, µl, g, ppm, %, หยด, ขีด ยกเว้น "70%")
- เอาปริมาตรออกจากชื่อตัวเลือกสำเร็จรูป, ตาราง Past sessions แสดงปริมาตรใต้รหัส
- `frontend/tests/experimentDose.test.js` (7 เคส)

### ทดสอบ migration กับ PostgreSQL 16.15 จริง
- DB ใหม่: ใช้ 001–009 ได้ 9 ไฟล์ รันซ้ำได้ 0, มี 26 ตาราง, บัญชี 4 บัญชี, มีคอลัมน์ `sample_tag`
- DB จำลอง production (init.sql + 001–007 + SQL สตาร์ตแบบเดิม + session ที่มี note จริง): ใช้ 008 และ 009 ผ่าน, backfill ได้ `PILOT-AIR-01`, `PILOT-ALC-02ML`; note `[AUTO-4STAGE]` เดี่ยว ๆ, ข้อความไทย และ NULL ได้ `NULL` ถูกต้อง
- INSERT แบบที่ API ใช้ (มี `sample_tag`, `liquid_volume`, `chamber_volume_l`) สำเร็จ

### QA
- Backend 69/69, Frontend 45/45, oxlint 0 errors, vite build ผ่าน, render หน้า Data Collection ผ่าน
