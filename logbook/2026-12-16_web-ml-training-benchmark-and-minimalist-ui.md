# Logbook: One-Click Web ML Training, 4-Model Benchmark (Cloud vs Edge ESP32 `.h`), and Minimalist `/data-collection` UI

- **Date:** 2026-12-16
- **Scope:** Backend ML training & Edge C99 export pipeline, FastAPI endpoints with RBAC, regression tests, and progressive-disclosure UI on `/data-collection`.

## 1. Summary of Changes

### Backend
- **Created `vocs-website/backend/ml_trainer.py`**:
  - Implemented top-level `VocPhysicsTransformer(BaseEstimator, TransformerMixin)` matching circuit constants in `ppmConverter.js` (`MQ_DIVIDER_GAIN=0.6`, `VC=5.0V`, `VREF=3.3V`, `ADC_MAX=4095`, `MQ_EFFECTIVE_RL_OHMS`, and MiCS-6814 `V_dd=3300mV` with channel pull-ups `100k/10k/100k Ω`).
  - Converts 7 gas channels (`mq2, mq3, mq135, mq8, mics_co, no2, nh3`) to `-ln(Rs / R_clean)` (clipped to `[-5, 5]`, with `R_clean` estimated from median `AMBIENT`/`CLEAN_AIR` rows or 10th percentile fallback) plus 5 environmental channels (`temp, rh, pm25, tvoc, eco2`).
  - Implemented `clean_sensor_dataframe(rows, trim_edge_frac=0.10)` filtering `quality_flag='OK'`, `is_valid=TRUE`, dropping nulls, `<= 0` ADC/mV, and rail-saturated readings (`mq* >= 4095`, `mics* >= 3300`), trimming 10% transition edges per `session_id` when `len >= 10`, and enforcing minimum viability (`>= 2` classes and `>= 6` clean rows).
  - Implemented `run_training_benchmark(rows, progress_cb)` evaluating 4 memory-safe (`n_jobs=1`) scikit-learn pipelines (`LogisticRegression`, `RandomForest`, `HistGradientBoosting`, `MLP`) using `GroupKFold` by `session_id` with safe fallback to `StratifiedKFold` or `small_dataset_fallback`.
  - Implemented pure-Python `generate_edge_header_c()` (zero TensorFlow dependency) exporting compact C99 `voc_edge_model.h` with `VOC_NUM_CLASSES`, `VOC_NUM_FEATURES`, `VOC_CLASS_NAMES`, `VOC_R_CLEAN`, `VOC_SCALER_MEAN`, `VOC_SCALER_SCALE`, `VOC_WEIGHTS`, `VOC_BIAS`, and inline `voc_edge_predict()`, plus exact Flash/RAM byte estimates.
  - Added FIFO-capped in-memory job store (`MAX_TRAINING_JOBS = 20`) to protect 512MB Render RAM.
- **Updated `vocs-website/backend/model_loader.py`**:
  - Added `get_model_meta_path()` and `get_model_meta()` (reading `model_meta.json` alongside `MODEL_PATH` without exposing absolute filesystem paths).
  - Ensured `load_model()` imports `ml_trainer` before `pickle.load` so `VocPhysicsTransformer` resolves reliably.
- **Updated `vocs-website/backend/main.py`**:
  - Added `POST /api/model/train` (RBAC: `admin`, `engineer`; 503 if DB pool unavailable; runs in `asyncio.to_thread` background task; returns HTTP `202`).
  - Added `GET /api/model/train/{job_id}` (RBAC: `admin`, `engineer`, `operator`; strict regex `job_id` validation).
  - Added `POST /api/model/train/{job_id}/activate` (RBAC: `admin`, `engineer`; atomic temp-file + `os.replace` persistence for `voc_model.pkl` and `model_meta.json`, reloads live model).
  - Added `GET /api/model/train/{job_id}/edge-header` (RBAC: `admin`, `engineer`; returns `text/x-chdr` attachment `voc_edge_model.h`).
  - Updated `GET /api/model/status` to include `"meta": get_model_meta()`.
- **Created `vocs-website/backend/tests/test_ml_training.py`**:
  - 9 unit & API tests covering RBAC boundaries (401/403/200), 503 DB guard, invalid/missing `job_id` (400/404), auto data cleaning, GroupKFold + small-dataset fallbacks, binary/multi-class C99 header generation, atomic activation in temp directory, and live `model_loader.predict()` round-trip.

