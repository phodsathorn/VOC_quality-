# 2026-11-30 — Full Web System QA Audit, Remediation & Iterative Verification

## สรุป
ดำเนินการ QA Audit ระบบเว็บทั้งหมด (Backend FastAPI + Frontend React/Vite) และแก้ไขบัคด้านความปลอดภัย (Auth/RBAC/Path Traversal), Database Schema/Migrations, API Contract, สูตรคำนวณ, ระบบ Export, และฟังก์ชันที่ยังเป็น Mock/Stub ครบทั้ง 14 หน้า ผ่านวงจร Swarm Fix-Verify 2 รอบจนผลการทดสอบ Automated และ Live Browser E2E ผ่านครบ 100%

## สิ่งที่เปลี่ยน
### Backend (`vocs-website/backend/`)
- **`main.py`**:
  - ปิด Auth/RBAC bypass บน `GET/PUT /api/settings/config` (บังคับ `admin`/`engineer` + mask secret fields), `POST /api/devices/{box_id}/fans` (`admin`/`engineer`/`operator` + box access), `PUT /api/experiment/persisted-state`, และเพิ่มการตรวจ device token/auth บน `/api/device-command*` กับ `/api/calibration/*`
  - ปิดการใช้ dev device tokens ในโหมด production, ปฏิเสธ non-admin Bearer JWT ใน `verify_admin_key`, และแก้ startup check สำหรับ default secret / emergency PIN ใน production
  - แก้ `KeyError: 'level'` ใน `_auto_alert`, จำกัด AI auto-resolve เฉพาะ `message LIKE 'AI%'` เพื่อไม่ให้ปิด Manual/Offline `High` alert เอง
  - แก้สูตร RUL ใน predictive maintenance (`(100.0 - hi) / max(age, 1)`), กรอง `is_active = TRUE` ใน `GET /api/devices` และ offline watchdog, อัปเดต `LEAST`/`GREATEST` และจำกัดช่วงเวลาใน `downsampling_retention_task`, เพิ่ม `if not pool:` guard, persist `PATCH /api/thresholds`, และหยุดสร้าง mock export rows เมื่อ DB คืน 0 แถว
- **`line_adapter.py`**: บังคับตรวจ `X-Line-Signature` เมื่อมี secret, รองรับ fallback จาก `_SYSTEM_CONFIG_STATE`, และเพิ่ม async helpers (`asyncio.to_thread`)
- **`init.sql` & `migrations/004_training_sessions.sql`**: แก้ลำดับ `CREATE TABLE IF NOT EXISTS ota_firmwares` ก่อน `ALTER TABLE` และเพิ่ม migration ตาราง `training_sessions` ครบทุกคอลัมน์
- **`routers/` (`alerts.py`, `auth.py`, `training.py`, `ota.py`, `exports.py`, `emissions.py`, `operational.py`, `maintenance.py`, `line.py`)**:
  - บังคับ RBAC + state transitions + dynamic SLA บน alerts; ปิด in-memory user fallback เมื่อต่อ DB/production และคืน 404 เมื่อลบ user ที่ไม่มี
  - เพิ่ม RBAC + null-pool guards และอัปเดตครบ 6 ฟิลด์ใน `training.py`; ป้องกัน path traversal + บังคับ token/dynamic `box_id` ใน `ota.py`
  - เปลี่ยน `/api/export/xlsx` เป็น OOXML `.xlsx` จริง และแก้ `/api/export/pdf` ให้ escape HTML + คำนวณ `X-Export-SHA256` จากไฟล์สุดท้ายตรงกัน
  - แก้ `emissions.py` กรองตาม `year` + ป้องกันหารศูนย์, แก้ `operational.py` นับ `active_alerts` จาก `status`, และแก้ timezone/UPSERT ใน `maintenance.py`
- **`tests/` (`asgi_client.py`, `test_security_and_regressions.py`)**: เพิ่ม regression tests 12 เคสครอบคลุม Security/RBAC, OTA path traversal, export SHA-256, training null-pool, และ RUL

### Frontend (`vocs-website/frontend/src/`)
- **Core (`App.jsx`, `services/apiClient.js`, `context/*`, `components/*`, `locales/*`)**:
  - แก้ `apiClient.js` ไม่ให้ `...options` ทับ `Content-Type`, จัดการ HTTP 401 token expired, และ format FastAPI 422 array `detail` ให้อ่านรู้เรื่อง
  - หุ้ม `/roles` และ `/system-states` ด้วย `RoleProtectedRoute`, ซ่อนลิงก์ `/alerts` จาก `viewer`, แก้เวลาสดบน `HeaderBar` และแสดง user/role จริงบน `SidebarNav`
  - เพิ่ม i18n keys ที่ขาดทั้ง 13 คีย์ใน `en.js`/`th.js` และแก้ fallback ใน `LanguageContext.jsx`
