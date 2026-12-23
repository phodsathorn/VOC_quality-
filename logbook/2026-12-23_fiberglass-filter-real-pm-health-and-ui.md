# 2026-12-23 — เปลี่ยนระบบติดตามไส้กรองจากค่าจำลอง Carbon Scrubber (`21%`) เป็นแผงกรองใยแก้วจริง (Fiberglass Paint Arrestor) ด้วย `PMS5003` + วันเปลี่ยนจริง

## สรุป
ผู้ใช้ตรวจสอบหน้า **แผนผังการไหลของลม (`/airflow`)** พบหน้าต่าง "โทรมาตรสครับเบอร์ถ่านกัมมันต์" แสดงอายุการใช้งาน `21%` พร้อมป้าย "คำนวณจากข้อมูลซ่อมบำรุงจริง" ทั้งที่ในตู้พ่นสีจริงตาม [CORE_SPEC.md](../CORE_SPEC.md) เป็น **แผงกรองใยแก้ว (Fiberglass Paint Arrestor)** ไม่ใช่ชุดถ่านกัมมันต์ และค่า `21%` มาจากค่า hardcode `filter.age = 95` วัน (สูตร `(1 - 95/120) × 100 = 21%`) จึงดำเนินการแก้ไขให้ใช้ข้อมูลจริงทั้งหมดและตรงกับฮาร์ดแวร์โรงงาน

## สิ่งที่เปลี่ยน
### Backend
- `vocs-website/backend/core/state.py`: เปลี่ยน `_MAINTENANCE_STATE["filter"]` จาก `{"age": 95, "replacedDate": None}` เป็นค่าเริ่มต้นแบบ honest unconfigured (`type: "fiberglass_paint_arrestor"`, `age: None`, `replacedDate: None`, `lifespan_days: 60`, `pm_budget_ug_m3_h: 12000.0`, `dp_warn_pa: 150.0`, `dp_crit_pa: 250.0`)
- `vocs-website/backend/services/maintenance_view.py`:
  - เพิ่ม `fetch_filter_pm_stats(pool, box_id, replaced_date)` ดึงค่าฝุ่นจริง (`PM2.5` / `PM10`, ชั่วโมงทำงาน, ฝุ่นสะสม `µg/m³·h`, ค่าเฉลี่ย 24 ชม.) จากตาราง `sensor_readings` นับตั้งแต่วันเปลี่ยนแผงกรองล่าสุด
  - เพิ่ม `compute_fiberglass_filter_health(...)` คำนวณสุขภาพแผงกรองใยแก้วแบบ conservative จาก 3 แกน: (1) อายุตามปฏิทินจริงจาก `replacedDate`, (2) ภาระฝุ่นสะสมจริงจาก `PMS5003` + ตรวจจับ Breakthrough (`recent_24h_pm25 >= 35 µg/m³` ต่อเนื่อง ≥ 20 เฟรม), และ (3) ช่อง `dp_pa` สำหรับเซนเซอร์ Differential Pressure ($\Delta P$) ในอนาคต; หากยังไม่เคยบันทึกวันเปลี่ยน คืน `hi: None`, `status: "UNCONFIGURED"` (ไม่แสดง `21%` ปลอม)
  - คงคีย์ `components.hepa/carbon/uv` เพื่อความเข้ากันได้ของ API โดย `carbon` และ `uv` ระบุ `hi: None, status: "NOT_INSTALLED"`
- `vocs-website/backend/routers/maintenance.py`:
  - `GET /api/maintenance/status` และ `routers/dashboard.py` (`/api/dashboard/latest?include_maintenance=true`) ซิงค์ `maintenance_state` จาก DB และส่ง `pm_stats` จริงเข้าคำนวณ
  - `POST /api/maintenance/replace-filter` รองรับ `ReplaceFilterBody` (`replaced_date`, `lifespan_days`, `pm_budget_ug_m3_h`, `notes`) พร้อม validation (`422`) และบันทึกลง DB
  - `POST /api/maintenance/diagnostic` ลบข้อความ hardcode `"Airflow delta-P normal (22 Pa)"` ออก เปลี่ยนเป็น `status: "UNAVAILABLE"` เมื่อยังไม่ได้ติดตั้งเซนเซอร์ $\Delta P$
- `vocs-website/backend/tests/test_fiberglass_filter_health.py` (ใหม่): 5 regression test cases ครอบคลุม unconfigured state, PM loading proxy, breakthrough detection, ΔP sensor slot, RBAC + validation และ diagnostic honesty