### Frontend
- **Created `vocs-website/frontend/src/components/ModelTrainingCard.jsx`**:
  - Minimalist one-click training card with active Cloud model badge, role-aware primary CTA, 4-step live progress stepper (1.2s polling with unmount cleanup), cleaning summary pills, Winner + Edge ESP32 comparison cards, Activate on Cloud & Download ESP32 `.h` actions, inline error banner, and collapsed-by-default 4-model comparison table.
- **Updated `vocs-website/frontend/src/pages/DataCollection.jsx`**:
  - Reorganized into a calm top-to-bottom flow: Header → 2-card Acquisition → `<ModelTrainingCard />` → "Hardware & Research Tools (Advanced)" containing 3 collapsed-by-default accordions (3-Fan Relay Controller with live `IN1/IN2/IN3` pills, 8-Sensor Live Datasheet & R0 Calculator with quick Capture R0 button, and Paper & ML Research Workbook Tables).
- **Updated `vocs-website/frontend/src/locales/en.js` & `th.js`**:
  - Added 36 paired TH/EN i18n keys with full parity and clean language separation.

## 2. Issues Found & Root Cause Notes
- During initial E2E test execution (`test_04_full_e2e_train_poll_activate_predict_and_edge_header`), patching `get_pool()` with a minimal `_FakePool` lacking `fetchrow` caused `get_current_user_optional()` to catch an `AttributeError` and return `401`. Fixed by implementing `fetchrow` and `execute` on `_FakePool` in the test harness.

## 3. Verification & QA Gate
- **Backend Unit & API Tests**: `cd vocs-website/backend && ./venv/bin/python -m unittest discover -s tests` → **64/64 tests passed (OK)**.
- **Frontend Unit Tests**: `cd vocs-website/frontend && npm run test` → **27/27 tests passed** (including TH/EN locale parity).
- **Frontend Linter**: `cd vocs-website/frontend && npm run lint` → **0 errors** (0 warnings in `ModelTrainingCard.jsx`).
- **Frontend Production Build**: `cd vocs-website/frontend && npm run build` → **Succeeded (vite build)**.

## 4. Next Steps
- Hand off to `@architect` for diff audit, live browser visual inspection (1440×900), and final approval before any git commit/push.

---

## อัปเดตเวลา 16:04 ICT (16 ธ.ค. 2026) — ผลทดสอบท่อ ML 8 สารแบบแยก Sandbox (ไม่ปนข้อมูลจริง)

- **พื้นที่ทดสอบแยกเด็ดขาด:** `data/sandbox_sim_8classes/` (`README_SIMULATION_ONLY.md`, `sim_8classes_raw.csv`, `run_8class_sandbox_test.py`, `voc_edge_model.h`, `benchmark_report.json`) — ไม่เขียนลง PostgreSQL จริง และไม่ทับ `voc_model.pkl` จริง
- **การล้างข้อมูลอัตโนมัติ (`ml_trainer.clean_sensor_dataframe`):**
  - ข้อมูลดิบ `1,030 แถว` → ตัด Session `SUSPECT` ออก `40 แถว` เหลือ `990` → จับและตัดเฟรมเสียที่แทรกไว้ (`0 ADC / 0 mV / null`) ออกครบ **`30 / 30 แถว`** → ตัดขอบรอยต่อพัดลม (`10%` หัว-ท้าย × 24 sessions) ออก **`192 แถว`** → เหลือข้อมูลสะอาด **`768 แถว` (8 สาร × 96 แถว/สาร)**
- **ผล Benchmark 4 โมเดล (`GroupKFold(5)` ตาม `session_id`):**
  - `RandomForest` (Cloud): **Macro-F1 = `98.56%`**, Acc = `98.57%`, `187.4 ms` (**Winner**)
  - `HistGradientBoosting` (Cloud): Macro-F1 = `97.64%`, Acc = `97.66%`, `3,530.6 ms`
  - `MLP` (Cloud): Macro-F1 = `88.16%`, Acc = `88.28%`, `553.5 ms`
  - `LogisticRegression` (Cloud + Edge): Macro-F1 = `87.42%`, Acc = `87.50%`, `24.3 ms`
- **การยืนยันโค้ด ESP32 Edge AI (`voc_edge_model.h` ขนาด `5,217 bytes`):**
  - คอมไพล์ผ่านด้วย `g++ -std=c++17 -Wall -Wextra` **0 warnings / 0 errors** และทำนายตรงกับ Python `scikit-learn` **`80 / 80` (100%)**
- **เว็บจริง (`voc-quality.vercel.app/data-collection`):** กด `Stop sampling` ปิด Session อากาศสะอาด `SMP-2` (`AMBIENT`) เรียบร้อย เก็บ `SMP-1` และ `SMP-2` ไว้อย่างสมบูรณ์ (`0` console/HTTP errors)

