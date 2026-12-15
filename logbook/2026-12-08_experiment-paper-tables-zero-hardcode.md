# 2026-12-08 — Remove Hardcoded Experiment & ML Dataset Values in ExperimentPaperTables

- **สิ่งที่เปลี่ยน:**
  - ปรับ [ExperimentPaperTables.jsx](file:///Users/urworld/paper_sensor_VOC/vocs-website/frontend/src/pages/ExperimentPaperTables.jsx) โดยลบค่าจำลอง/Hardcode ทั้งหมด (`DEFAULT_SINGLE_RUNS`, `mixRuns` จำลอง, `gateMatrix` จำลอง, และ `defaultMlRows` ที่สร้างข้อมูลจำลอง 45 แถว)
  - เปลี่ยนมาใช้ `EMPTY_SINGLE_RUNS` (ค่าตั้งต้น `null` / `—`), โหลด `singleRuns` / `mixRuns` / `customMlFrames` จาก `/api/experiment/persisted-state` จริง, คำนวณ `gateMatrix` แบบไดนามิกจาก `baselineData` + `singleRuns` จริง และแสดง Empty State เมื่อยังไม่มีข้อมูล
  - อัปเดต `handleRecordLiveToRun()` และ `handleCaptureLiveMlFrame()` ให้ตรวจสอบว่ามีข้อมูลสดจริงก่อนบันทึก และไม่ใช้ตัวเลข fallback สมมติ (`380/420/350/310`, `25.0/55.0`, `980/1120/185`)
- **เหตุผล:** ป้องกันไม่ให้ค่าทดลองจำลองปะปนกับค่าเซนเซอร์จริงของบอร์ด `BOX-001` และให้สอดคล้องกับแนวทาง Zero-Hardcode ทั้งระบบ
- **การตรวจสอบ:**
  - `npm test` (ใน `vocs-website/frontend`): ผ่าน 20/20
  - `npm run lint`: 0 errors (31 warnings)
  - `npm run build`: ผ่าน (`vite build` 315ms)
- **สถานะ:** เสร็จสิ้น
