# 2026-12-08 — แยกสถานะ Sensor Fault (สัญญาณขาด/ไฟตก 0 ADC, 0 mV) ออกจากสถานะปกติ

## สรุป
- แก้ไขหน้า Telemetry Drawer บน Dashboard ที่เคยแสดงค่า `0 ADC` (MQ-2, MQ-3, MQ-8, MQ-135) และ `0 mV` (MiCS-6814) เป็นสถานะ **`ปกติ` (Normal)** เมื่อค่าไม่เกินเกณฑ์เตือนบน โดยเพิ่มการตรวจขอบเขตสัญญาณฮาร์ดแวร์ (`minValid` / `maxValid`) เพื่อแยกแสดงสถานะ **`มีปัญหา` (`Fault`)** สีแดงอย่างชัดเจนทั้งระดับรายแชนแนลและแถบสรุปด้านบนของ Drawer
- ปรับเกณฑ์ขั้นต่ำของ `mics_co`, `no2`, `nh3` ใน `SENSOR_VALIDATION_RULES` ฝั่ง Backend จาก `0` เป็น `5 mV` เพื่อให้ `_sensor_health` ตรวจจับกรณี ADS1115 หลุดหรือไฟเลี้ยง 5V หายได้ตรงกัน

## สิ่งที่เปลี่ยน
- `vocs-website/frontend/src/utils/probeStatus.js`
  - แยกฟังก์ชัน `buildProbe()` สำหรับประเมินสถานะแต่ละแชนแนล (`ไม่มีข้อมูล`, `มีปัญหา`, `เฝ้าระวัง`, `ปกติ`) พร้อมรองรับ `minValid` และ `maxValid`
- `vocs-website/frontend/src/pages/Dashboard.jsx`
  - เรียกใช้ `buildProbe` จาก `utils/probeStatus.js` พร้อมกำหนด `minValid` / `maxValid` ครบทั้ง 12 แชนแนล (เช่น MQ = `5–4090 ADC`, MiCS-6814 = `5–3300 mV`, CCS811 TVOC = `0–2000 ppb`) และส่ง `hasFault` ให้ `TelemetryDrawer`
- `vocs-website/frontend/src/pages/dashboard/TelemetryDrawer.jsx`
  - แสดงแถบแจ้งเตือนสีแดง `sensorFaultDetected` ด้านบน Drawer เมื่อ `hasFault` เป็นจริง และแสดงป้ายสีแดงสำหรับแถวที่ `probe.isFault` เป็นจริง
- `vocs-website/frontend/src/locales/th.js`, `vocs-website/frontend/src/locales/en.js`
  - เพิ่มคีย์ `sensorFaultDetected` ทั้งภาษาไทยและภาษาอังกฤษ
- `vocs-website/frontend/tests/probeStatus.test.js`
  - เพิ่ม unit tests 4 กรณีสำหรับ `buildProbe` (MQ `0 ADC` -> Fault, MiCS `0 mV` -> Fault, TVOC `0 ppb` -> Normal, ค่าปกติและเกินเกณฑ์)
- `vocs-website/backend/main.py`
  - ปรับ `SENSOR_VALIDATION_RULES` ของ `mics_co`, `no2`, `nh3` ให้มี `min: 5` (เดิม `0`)

## เหตุผลและผลกระทบ
- **เหตุผล**: เมื่อรางไฟ 5V ตกหรือถูกตัดตอนเปิดพัดลม เซนเซอร์ MQ และ MiCS-6814 จะส่งค่า `0` เข้ามา ซึ่งไม่เกินเกณฑ์เตือนบน ทำให้ UI เดิมรายงานว่า `ปกติ` ทั้งที่ฮาร์ดแวร์ไม่ได้ทำงาน
- **ผลกระทบ**: ผู้ใช้และผู้ดูแลระบบเห็นสถานะ `มีปัญหา` ทันทีที่สัญญาณฮาร์ดแวร์ขาดหรือไฟ 5V หาย โดยไม่กระทบค่า `0 ppb` ของ CCS811 ที่เป็นค่าอากาศสะอาดปกติ

## การตรวจสอบ
- Frontend: รัน `npm test` (24/24 tests ผ่าน), `npm run lint` (`oxlint` 0 errors, 31 warnings เดิม), `npm run build` (`vite build` ผ่าน)
- Backend: รัน `./venv/bin/python -m unittest discover -s tests` ผ่านทั้งหมด 53/53 tests

## งานค้างและขั้นตอนถัดไป
- ฝั่งฮาร์ดแวร์ยังคงต้องแยกแหล่งจ่ายไฟ 5V ของพัดลม/รีเลย์ออกจากราง 5V ของแผงเซนเซอร์ MQ + MiCS-6814 (เชื่อมเฉพาะ GND ร่วมกัน) เพื่อแก้ปัญหาไฟตกตอนเปิดพัดลมที่ต้นเหตุ
- Deploy Frontend (Vercel) และ Backend (Render) เมื่อพร้อม
