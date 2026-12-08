# 2026-12-08 — Backend API Consolidations, Calculations & Fixes

## สรุป
รวมศูนย์ข้อมูล live snapshot บน `GET /api/dashboard/latest`, ปรับปรุงการกรอง/คำนวณ SLA/rule/actor ของ Alerts, เพิ่ม SQL `percentile_cont(0.95)` และ `is_warning` ใน Trends, แก้ไข `date_to` แบบเต็มวันใน `_fetch_export_records`, เพิ่มรายละเอียดสุขภาพไส้กรองรายชิ้นส่วนและ work order fields ใน Maintenance, รองรับปีและ flow rate ใน Emissions, รองรับ `operator` และ quality flag ใน Training, และเพิ่ม `POST /api/line/test` พร้อมชุดทดสอบครบทั้ง 4 roles

## สิ่งที่เปลี่ยน
- `vocs-website/backend/main.py`:
  - ปรับ `THRESHOLDS` และ `_sync_thresholds_from_config` ให้ sync `mics`, `duration`, และ `hyst` จาก `system_config` และรองรับเกณฑ์แบบ inverse mV ใน `check_and_create_alerts`
  - ปรับ `GET /api/dashboard/latest` ให้รองรับ `include_alerts`, `include_devices`, `include_maintenance` และส่ง `aqi`, `radar_points`, `compound_distribution`, `probe_statuses`, `fan`, `alerts_summary`, `is_stale`
  - แก้ `_fetch_export_records` ให้ `date_to` รูปแบบ `YYYY-MM-DD` ครอบคลุมถึง `23:59:59.999999`
  - อัปเดต `_calculate_maintenance_view` ให้คืนสุขภาพไส้กรอง `hepa`, `carbon`, `uv` และขยาย `WorkOrderCreateRequest`
- `vocs-website/backend/routers/alerts.py`:
  - ขยาย `GET /api/alerts` ให้รองรับ `include_summary`, `search`, `level`, `status`, `date`, `page`, `limit`, คืน `rule`, SLA remaining/breach จาก DB config, และ actor ทั้ง 5 ขั้นตอน (`acknowledged_by`, `in_progress_by`, `resolved_by`, `verified_by`)
  - ละเว้น `owner` จาก client และบันทึก `current_user.username` เสมอ
- `vocs-website/backend/routers/exports.py`:
  - ปรับ `GET /api/readings/trends` ให้รองรับ `date_from`, `date_to`, คำนวณ SQL `percentile_cont(0.95)`, และคำนวณ `is_warning` เทียบกับ DB thresholds
- `vocs-website/backend/routers/maintenance.py`:
  - sync DB `maintenance_state` ใน `GET /api/maintenance/status`, รับและบันทึก `standard` ใน `POST /api/maintenance/calibrate/{sensor_id}`, และบันทึก/คืน `checklist.assignee`, `checklist.due_date`, `checklist.priority`, `notes`, `performed_by`
- `vocs-website/backend/routers/emissions.py`:
  - รองรับ `year` (ค่าเริ่มต้นปีปัจจุบัน) ใน `POST /api/emissions/stack-measurement` และคงค่า `flow_rate_m3_h` ของ stack เมื่อไม่มี measurement ใน yearly report
- `vocs-website/backend/routers/training.py`, `vocs-website/backend/init.sql`, `vocs-website/backend/migrations/005_training_operator_and_flag.sql`:
  - รองรับ `operator` ใน `POST /api/training/sessions` และเพิ่ม `PATCH`/`POST /api/training/sessions/{session_id}/flag`
- `vocs-website/backend/routers/line.py`:
  - เพิ่ม `POST /api/line/test` ส่งข้อความทดสอบผ่าน LINE Push API (400 เมื่อยังไม่ตั้งค่า, 502 เมื่อส่งไม่สำเร็จ)
- `vocs-website/backend/tests/test_consolidated_features_and_roles.py`:
  - เพิ่ม unit/integration tests ครอบคลุมทุก endpoint และสิทธิ์ 4 roles (`admin`, `engineer`, `operator`, `viewer`) + anonymous

## การตรวจสอบ
- รัน `/Users/urworld/paper_sensor_VOC/vocs-website/backend/venv/bin/python -m unittest discover -s tests` ผ่านทั้งหมด 54/54 tests