---

## อัปเดตเวลา 16:25 ICT (16 ธ.ค. 2026) — แก้บัคบันทึก Settings ไม่ลง DB + เก็บไฟล์ OTA `.bin` ถาวรลง PostgreSQL (`BYTEA`)

- **`PUT /api/settings/config` (`main.py`, `Settings.jsx`):**
  - ลบการกลืน DB Exception (เดิมจับ `except Exception` แล้วคืน `200 OK` ทำให้หน้าเว็บขึ้น "บันทึกแล้ว" แต่พอรีเฟรชค่าหายกลับเป็นของเก่า) เปลี่ยนเป็นคืน HTTP `500` ทันทีหาก DB มีปัญหา + ใช้ `json.dumps(..., default=str)`
  - เพิ่ม `no2`, `nh3` เข้า `_sync_thresholds_from_config()` และให้ `Settings.jsx` อัปเดต state จากผลตอบกลับของ Server ทันทีหลังกด Save
- **OTA Binary Persistence & Rollback (`routers/ota.py`, `migrations/007_ota_binary_persistence.sql`):**
  - เพิ่มคอลัมน์ `ota_firmwares.binary_data BYTEA` และ `maintenance_state.updated_at TIMESTAMPTZ` ใน migration `007` (รันอัตโนมัติตอนบูต)
  - บันทึก `.bin` ลง PostgreSQL ทุกครั้งที่ Upload และกู้คืนอัตโนมัติใน `POST /api/ota/rollback` (แก้ `strip_v=True`), `GET /api/ota/status`, และ `GET /api/ota/download` เพื่อให้ Rollback ทำงานได้ถาวรแม้ Render รีสตาร์ต Container
- **QA Gate:** Backend `64/64` ผ่าน, Frontend `27/27` ผ่าน, `oxlint 0 errors`, `vite build ✓ built`

---

## อัปเดตเวลา 16:45 ICT (16 ธ.ค. 2026) — แก้บัคจริง 4 กลุ่มจาก Live Walkthrough + เพิ่มระบบทดสอบส่ง Email SMTP

### 1. ข้อผิดพลาดที่พบและสาเหตุรากเหง้า (Root Cause Analysis)
1. **หน้า `/history` และกราฟ 24 ชม. บน `/` ขึ้นว่าไม่มีข้อมูลย้อนหลัง:**
   - **สาเหตุ 1 (`/api/readings/trends`, `/api/air-quality/daily`, `_fetch_export_records`):** โค้ดส่งสตริง `YYYY-MM-DD` เข้าพารามิเตอร์ `$N::timestamptz` และ `$N::date` ของ `asyncpg` ซึ่ง `asyncpg` บังคับรับ `datetime.datetime` / `datetime.date` จริงเท่านั้น ทำให้เกิด `DataError` และถูกจับคืน `[]`
   - **สาเหตุ 2 (`/api/dashboard/history?range=24h`):** ดึงแถวดิบทุกเฟรมย้อนหลัง 24 ชม. โดยไม่มีการ Downsample (สูงถึง ~43,000 แถว) ทำให้โหลดช้าและหน่วงบนเบราว์เซอร์
2. **หน้า `/alerts` DOM บวม + หน่วยผิด + คำปนภาษา:**
   - `Alerts.jsx` ใช้ `Array.from({ length: totalPages })` เรนเดอร์ปุ่มเลขหน้าพร้อมกันทุกหน้า (3,959 ปุ่ม)
   - `IncidentDrawer.jsx` ฮาร์ดโค้ด `.replace(')', ' ppb)')` กับทุกเซนเซอร์ ทำให้ `PM25` และ `MQ8` แสดงหน่วยเป็น `ppb` แทน `µg/m³` / `ADC`
   - `offlineAlertFormat.js` แทนที่คำว่า `นาที` ก่อน `วินาที` ทำให้ `2 นาที 32 วินาที` เพี้ยนเป็น `2m 32 วิm`
3. **หน้า `/kiosk`:**
   - แถบ `Demo Mode:` แสดงค้างอยู่บนหน้า Production
   - ป้ายสถานะ `Fine Particulate (PM2.5)` ฮาร์ดโค้ดสีเขียว `Normal` โดยไม่เช็คเกณฑ์ `pm25Warn` / `pm25Crit`