- **Core Pages (`Dashboard.jsx`, `Kiosk.jsx`, `Alerts.jsx` และ subcomponents)**:
  - แก้ token key `'token'` → `'voc_auth_token'`, เชื่อมกราฟ 24h Trend + สลับ Metric (`TVOC`/`PM2.5`) กับข้อมูลจริง, เชื่อม `SolventRadarModal`, แก้ `hasWarning` โหมดไทย และลบ alert/probe ปลอม
  - แก้ปุ่ม Try Again บน `Kiosk` ไม่ให้ crash circular JSON, เชื่อม `Daily Maintenance Log` กับ `POST /api/maintenance/work-orders` (ตรงตาม `WorkOrderCreateRequest`), แก้ checkbox double-toggle และ badge thresholds
  - เชื่อมการ์ด `View →`, pagination จริง, `Resolved: 0`, และ `IncidentDrawer` บน `Alerts`
- **Feature Pages (`Devices`, `AirflowDiagram`, `History`, `EmissionsReport`, `Maintenance`, `DataCollection`, `ExperimentPaperTables`, `Settings`, `AirQualityGuide`, `Guide`, `Roles`)**:
  - แก้ token key OTA Upload/Rollback และเชื่อม Generate Token / Diagnostics / Reboot บน `Devices`
  - แก้ `AirflowDiagram` ให้อ่าน `environment`/`sensors`, เปลี่ยน icon ligature เป็น `lucide-react`, และแก้สี SVG
  - เชื่อม `History`, `EmissionsReport`, `Maintenance`, `DataCollection` (Stop/Relabel/Delete session) กับ Backend API จริง, แก้ `ExperimentPaperTables` hydration race + contrast หัวตารางสีขาวบนน้ำเงิน, แก้สูตร AQI Quick Calculator (`calculatePm25Aqi` + piecewise linear), แก้ `Roles` 4 roles ไม่ล้นจอ, และแก้ error handling/i18n ใน `Settings`

## เหตุผลและผลกระทบ
- ปิดช่องโหว่ความปลอดภัยระดับวิกฤต (anonymous/viewer bypass บน alerts, settings, พัดลม relay, OTA path traversal, LINE signature bypass)
- ทำให้ฟังก์ชันหลักบนหน้าเว็บทำงานกับ Backend จริงแทน Mock/Stub และไม่ crash เมื่อรันโดยไม่มี DB (`pool=None`)
- เพิ่มความถูกต้องของการคำนวณ (RUL, AQI) และความน่าเชื่อถือของไฟล์ส่งออก (OOXML `.xlsx` และ SHA-256)

## การตรวจสอบ
- **Backend Unit Tests**: `./venv/bin/python -m unittest discover -s tests -v` — ผ่าน **47/47** (0 fail, 0 error)
- **Frontend Unit Tests**: `npm test` — ผ่าน **16/16** (AQI Helper, Locales Parity, PPM Converter)
- **Frontend Lint & Build**: `npm run lint` — **0 errors** (13 warnings), `npm run build` — ผ่านสมบูรณ์
- **Live Browser E2E Verification (2 รอบ ครบทั้ง 14 เส้นทาง)**:
  - รอบที่ 1 พบ 2 จุดคงค้าง (`/kiosk` Save Maintenance Log 422 payload และ `/data-collection` contrast หัวตาราง `ExperimentPaperTables` + `/roles` overflow เล็กน้อย) → แก้ไขในรอบที่ 2
  - รอบที่ 2 ผ่านครบ **14/14 เส้นทาง** (`0` console errors, `0` CORS/HTTP 4xx/5xx errors, สลับภาษา TH/EN สมบูรณ์)

## การตัดสินใจ/ข้อสมมติ
- คงปุ่ม Demo Mode บนหน้า `/kiosk` และหน้า `/system-states` ไว้สำหรับการสาธิตระบบ โดยจำกัดการเข้าถึง `/system-states` ไว้เฉพาะ `admin` และ `engineer`
- ฟังก์ชันส่งแจ้งเตือนจริงของ Telegram/Email ยังเป็น configuration storage (ต้องตั้งค่า provider เพิ่มหากใช้งานจริงในอนาคต)

## งานค้างและขั้นตอนถัดไป
- ทดสอบ migration `004_training_sessions.sql` กับฐานข้อมูล PostgreSQL จริงใน environment staging/production ก่อน deploy
- (Optional) เคลียร์ `oxlint` warnings 13 จุด (`set-state-in-effect`) ในรอบ refactor ถัดไป
