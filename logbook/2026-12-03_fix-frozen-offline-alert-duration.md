# 2026-12-03 — แก้บัคตัวเลขระยะเวลา Offline ของกล่องตรวจจับค้างไม่เปลี่ยน (เช่น Offline นาน 52s)

## สรุป
แก้ไขปัญหาข้อความแจ้งเตือน `กล่องตรวจจับ BOX-001 ขาดการเชื่อมต่อ (Offline นาน 52s)` แสดงตัวเลขค้างที่ค่าเดิมตลอดเวลาแม้ผ่านไปนานกว่า 52 วินาที โดยปรับทั้งฝั่ง Backend (Watchdog + API `/api/alerts` และ `/api/dashboard/latest`) และฝั่ง Frontend (`AlertBanner`, `Layout`, `Dashboard`, `Alerts`, `IncidentDrawer`) ให้คำนวณและอัปเดตระยะเวลาออฟไลน์แบบเรียลไทม์ทุกวินาที พร้อมคงค่าเวลาสุดท้ายไว้เมื่อ Alert ถูกปิด (`Resolved`/`Verified`)

## สิ่งที่เปลี่ยน
- `vocs-website/backend/routers/alerts.py`:
  - เพิ่ม helper `format_offline_duration`, `build_offline_alert_message`, `is_offline_alert_message` และ `apply_live_offline_duration`
  - ปรับ `GET /api/alerts` ให้ `LEFT JOIN devices` เพื่อดึง `devices.last_seen` และคำนวณระยะเวลาออฟไลน์ปัจจุบัน (`offline_since`, `offline_seconds`, และอัปเดต `message`) สำหรับ Alert ออฟไลน์ที่ยังเปิดอยู่ (`Active`, `Acknowledged`, `In progress`)
- `vocs-website/backend/main.py`:
  - แยก `check_offline_devices_once(pool)` จาก `device_offline_watchdog_task()` เพื่ออัปเดต `alerts.message` ของ Alert ออฟไลน์ที่ยังเปิดอยู่ทุก 20 วินาที แทนการข้ามไปเมื่อเจอ Alert เดิม และตรวจสอบสถานะครอบคลุม `Active`/`Acknowledged`/`In progress` เพื่อป้องกันการสร้าง Alert ซ้ำ
  - ปรับ `GET /api/dashboard/latest` ให้ดึง `created_at` ของ Alert และเรียก `apply_live_offline_duration(..., device_last_seen=device_row.get("last_seen"))`
- `vocs-website/frontend/src/utils/offlineAlertFormat.js`:
  - สร้าง utility กลางสำหรับคำนวณระยะเวลาออฟไลน์แบบสดจาก `offline_since` (พร้อม fallback จาก `created_at` + วินาทีตั้งต้น) และแปลงหน่วยเป็น `s` / `นาที วินาที` / `ชม. นาที` / `วัน ชม.` ทั้งภาษาไทยและภาษาอังกฤษ
- `vocs-website/frontend/src/components/layout/AlertBanner.jsx`, `Layout.jsx`, `pages/Dashboard.jsx`, `pages/Alerts.jsx`, `pages/alerts/IncidentDrawer.jsx`:
  - เพิ่มตัวนับเวลา 1 วินาทีเมื่อมี Alert ออฟไลน์ที่ยังเปิดอยู่ และแสดงผลข้อความผ่าน `formatOfflineAlertMessage`
  - แก้บัคเดิมใน `Alerts.jsx` ที่แปลงค่า `< 60s` ด้วย `Math.floor(sec / 60)` จนแสดงเป็น `0 นาที` และปรับข้อความกฎเป็น `Heartbeat Timeout > 45s` ให้ตรงกับค่า `DEVICE_OFFLINE_THRESHOLD_SEC`
- Regression tests:
  - เพิ่ม `test_13_offline_watchdog_updates_duration_and_alerts_api_live_age` ใน `vocs-website/backend/tests/test_security_and_regressions.py`
  - เพิ่ม `vocs-website/frontend/tests/offlineAlertFormat.test.js`

## เหตุผลและผลกระทบ
- **สาเหตุ**: เดิม `device_offline_watchdog_task()` บันทึกข้อความ `Offline นาน {sec_off}s` ครั้งเดียวตอนสร้าง Alert และเมื่อรอบถัดไปพบว่ามี Alert เดิมอยู่แล้วก็ไม่อัปเดต `message` รวมถึงฝั่ง API/Frontend ไม่ได้คำนวณเวลาจาก `last_seen` ใหม่ ทำให้เลขค้างที่ `52s` ตลอดไป
- **ผลกระทบ**: ผู้ใช้เห็นระยะเวลาออฟไลน์ที่แท้จริงเดินต่อเนื่องทุกวินาทีทั้งบนแถบเตือนด้านบน หน้า Dashboard ตาราง Alerts และ Incident Drawer โดยไม่ยิง LINE แจ้งเตือนซ้ำ และเมื่อ Alert ถูก Resolve แล้วเวลาจะหยุดค้างไว้ที่ค่าสุดท้ายตามประวัติจริง

## การตรวจสอบ
- Backend unit tests (`venv/bin/python -m unittest discover -s tests -v`): ผ่านทั้งหมด **48/48 tests**
- Frontend unit tests (`npm test`): ผ่านทั้งหมด **20/20 tests**
- Frontend linter (`npm run lint`): **0 errors** (และไม่มี warning ใหม่ในไฟล์ที่แก้ไข)
- Frontend production build (`npm run build`): ผ่านสำเร็จ
- Live Browser E2E บน `http://127.0.0.1:5173`: ยืนยันตัวเลขนับเพิ่มต่อเนื่องทุกวินาทีทั้งบน `AlertBanner`, ตาราง `/alerts` และ `IncidentDrawer` (TH: `1 นาที 18 วินาที -> 1 นาที 21 วินาที`, `1 นาที 50 วินาที -> 1 นาที 54 วินาที`; EN: `2m 5s -> 2m 8s`, ไม่มีภาษาไทยปน), `0` console errors, `0` unexpected HTTP 4xx/5xx

## การตัดสินใจ/ข้อสมมติ
- คงรูปแบบข้อความฐาน `⚠️ กล่องตรวจจับ {box_id} ขาดการเชื่อมต่อ (Offline นาน ...)` เพื่อคงความเข้ากันได้กับเงื่อนไข Auto-Recovery เมื่อกล่องกลับมาออนไลน์ใน `/api/ingest`

## งานค้างและขั้นตอนถัดไป
- Deploy โค้ดชุดนี้ขึ้น Render (Backend) และ Vercel (Frontend) เพื่อให้ระบบจริงแสดงระยะเวลาออฟไลน์แบบเรียลไทม์