4. **ความเรียบร้อย UI/i18n และ Email SMTP:**
   - `DataCollection.jsx` พิมพ์ชื่อเซนเซอร์ `MiCS-5524 (CO)` แทน `MiCS-6814 (CO)`
   - `NotificationsTab.jsx` มีลูกศร native ซ้อนกับไอคอน `ChevronDown` บน `<select>` และยังไม่มีปุ่มส่งอีเมลทดสอบ (`POST /api/email/test`)
   - `Maintenance.jsx` แสดงข้อความ `70 วันที่แล้ว` / `ในอีก 20 วัน` เป็นภาษาไทยแม้เปิดโหมด EN

### 2. การแก้ไขที่ดำเนินการ
- **Backend (`routers/exports.py`, `main.py`):**
  - เพิ่ม `_parse_timestamptz()` (Asia/Bangkok `+07:00`) และ `_parse_date()` ส่ง `datetime`/`date` จริงให้ `asyncpg` ใน `/api/readings/trends`, `/api/air-quality/daily`, และ `_fetch_export_records()`
  - Downsample `/api/dashboard/history` เป็น Bucket 5 นาทีสำหรับ `24h` และ 1 นาทีสำหรับ `1h`/`15m` (ลดจาก ~43,000 แถวเหลือ ≤ 288 จุด)
  - เพิ่ม `POST /api/email/test` (`Depends(require_roles("admin", "engineer"))`) ส่งอีเมลผ่าน `smtplib` ด้วย `asyncio.to_thread()` (ใช้ `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`) พร้อมส่งสถานะ `smtp_configured` ใน `/api/settings/config`
  - ส่ง `lastCalDaysAgo` และ `nextCalDays` เป็นตัวเลขจาก `/api/maintenance/status`
- **Frontend (`Alerts.jsx`, `IncidentDrawer.jsx`, `offlineAlertFormat.js`, `Kiosk.jsx`, `DataCollection.jsx`, `Maintenance.jsx`, `Settings.jsx`, `NotificationsTab.jsx`):**
  - เปลี่ยน Pagination หน้า `/alerts` เป็นแบบย่อ (`1 … prev curr next … last` สูงสุด 7 ปุ่ม), แมพหน่วยตามเซนเซอร์จริง (`µg/m³`, `ppb`, `ppm`, `mV`, `ADC`), และสลับลำดับ replace `วินาที` ก่อน `นาที`
  - ซ่อนแถบ `Demo Mode:` บน Production (แสดงเฉพาะ `DEV` หรือ `?demo=1`) และคำนวณสถานะ `pm25Status` (`Warning` / `Critical`) บน `/kiosk`
  - แก้ `MiCS-6814 (CO)`, ลบลูกศรซ้อนบน `<select>`, แปล `lastCal`/`nextCal` ตามภาษา TH/EN, และเพิ่มปุ่ม `Send Test` สำหรับ Email Digest

### 3. การตรวจสอบ (Verification & QA Gate)
- **Frontend:** `28/28` tests pass, `oxlint 0 errors`, `vite build ✓ built`
- **Backend:** เพิ่ม Regression Test `test_16_email_test_rbac_and_smtp_validation` และ `test_17_trends_date_parsing_returns_datetime_objects` (`66/66` tests)

---

## อัปเดตเวลา 17:00 ICT (16 ธ.ค. 2026) — เพิ่มรองรับ Resend HTTPS Email API (ฟรี 100% สำหรับ Render Free) + Custom Dropdown

- **สาเหตุที่พบ:** Render แพ็กเกจ Free บล็อกพอร์ต SMTP ขาออก (`25`, `465`, `587`) ทำให้การเชื่อมต่อ `smtp.gmail.com:587` เกิด Timeout
- **การแก้ไข:**
  - **`main.py`:** เพิ่ม `_send_resend_email_sync()` ส่งผ่าน HTTPS พอร์ต `443` (`https://api.resend.com/emails`) เมื่อตั้งค่า `RESEND_API_KEY` (ฟรี 3,000 เมล/เดือน ไม่ติดบล็อกพอร์ตบน Render Free) โดยยังคง Gmail SMTP fallback ไว้พร้อมข้อความแนะนำหากติดพอร์ต Timeout
  - **`NotificationsTab.jsx`:** เปลี่ยน `<select>` ของ `Digest Interval` เป็น Custom Dropdown Button เพื่อให้ข้อความอยู่กึ่งกลางแนวตั้งและมีลูกศรเดียวทุกเบราว์เซอร์ + ขยาย timeout ของ `/api/email/test` เป็น 20 วินาที
  - **Regression Test:** เพิ่มเคสทดสอบ `RESEND_API_KEY` ใน `test_16_email_test_rbac_and_smtp_validation` (`66/66` backend tests, `28/28` frontend tests, `oxlint 0 errors`, `vite build ✓`)