### Frontend
- `vocs-website/frontend/src/pages/AirflowDiagram.jsx` และ `src/pages/airflow/CarbonScrubberDrawer.jsx`:
  - เปลี่ยนชื่อจาก "ชุดถ่านกัมมันต์ดูดซับ (Carbon Scrubber)" เป็น **"แผงกรองใยแก้ว (Fiberglass Paint Arrestor)"**
  - ใน Drawer เปลี่ยนการ์ด "ประสิทธิภาพการดูดซับ (`— %`)" เป็น **"ฝุ่น PM2.5 เฉลี่ยหลังแผงกรอง (PMS5003)"** แสดงค่าเฉลี่ย, ภาระสะสม `µg/m³·ชม.` และป้ายเตือน Breakthrough จริง พร้อมการ์ด ΔP (รอเซนเซอร์ `SDP810 / XGZP6897D`) และการ์ดอายุการใช้งานที่ระบุแหล่งที่มาของข้อมูลตรงความจริง
- `vocs-website/frontend/src/pages/Maintenance.jsx` และ `src/pages/maintenance/CalibrationModal.jsx`:
  - เปลี่ยนการ์ดหลักเป็น **แผงกรองใยแก้ว (Paint Arrestor)** ติดป้าย "ไม่ได้ติดตั้ง" ให้ `Carbon filter` / `UV lamp` และเพิ่มปุ่ม **"บันทึกเปลี่ยนแผงกรองใยแก้ววันนี้"** (เฉพาะ `admin` / `engineer`) ที่เชื่อม `POST /api/maintenance/replace-filter` จริง

## ข้อผิดพลาดที่พบและสาเหตุรากเหง้า (Root Cause Analysis)
1. **ตัวเลข `21%` ปลอม:** `_MAINTENANCE_STATE["filter"]` เคยตั้งค่าเริ่มต้น `age: 95` ไว้ใน memory และคำนวณ `carbon_health = _component_health(95, 120) -> 21%` แม้ไม่เคยมีการบันทึกวันเปลี่ยนไส้กรองในฐานข้อมูล
2. **ชื่ออุปกรณ์ไม่ตรงของจริง:** UI เดิมอ้างอิง Carbon Scrubber ทั้งที่ `CORE_SPEC.md` ระบุว่าตู้พ่นสีจริงใช้แผงกรองใยแก้ว (Fiberglass Paint Arrestor)
3. **Diagnostic คืน `"22 Pa"` ปลอม:** `/api/maintenance/diagnostic` hardcode ค่าแรงดันตกคร่อม 22 Pa ทั้งที่ไม่มีเซนเซอร์วัดแรงดัน

## ผลกระทบต่อระบบและชุดข้อมูลวิจัย
- ไม่กระทบข้อมูลเซนเซอร์เดิมในฐานข้อมูล (`sensor_readings`, `training_sessions`)
- เมื่อ deploy แล้ว หน้า Airflow และ Maintenance จะแสดง `—` จนกว่าผู้ดูแล (Admin/Engineer) จะกดบันทึกวันเปลี่ยนแผงกรองใยแก้วจริง จากนั้นระบบจะนับวันจริงและดึงค่าฝุ่น `PMS5003` จาก DB มาคำนวณอัตโนมัติ

## การตรวจสอบ (QA Gate)
- Backend: `80/80` ผ่าน (เพิ่ม `test_fiberglass_filter_health.py` 5 เคส)
- Frontend: `45/45` ผ่าน, `oxlint` 0 errors, `vite build` ผ่าน

## งานค้างและขั้นตอนถัดไป
- บันทึกวันเปลี่ยนแผงกรองใยแก้วจริงครั้งแรกบนหน้า Maintenance หลัง deploy
- ทดลองแผ่นกรองใยแก้วจริงจากโรงงานในชุด Dual-Chamber (ไม่มีแผ่นกรอง / ใหม่ / ใช้งานแล้ว / รั่วจำลอง) เพื่อเก็บค่าอ้างอิงประสิทธิภาพและเกณฑ์ Breakthrough ด้วย `PMS5003`
- เก็บข้อมูลหน้างานจริงตลอด 1 รอบเปลี่ยนแผงกรองเพื่อสอบเทียบค่า `pm_budget_ug_m3_h` ให้ตรงสภาพการใช้งานจริงของโรงงาน

