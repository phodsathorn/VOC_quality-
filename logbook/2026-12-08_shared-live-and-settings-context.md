# 2026-12-08 — Shared Live Telemetry & Settings Context Architecture

## สรุป
สร้างสถาปัตยกรรมแชร์ข้อมูลเรียลไทม์ (`LiveContext`) และการตั้งค่าระบบ (`SettingsContext`) ในฝั่ง Frontend พร้อมปรับปรุง `App.jsx`, `Layout.jsx` และไฟล์แปลภาษา `locales/en.js`, `locales/th.js` รวมถึงลบไฟล์ `utils/settings.js` ที่ไม่ได้ใช้งานแล้ว

## สิ่งที่เปลี่ยน
- สร้าง `vocs-website/frontend/src/context/LiveContext.jsx`:
  - รวมการดึงข้อมูล `/api/dashboard/latest?box_id=BOX-001&include_alerts=true&include_devices=true&include_maintenance=true` เป็นสตรีมเดียวทุก 3 วินาที (และลดความถี่เป็น 30 วินาทีเมื่อแท็บถูกซ่อนผ่าน `visibilitychange`)
  - ส่งออก `liveData`, `alerts`, `devices`, `maintenance`, `isDeviceOnline`, `loading`, `error`, `lastUpdated`, `refreshLive()` ผ่าน `useLive()`
- สร้าง `vocs-website/frontend/src/context/SettingsContext.jsx`:
  - โหลด `GET /api/settings/config` เมื่อล็อกอินด้วยสิทธิ์ `admin` หรือ `engineer` (เพื่อไม่ให้เกิด 403 บนบทบาท `operator`/`viewer`) และส่งออก `config`, `thresholds`, `sla`, `activeThresholds`, `loading`, `error`, `refreshSettings()`, `updateSettings()` ผ่าน `useSettings()`
- ลบ `vocs-website/frontend/src/utils/settings.js` ที่เป็น dead code ซึ่งไม่มีการ import ใช้งานแล้ว
- อัปเดต `vocs-website/frontend/src/App.jsx` และ `vocs-website/frontend/src/components/Layout.jsx`:
  - ครอบแอปด้วย `SettingsProvider` และ `LiveProvider`
  - ปรับ `Layout.jsx` ให้ใช้ `useLive()` แทนการยิง 3 endpoints ทุก 3 วินาทีซ้ำซ้อน
  - ลบ route และเมนู `System States` (`/system-states`) ที่เป็น mock ออก
- อัปเดต `vocs-website/frontend/src/locales/en.js` และ `vocs-website/frontend/src/locales/th.js`:
  - เพิ่มคีย์สถานะแจ้งเตือน 5 ขั้นตอน (`statusActive`, `statusOpen`, `statusAcknowledged`, `statusInProgress`, `statusResolved`, `statusVerified`) และข้อความสถานะว่าง/ออฟไลน์ (`noAlerts`, `noDevices`, `noRecords`, `deviceOffline`, `systemOffline`, `liveDataUnavailable`) โดยรักษา parity 100%

## เหตุผลและผลกระทบ
- ลดจำนวน HTTP polling requests จาก Layout ลงเหลือสตรีมเดียวที่ใช้ร่วมกันได้ทั้ง Layout และทุกหน้า
- ทำให้การบันทึกค่าในหน้า Settings อัปเดต state กลางและสะท้อนไปยังหน้าอื่นได้ทันที
- ลดเมนูและ route ที่เป็น mock (`SystemStates`) ออกเพื่อความถูกต้องของระบบจริง

## การตรวจสอบ
- รัน `npm test` ใน `vocs-website/frontend`: ผ่าน 26/26 tests (9 suites) รวมถึง `Locales Parity Unit Tests`
- หมายเหตุ: `npm run lint` (`oxlint`) ไม่สามารถรันใน worktree นี้ได้เนื่องจากไม่ได้ติดตั้ง `node_modules` (`oxlint: command not found`)

## การตัดสินใจ/ข้อสมมติ
- `SettingsContext` ตรวจสอบสิทธิ์ `admin`/`engineer` ก่อนเรียก `GET /api/settings/config` เพื่อป้องกัน HTTP 403 เมื่อผู้ใช้สิทธิ์ `operator` หรือ `viewer` เข้าสู่ระบบ
- คงไฟล์ที่ถูกแก้ไขค้างไว้ก่อนหน้าใน worktree (`DataCollection.jsx`, `training.py` ฯลฯ) ไว้โดยไม่แตะต้องและไม่นำไป commit ร่วม

## งานค้างและขั้นตอนถัดไป
- หน้าต่าง ๆ ใน `pages/` สามารถย้ายมาใช้ `useLive()` และ `useSettings()` ในขั้นตอนถัดไปได้ทันที
- ติดตั้ง `node_modules` และรัน `npm run lint` + `npm run build` ในขั้นตอนรวมงาน (integration/QA)