- **ยืนยันบนเว็บจริง (17:06 ICT):** ทดสอบส่งอีเมลผ่าน Resend เข้ากล่องจดหมายหลัก (`phodsathorn2004@gmail.com`) สำเร็จจริง (`0` console/HTTP errors) และ Dropdown `Digest Interval` แสดงลูกศรเดียวตรงกลาง

---

## อัปเดตเวลา 17:15 ICT (16 ธ.ค. 2026) — ปรับช่องเลือกสารเคมีหน้า `/data-collection` เป็น ComboBox พิมพ์ชื่อสารเองได้อิสระ

- **`DataCollection.jsx`:**
  - เปลี่ยนช่อง `Chemical Compound` จาก `<select>` ล็อกตายตัว เป็น **Searchable ComboBox** ที่พิมพ์ชื่อสารเองได้อิสระ (เช่น `ETHANOL`, `ACETONE`, `THINNER_AAA` ฯลฯ) พร้อมรายการสารแนะนำ + ดึงชื่อสารที่เคยบันทึกจาก `pastSessions` มาแนะนำให้อัตโนมัติ และตรวจสอบไม่ให้ส่งค่าว่าง
  - ปลดล็อกช่อง `Sample ID` ให้แก้ไขรหัสตัวอย่างเองได้ (หากตั้งรหัสเองจะบันทึกแท็ก `[ID]` แนบลงในฟิลด์ `note` ของฐานข้อมูลอัตโนมัติ)
- **QA Gate:** `28/28` frontend tests pass, `oxlint 0 errors`, `vite build ✓`
- **อัปเดตโฟลว์ Push–Pull + Static Hold & ชื่อพัดลมภาษาคน (19:33 ICT):**
  - ปรับขั้นที่ 2 เป็น **Push–Pull** (เปิด `พัดลมห้องวางสาร` + `พัดลมดูดเข้าห้องเซนเซอร์` พร้อมกัน) และขั้นที่ 3 เป็น **Static Equilibrium Hold** (ปิดพัดลมทั้งหมดให้ไอก๊าซนิ่งบนผิวเซนเซอร์ MOS โดยไม่กวน Heater)
  - ลบชื่อ `IN1`/`IN2`/`IN3` ออกจาก UI หน้า `/data-collection` เปลี่ยนเป็น `ห้องวางสาร` / `ดูดเข้าห้องเซนเซอร์` / `ระบายออก` ทั้งแถบสถานะ ปุ่ม Preset การ์ดพัดลม และ Toast
  - **ตรวจสอบ RBAC บน Render จริง:** ยิง `POST /api/devices/BOX-001/fans`, `POST /api/training/sessions`, `PATCH /api/training/sessions/1/end` โดยไม่ล็อกอิน → โดนบล็อก **`401 Unauthorized`** ทั้งหมด และหน้า `/data-collection` หุ้มด้วย `RoleProtectedRoute allowedRoles={['admin', 'engineer']}` เรียบร้อย

## อัปเดตเวลา 17:22 ICT (16 ธ.ค. 2026) — ขยาย ComboBox พิมพ์เองได้ไปยังหน้า `/maintenance` และ `/alerts`

- **`components/ui/ComboBox.jsx`:** สร้างคอมโพเนนต์ `ComboBox` กลางแบบพิมพ์เองได้ + กรองและเลือกรายการแนะนำได้
- **`pages/maintenance/LogDrawer.jsx`:** เปลี่ยนช่อง `Log type` และ `Target sensor / filter` เป็น `ComboBox` (เพิ่มรายการแนะนำ `ESP32 Controller`, `Relay Module & Fans (IN1–IN3)`, `Power Supply`, `Fan / Relay Maintenance`, `Wiring / I2C Check` และพิมพ์เองได้อิสระ)
- **`pages/alerts/IncidentDrawer.jsx`:** เปลี่ยนช่อง `Action taken` เป็น `ComboBox` ให้พิมพ์วิธีแก้ไขหน้างานเองได้หรือเลือกจากรายการมาตรฐาน
- **QA Gate:** `28/28` frontend tests pass, `oxlint 0 errors`, `vite build ✓ built`
- **Visual Polish (17:28 ICT):**
  - แยกสถานะ `isFiltering` ใน `ComboBox.jsx` และ `DataCollection.jsx` ให้กดลูกศร/โฟกัสแล้วแสดงตัวเลือกมาตรฐานครบทุกอันเสมอ (กรองเฉพาะเวลาผู้ใช้พิมพ์จริง) และให้ข้อความในป๊อปอัปตัดขึ้นบรรทัดใหม่ได้ (`whitespace-normal break-words`) ไม่ถูกตัด `...`
  - เปลี่ยนค่าเริ่มต้น `actionSelection` ใน `Alerts.jsx` จากโค้ดเก่า `'fan-boost'` เป็น `''` เพื่อให้แสดง Placeholder อ่านง่ายและเปิดดูตัวเลือกมาตรฐานครบ 4 รายการทันที