## อัปเดตเวลา 01:43 ICT — ล็อกขอบเขตและบันทึกแนวทางพัฒนาต่อ (Future Work)
- **ขอบเขตปัจจุบัน (In-Scope):** ติดตามและสอบเทียบอายุแผงกรองใยแก้วด้วยฮาร์ดแวร์ที่มีอยู่ (`PMS5003` + บันทึกวันเปลี่ยนจริง) ผ่านการทดลองแผ่นกรองจริงใน Dual-Chamber และเก็บ Baseline หน้างาน 1 รอบเปลี่ยน
- **แนวทางพัฒนาต่อในอนาคต (Future Work — ตัดออกจากขอบเขตปัจจุบัน):** การเพิ่มเซนเซอร์วัดความต่างแรงดัน ($\Delta P$ เช่น `SDP810` / `XGZP6897D`), เซนเซอร์วัดความเร็วลม หรือชุดวัดฝุ่น Dual PM หน้า–หลังแผงกรอง (ฝั่ง Backend เตรียมช่อง `dp_pa` และ UI รองรับไว้แล้ว สามารถต่อยอดได้ทันทีโดยไม่ต้องรื้อโครงสร้างเดิม)


## อัปเดตเวลา 01:49 ICT — ปรับปรุงหน้าซ่อมบำรุง (Maintenance) ให้ใช้ข้อมูลจริงและครบ Workflow
### สิ่งที่เปลี่ยน
- **ข้อมูลเซนเซอร์ 8 ตัวใช้ค่าจริง (ลบ mock hardcode):**
  - `vocs-website/backend/core/state.py`: ลบค่าจำลอง `age: 30..400`, `drift: 0.02..0.28`, `lastCalDaysAgo: 15..140` ออกทั้งหมด เปลี่ยนเป็นค่าเริ่มต้นแบบ honest uncalibrated (`None`)
  - `vocs-website/backend/services/maintenance_view.py`: เพิ่ม `fetch_sensor_runtime_hours()` ดึงชั่วโมงทำงานสะสมจริงจากตาราง `sensor_runtime` และคำนวณวันสอบเทียบจาก `lastCalDate` จริง
  - `vocs-website/backend/routers/maintenance.py` & `routers/dashboard.py`: บันทึก `lastCalDate` และ `lastCalibratedBy` ลง DB ทุกครั้งที่กด `POST /api/maintenance/calibrate/{sensor_id}` (รีเฟรชหน้าแล้วข้อมูลไม่หาย) และส่ง `runtime_hours` จริงเข้าคำนวณ
- **Work Order Lifecycle (`OPEN` → `IN_PROGRESS` → `COMPLETED`):**
  - `vocs-website/backend/schemas.py` & `routers/maintenance.py`: รองรับ `status` ใน `POST /api/maintenance/work-orders` (งาน `preventive-maintenance` เริ่มที่ `OPEN` แทนการปิดงานทันที) และเพิ่ม `PATCH /api/maintenance/work-orders/{id}` (RBAC: Admin/Engineer)
  - `vocs-website/frontend/src/pages/maintenance/WorkOrdersTab.jsx`: เพิ่มปุ่ม **เริ่มทำ (Start)** และ **ปิดงาน (Complete)** เชื่อม `PATCH` จริง
- **ความปลอดภัยและการแยกภาษา:**
  - `vocs-website/frontend/src/pages/Maintenance.jsx`: เพิ่ม `escapeHtml()` ป้องกัน XSS ในไฟล์ใบรับรอง HTML ที่ดาวน์โหลด และแก้ค่าเริ่มต้นมาตรฐานอ้างอิงเป็น `Zero-Air Baseline (Clean Ambient Air)`
  - `vocs-website/frontend/src/pages/maintenance/LogDrawer.jsx`: เปลี่ยน preset อุปกรณ์กรองเป็น `Fiberglass Paint Arrestor (แผงกรองใยแก้ว)`
  - `vocs-website/frontend/src/pages/maintenance/SensorsTab.jsx`: แปลแถวขยายรายละเอียดเป็นไทย/อังกฤษครบ แสดงชั่วโมงทำงานจริงจาก `sensor_runtime`, สถานะ `ยังไม่สอบเทียบ` และซ่อนปุ่มสอบเทียบจาก role ที่ไม่มีสิทธิ์

### การตรวจสอบ (QA Gate)
- Backend: `81/81` ผ่าน (เพิ่ม `test_06_sensor_real_defaults_calibration_persistence_and_work_order_lifecycle` ใน `test_fiberglass_filter_health.py`)
- Frontend: `45/45` ผ่าน, `oxlint` 0 errors, `vite build` ผ่าน


## อัปเดตเวลา 02:02 ICT — ตรวจสอบและแก้ไขครบทั้ง 16 หน้า (Full-Site Audit Remediation)
ไล่ตรวจทุกหน้าใน `vocs-website/frontend/src/pages/` และ `src/App.jsx` แล้วแก้ไขจุดที่เป็นข้อมูลจำลอง สเปกฮาร์ดแวร์ไม่ตรง บัค RBAC และ API wiring ครบทั้ง 3 ชุด:

- **ชุด A (หน้างานหลัก & ฮาร์ดแวร์):**
  - `Kiosk.jsx`: เปลี่ยน Checklist เป็นฮาร์ดแวร์จริง (แผงกรองใยแก้ว, PMS5003, MQ/MiCS, CCS811/DHT22, พัดลมกล่อง IN1–IN3), ลบตัวเลขปลอม `2,850 RPM | 4,200 CFM`, แปล `FAULT` เป็นไทย
  - `Dashboard.jsx` & `SolventRadarModal.jsx`: ลบเคลมฐานข้อมูล `NIST` ปลอม, ลบ hardcode `'Random Forest v2.1'`, แก้ fallback label ไม่ให้สารอื่นตกเป็น `Clean Ambient Air`, เอา CSS `uppercase` ออกจาก `eCO₂`, แปล `FAULT`
  - `Devices.jsx` & `DeviceDrawer.jsx`: แก้บัค `probe_statuses` รองรับ `dict` จาก Backend, เปลี่ยนป้าย `MQTT` เป็น `HTTPS Telemetry`, แก้ Rollback แสดงเวอร์ชันตรงกับ `targetVer`, เพิ่ม `401` / `422` array handling ใน XHR OTA upload
  - `DataCollection.jsx` & `TelemetryCard.jsx`: ลบ 3-phase stepper ปลอม (`35.5% / 17.5%`) ออก แสดงสถานะสดจริง + แกน Y/X แบบ dynamic ตาม `transientHistory`, แก้ `mics_co` / `no2` หารด้วย `baselineData` แทนค่าคงที่ `450`
- **ชุด B (RBAC, Export & Settings):**
  - `EmissionsReport.jsx`: ซ่อนปุ่มบันทึกผลจาก `viewer`/`operator`, แก้บัค `Number(x) || prev` ให้รับค่า `0` ได้, เปลี่ยนปี `2026` เป็น dynamic `new Date().getFullYear()`
  - `Settings.jsx`, `SettingsContext.jsx`, `ThresholdsTab.jsx`, `SlaTab.jsx`: ลบอีเมลปลอม `safety@plant-ops.com, mitchell@safety-dept.org`, เอา `uppercase` ออกจากหน่วย `mV`, แก้ข้อความ SLA ไม่เคลมสั่งพัดลมฉุกเฉินและใช้ตัวเลขจริงจาก state
  - `History.jsx` & `ExperimentPaperTables.jsx`: ส่ง `date_from`/`date_to` ครบทุกช่วง (`today`/`7d`/`30d`/`custom`), จัดการ `401` (`voc:auth-expired`), และไม่แอบ fallback ไปโหลด `.csv` เงียบ ๆ เมื่อ `.xlsx` พัง
  - `App.jsx` & `Roles.jsx`: เปลี่ยน fallback role เป็น `'viewer'` (least-privilege) และแก้ตารางสิทธิ์ `engineer` → `settings: 'None'` ให้ตรงกับ `App.jsx`
  - `LoginPage.jsx` & `IncidentDrawer.jsx`: รีเซ็ต `coldStartNotice` เมื่อ `loading` จบ และแปลหน่วยเวลานับถอยหลัง SLA เป็น `นาที / วินาที` ในโหมดไทย
- **ชุด C (คู่มือ & อ้างอิง):**
  - `AirQualityGuide.jsx`: เชื่อม `LiveContext` แสดงค่า AQI และเข็มชี้จริงแทนค่าปลอม `38 (Good)`, เปลี่ยน `MQ-137` เป็น `Ammonia (MiCS-6814 / MQ-135)`, แก้คำแนะนำไม่เคลม `Exhaust Boost 80%`, แปล tooltip 2 ภาษา
  - `Guide.jsx`: อัปเดตสเปก JSON payload, ตาราง Pinout, คู่มือและ SOP ให้ตรงกับ `BOX-001` (`ESP32-WROOM-32U` + 8 เซนเซอร์ + 3 พัดลมกล่อง) และแทนที่ชื่อ/เบอร์โทรสมมติด้วยรายชื่อตามบทบาท + เบอร์ฉุกเฉิน 1669 / 199
- **การลบไฟล์ (ได้รับอนุมัติจากผู้ใช้):** ลบไฟล์กำพร้า `vocs-website/frontend/src/pages/SystemStates.jsx` (หน้า UI showcase mock ที่ไม่มี route เรียกใช้) ออกเรียบร้อยแล้ว

### การตรวจสอบ (QA Gate)
- Backend: `81/81` ผ่าน
- Frontend: `45/45` ผ่าน, `oxlint` 0 errors, `vite build` ผ่าน
