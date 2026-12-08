# 2026-12-08 — Frontend Pages (Management & Reporting) Real API Wiring

## สรุป
ปรับปรุงหน้าบริหารจัดการและรายงานของระบบ (Maintenance, Devices, History, DataCollection, Settings, EmissionsReport, Roles) ให้เชื่อมต่อกับ Shared Context (`LiveContext`, `SettingsContext`) และ Backend API จริงทั้งหมด พร้อมลบข้อมูล mock/hardcoded ที่ไม่สอดคล้องกับระบบจริง

## สิ่งที่เปลี่ยน
- `vocs-website/frontend/src/pages/Maintenance.jsx` & `maintenance/*`:
  - ดึงสุขภาพไส้กรองรายชิ้นส่วน (`hepa`, `carbon`, `uv`) และรายการเซนเซอร์จริงจาก `/api/maintenance/status` แทนค่า hardcoded `78/42/65` และลบ `(H&S Officer)`
  - อัปเดต `WorkOrdersTab` และ `HistoryDrawer` ให้แสดง `checklist.assignee`, `checklist.due_date`, `checklist.priority`, `notes` และ `performed_by`
  - ส่ง/บันทึก `standard` ในการสอบเทียบและใช้ชื่อช่างจริงบน Certificate รวมถึงซิงค์ตัวเลือกเซนเซอร์ใน `LogDrawer` กับ `SENSOR_SPECS`
- `vocs-website/frontend/src/pages/Devices.jsx` & `devices/*`:
  - ใช้ `devices` และ `liveData` จาก `LiveContext` แทนการ fetch ซ้ำตอน mount
  - ลบค่า IP/voltage/RSSI/freeHeap/12 OK sensors ปลอม และไม่ใช้ `last_seen` เป็น Uptime (แสดง `—` เมื่อเป็น `null`)
  - ปรับปุ่ม `Reset Fan` และหัวข้อ Diagnostics/OTA modal ให้สะท้อนการทำงานแบบ Global ชัดเจน
- `vocs-website/frontend/src/pages/History.jsx`:
  - ส่ง `date_from` และ `date_to` ไปยัง `/api/readings/trends`
  - ใช้ `p95` (SQL `percentile_cont`) และ `is_warning` จาก Backend โดยตรง พร้อมปรับเส้น threshold ตาม `SettingsContext` และระบุชนิดไฟล์ส่งออก HTML/PDF ให้ตรงจริง
- `vocs-website/frontend/src/pages/DataCollection.jsx`:
  - ใช้ `liveData` จาก `LiveContext` และวาดกราฟ Rs/R0 จากข้อมูลสดแทน SVG path ที่ hardcode
  - ส่ง `operator` ใน `POST /api/training/sessions`, เชื่อม `handleFlag` กับ `PATCH /api/training/sessions/{id}/flag`, ปรับ `label` เป็นตัวพิมพ์ใหญ่สม่ำเสมอ, แสดงอุณหภูมิ/ความชื้นจริง และซ่อนแท็บ Model mock
- `vocs-website/frontend/src/pages/Settings.jsx` & `settings/*`:
  - เรียก `updateSettings()` และ `refreshSettings()` จาก `SettingsContext` เมื่อบันทึก
  - เชื่อมปุ่ม LINE "Send Test" กับ `POST /api/line/test`
  - ปรับ badge ของ Telegram/Email ให้สะท้อนสถานะจริง, เปลี่ยน Thresholds header เป็น Global, ลบอีเมลปลอม `@plant-ops.local` และเพิ่ม Reactivate user ใน `UsersTab`, แก้ Language selector ใน `GeneralTab` ไม่ให้เปิดแถบ unsaved
- `vocs-website/frontend/src/pages/EmissionsReport.jsx` & `Roles.jsx`:
  - ส่ง `year: selectedYear` ใน `POST /api/emissions/stack-measurement`, แก้ fallback ของ `flow_rate_m3_h`, คงตัวเลือกปล่องไว้ด้านบน และซ่อนส่วน mock `solventsList`/Lab PDF list
  - ปรับตารางสิทธิ์ใน `Roles.jsx` ให้ `engineer` มีสิทธิ์ Settings ตรงกับ Backend RBAC

## เหตุผลและผลกระทบ
- ลดความคลาดเคลื่อนระหว่างหน้าเว็บกับข้อมูลจริงใน Backend และทำให้การเปลี่ยนแปลงการตั้งค่า/สถานะอุปกรณ์สะท้อนข้ามหน้าได้ทันทีผ่าน Context

## การตรวจสอบ
- `cd vocs-website/frontend && npm test` ผ่าน 20/20 tests (0 failures)
- หมายเหตุ: `node_modules` ยังไม่ได้ติดตั้งใน share worktree จึงยังไม่ได้รัน `oxlint` / `vite build` ใน worktree นี้ (รอ @verifier รันหลัง merge เข้า main workspace)

## การตัดสินใจ/ข้อสมมติ
- ปิด/ซ่อนแท็บหรือส่วนที่ยังไม่มี Backend รองรับ (Model Confusion Matrix, Solvents Speciation, Local Lab PDF list) เพื่อไม่ให้แสดงข้อมูลจำลองต่อผู้ใช้

## งานค้างและขั้นตอนถัดไป
- รอ merge สาขา `swarm-frontend-pages-mgmt-b758025e` และให้ `@verifier` รัน `npm run lint`, `npm run build` และ Live E2E verification

## อัปเดตเวลา 15:06 ICT
- แก้ไข `Settings.jsx`: ลบการประกาศ `const SETTINGS_STORAGE_KEY` ซ้ำกับที่ import มาจาก `SettingsContext.jsx` และลบ unused import `DEFAULT_CONFIG`
- รัน `npm test` ใน `vocs-website/frontend` ผ่าน 20/20