---

## อัปเดตเวลา 17:58 ICT (16 ธ.ค. 2026) — ทดสอบ OTA & Rollback จริงบนฮาร์ดแวร์ `BOX-001` ผ่าน Wi-Fi + อุดช่องโหว่ความปลอดภัยสำคัญ

### 1. ช่องโหว่ความปลอดภัยที่พบจากการจำลองยิงโจมตีจากภายนอก (External Penetration Test)
- **Bug / Root Cause (`main.py` — `verify_admin_key`):** โค้ดเดิมมี fallback `return True` เมื่อ `ADMIN_API_KEY` ไม่ถูกตั้งและ `ENVIRONMENT != "production"` ทำให้ Request จากภายนอกที่ไม่ได้ล็อกอินสามารถยิง `POST /api/ota/upload` และ `POST /api/ota/rollback` ผ่านเข้าเซิร์ฟเวอร์ Render ได้โดยไม่ติด `401` และ `routers/ota.py` เดิมยังไม่ได้ตรวจ ESP32 image magic byte `0xE9`
- **การแก้ไข (`d8592e0`):**
  - ลบ fallback `return True` ใน `verify_admin_key` ถาวร — บังคับคืน HTTP `401 Unauthorized` เสมอหากไม่มี Admin JWT หรือ `ADMIN_API_KEY` ที่ถูกต้อง
  - เพิ่มการตรวจ ESP32 Magic Byte (`content[0] == 0xE9`) และจำกัดขนาดไฟล์ไม่เกิน `4 MB` ใน `POST /api/ota/upload` (`routers/ota.py`)
  - เพิ่ม Regression Test `test_18_ota_blocks_unauthenticated_and_corrupt_binary` (`67/67` backend tests pass)

### 2. ผลทดสอบความปลอดภัยจากภายนอกบน Render จริง (หลัง Deploy `d8592e0`) — ผ่าน `6/6`
- Unauthenticated `POST /api/ota/upload` (multipart) → **`401 Unauthorized`**
- Fake Bearer JWT `POST /api/ota/upload` → **`401 Unauthorized`**
- Fake `X-Admin-Key` `POST /api/ota/upload` → **`401 Unauthorized`**
- Unauthenticated `POST /api/ota/rollback` → **`401 Unauthorized`**
- Unauthenticated `GET /api/ota/download` → **`401 Unauthorized`**
- Fake `X-Device-Token` `GET /api/ota/download` → **`401 Unauthorized`**
- อัปโหลดไฟล์เสียหาย/ปลอม `corrupt_fake.bin` ผ่านหน้าเว็บ (Admin) → **ถูกปฏิเสธ `400`: `Invalid ESP32 firmware binary: missing 0xE9 image magic byte`**

### 3. ผลทดสอบอัปเดต OTA จริงและ Rollback จริงบนบอร์ด `BOX-001` ผ่าน Wi-Fi (นอกสถานที่)
- **กลไกป้องกันการแฟลชเสียหาย (`voc_esp32.ino` + Partition `min_spiffs`):**
  - ใช้ Dual OTA Partition (`app0` / `app1` ขนาดฝั่งละ 1.9 MB): `httpUpdate` เขียนลงพาร์ทิชันสำรองและตรวจ Header/Integrity ก่อนสลับพาร์ทิชันบูต หากไฟล์ขาด/เสียหายระหว่างโหลด บอร์ดจะไม่สลับพาร์ทิชันและรันตัวเดิมต่อทันที
  - หลังรีบูตเข้าเฟิร์มแวร์ใหม่ สถานะจะเป็น `ESP_OTA_IMG_PENDING_VERIFY` และจะเรียก `esp_ota_mark_app_valid_cancel_rollback()` **หลังต่อ Wi-Fi และซิงก์ NTP สำเร็จเท่านั้น** หากเฟิร์มแวร์ใหม่แครชก่อนต่อ Wi-Fi บูตโหลดเดอร์ฮาร์ดแวร์จะย้อนกลับพาร์ทิชันเดิมให้อัตโนมัติ
  - ฝั่งอุปกรณ์ตรวจ HTTPS + Domain Whitelist (`isTrustedOtaUrl`) ป้องกันการยิง URL จากเซิร์ฟเวอร์ภายนอก
- **ลำดับการทดสอบจริงบน `BOX-001`:**
  1. อัปโหลด `voc_esp32_v1.3.0.bin` (`1,273,904 bytes`, `magic: 0xE9`, SHA-256 `923a5d1e...`) เก็บลง PostgreSQL `BYTEA`
  2. อัปโหลด `voc_esp32_v1.3.1.bin` (`1,273,904 bytes`, `magic: 0xE9`, SHA-256 `bd7a1eb1...`) → ภายใน ~35 วินาที บอร์ด `BOX-001` โหลดผ่าน Wi-Fi แฟลชตัวเอง รีบูต และรายงานกลับมาเป็น **`firmware: "1.3.1"`**, **`last_ota_status: "SUCCESS"`**, **`ONLINE` (`-41 dBm`)**
  3. กด **`Rollback`** ไปที่ **`v1.3.0`** บนหน้าเว็บ `/devices` (`rollback: true`) → ภายใน ~35 วินาที บอร์ด `BOX-001` โหลด `1.3.0` แฟลชย้อนกลับ รีบูต และรายงานกลับมาเป็น **`firmware: "1.3.0"`**, **`last_ota_status: "SUCCESS"`**, **`ONLINE` (`-43 dBm`, Free Heap `186 KB`)** สมบูรณ์ครบวงจร!

### 4. การพิสูจน์เชิงพฤติกรรมจริง (Behavioral OTA Proof: `v1.3.0` 3s ↔ `v1.3.2` 10s + LED `GPIO 2`) — 19:00 ICT
เพื่อยืนยันว่าบอร์ดรันโค้ดเครื่อง (Machine Code) ตัวใหม่จริงไม่ใช่แค่เปลี่ยนสตริงเวอร์ชัน จึงคอมไพล์ `voc_esp32_v1.3.2.bin` (`1,273,984 bytes`, ใหญ่กว่า `v1.3.0` `+80 bytes`, SHA-256 `b068c503...`) โดยเปลี่ยน `SEND_INTERVAL_MS` จาก `3000 ms` เป็น `10000 ms` และสั่งกระพริบ LED `GPIO 2` ทุก `250 ms` แล้ววัดช่วงห่าง Timestamp จริงจากฐานข้อมูล:

| ช่วงการทดสอบ | เวอร์ชันที่บอร์ดรายงาน | ขนาดไฟล์ `.bin` | Timestamp จริงจาก `BOX-001` (UTC) | ระยะห่างระหว่างเฟรมจริง |
|---|---|---|---|---|
| **1. ก่อน OTA (Baseline)** | `1.3.0` (`ONLINE`) | `1,273,904 bytes` | `11:55:15.85` → `11:55:18.86` → `11:55:21.87` | **`3.01s`, `3.00s`** |
| **2. หลัง OTA เป็น `v1.3.2`** | `1.3.2` (`ONLINE`, `SUCCESS`) | `1,273,984 bytes` (`+80 B`) | (แฟลช+รีบูต `69.88s`) → `11:57:44.99` → `11:57:55.04` → `11:58:05.06` | **`10.05s`, `10.01s`** |
| **3. หลัง Rollback กลับ `v1.3.0`** | `1.3.0` (`ONLINE`, `SUCCESS`) | `1,273,904 bytes` | `12:00:18.08` → `12:00:21.07` → `12:00:24.08` | **`2.99s`, `3.01s`** |

- **สรุปผล:** ยืนยัน 100% ว่าบอร์ด `BOX-001` แฟลชและรันไบนารีใหม่จริงทั้งขาอัปเดต (`3.0s → 10.0s`) และขากด Rollback ย้อนกลับ (`10.0s → 3.0s`) ผ่าน Wi-Fi นอกสถานที่โดยไม่ต้องเสียบสาย USB!

### 5. พักแจ้งเตือน Offline ระหว่าง OTA + เพิ่มการแจ้งเตือนสถานะ OTA ครบวงจร (Alerts + LINE OA + Email)
- **สาเหตุที่พบ:** ระหว่างแฟลช OTA + รีบูต (~70 วินาที) ตัว Watchdog (`DEVICE_OFFLINE_THRESHOLD_SEC = 45s`) เข้าใจผิดว่าบอร์ดดับ จึงเด้งแจ้งเตือน Offline หลอกขึ้นมา
- **การแก้ไข (`main.py`, `routers/ota.py`):**
  - เพิ่ม **OTA Maintenance Grace Window (`180 วินาที`)** (`mark_ota_in_progress` / `is_ota_in_progress` / `clear_ota_in_progress`): พักการแจ้งเตือน Offline อัตโนมัติทันทีที่มีการอัปโหลด, Rollback หรือ ESP32 ดาวน์โหลด OTA และปลดออกทันทีเมื่อบอร์ดรายงาน `SUCCESS` หรือ `FAILED`
  - เพิ่ม `notify_ota_event()` ส่งแจ้งเตือนสถานะ OTA ครบทั้ง 4 เหตุการณ์ (`OTA_PUBLISHED`, `OTA_ROLLBACK`, `OTA_SUCCESS`, `OTA_FAILED`) ไปยังหน้า `/alerts`, **LINE OA**, และ **Email (Resend/SMTP)**
  - เพิ่ม Regression Test `test_19_ota_grace_suppresses_false_offline_alarm` (`68/68` backend tests pass)

---

## อัปเดตเวลา 19:18 ICT (16 ธ.ค. 2026) — เพิ่มปุ่มทดสอบสารอัตโนมัติ 4 ขั้นตอน (`Auto-Test Protocol`) หน้า `/data-collection`

- **`DataCollection.jsx`:**
  - เพิ่มปุ่ม **`ทดสอบสารอัตโนมัติ`** (Auto 4-Stage VOC Test Protocol) ที่รันครบวงจรตาม SOP งานวิจัยโดยอัตโนมัติ:
    1. **ขั้นที่ 1 Baseline (`STAGE1_BASELINE_OFF`):** ปิดพัดลมทั้ง 3 ตัว → รีเซ็ตค่าพีค → จับเวลา → บันทึกค่าอ้างอิงอากาศสะอาด `R0` อัตโนมัติ
    2. **ขั้นที่ 2 ดูดสารเข้า (`STAGE2_EXPOSURE_IN1`):** เปิดพัดลมดูดเข้า `IN1` → เปิด Session บันทึกข้อมูลลง PostgreSQL (`POST /api/training/sessions`) อัตโนมัติ
    3. **ขั้นที่ 3 กวนอากาศ (`STAGE3_CIRCULATE_IN1_G4`):** เปิด `IN1 + IN3` กวนไอก๊าซให้กระจายทั่วเซนเซอร์ทั้ง 8 ตัวพร้อมบันทึกข้อมูลต่อเนื่อง
    4. **ขั้นที่ 4 ระบายอากาศทิ้ง (`STAGE4_PURGE_ALL`):** ปิด Session บันทึกข้อมูลก่อน (เพื่อไม่ให้อากาศช่วงไล่ก๊าซปนเปื้อนชุดข้อมูลเทรน AI) → เปิดพัดลมทั้ง 3 ตัวไล่ก๊าซออก 100% → ปิดพัดลมทั้งหมดอัตโนมัติเมื่อจบ
  - รองรับ Preset **เร็ว 3 นาที** (`20s/60s/60s/40s`), **มาตรฐาน 10 นาที** (`60s/180s/180s/180s`), ตั้งเวลาเองได้, มีแถบความคืบหน้าสด + นับถอยหลัง + ปุ่ม **หยุดฉุกเฉิน (Abort)** ที่ปิดบันทึกและปิดพัดลมทั้งหมดทันที
- **QA Gate:** `28/28` frontend tests pass, `oxlint 0 errors`, `vite build ✓`
- **อัปเดตโฟลว์ Push–Pull + Static Hold & ชื่อพัดลมภาษาคน (19:33 ICT):**
  - ปรับขั้นที่ 2 เป็น **Push–Pull** (เปิด `พัดลมห้องวางสาร` + `พัดลมดูดเข้าห้องเซนเซอร์` พร้อมกัน) และขั้นที่ 3 เป็น **Static Equilibrium Hold** (ปิดพัดลมทั้งหมดให้ไอก๊าซนิ่งบนผิวเซนเซอร์ MOS โดยไม่กวน Heater)
  - ลบชื่อ `IN1`/`IN2`/`IN3` ออกจาก UI หน้า `/data-collection` เปลี่ยนเป็น `ห้องวางสาร` / `ดูดเข้าห้องเซนเซอร์` / `ระบายออก` ทั้งแถบสถานะ ปุ่ม Preset การ์ดพัดลม และ Toast
  - **ตรวจสอบ RBAC บน Render จริง:** ยิง `POST /api/devices/BOX-001/fans`, `POST /api/training/sessions`, `PATCH /api/training/sessions/1/end` โดยไม่ล็อกอิน → โดนบล็อก **`401 Unauthorized`** ทั้งหมด และหน้า `/data-collection` หุ้มด้วย `RoleProtectedRoute allowedRoles={['admin', 'engineer']}` เรียบร้อย
