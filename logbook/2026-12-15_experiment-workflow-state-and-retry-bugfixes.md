# 2026-12-15 — การตรวจสอบและแก้ไข Bug เชิง State Machine / Timer / Sync ในโฟลว์การทดลอง (Firmware + Backend + Frontend)

## สรุป
หลังทำการทดสอบการสั่งงานพัดลมทั้ง 3 ตัว (`IN1 / GPIO 25`, `IN2 / GPIO 26`, `IN3 / GPIO 4`) และตรวจสอบการซิงค์แบบ End-to-End ผ่านหน้าเว็บจริง (`https://voc-quality.vercel.app/` ↔ `https://voc-backend-api.onrender.com` ↔ ESP32 `BOX-001`) พบข้อผิดพลาดสำคัญเชิง State Machine / Timer / Auto-Retry ในโฟลว์การทำงานจริง จึงดำเนินการตรวจสอบทุกโมดูลที่เกี่ยวข้องกับการทดลองและแก้ไขพร้อมทดสอบครบทั้งระบบ

---

## 1. ข้อผิดพลาดที่พบและสาเหตุรากเหง้า (Bug / Root Cause Analysis)

### A. ฝั่งเฟิร์มแวร์ (`hardware/firmware/voc_esp32/voc_esp32.ino`, `voc_logic.h`)
1. **`ERR-FW-07` (Critical) — ลูปตัดการเชื่อมต่อซ้ำไม่รู้จบของ `CCS811` (`CCS811` Reconnect Instant-Kill Loop):**
   - **อาการที่พบจริงหน้างาน:** ระหว่างทดสอบพัดลม `CCS811` (`TVOC / eCO2`) หายไปเป็น `null` ยาวไม่ยอมกลับมา ทั้งที่บอร์ดมองเห็นชิปที่ `0x5B` (`[OK] CCS811`) ปกติเมื่อรีบูต
   - **สาเหตุรากเหง้า:** เมื่อ `CCS811` สะดุดเกิน `30s` (`millis() - lastValidCcsMs > 30000`) โค้ดตั้ง `isCcsReady = false` ต่อมาอีก `15s` ฟังก์ชัน `retryOfflineSensors()` เรียก `initCcs811Direct()` ต่อกลับสำเร็จ (`isCcsReady = true`) **แต่ไม่ได้บันทึกเวลาเริ่มต่อใหม่ (`lastCcsInitMs`)** ทำให้ในลูปถัดไปทันที (< 1 วินาที ยังไม่ทันอ่านเฟรมแรก) เงื่อนไข `millis() - lastValidCcsMs > 30000` เป็นจริงทันทีและสั่งปิด `isCcsReady = false` ซ้ำวนไปตลอด นอกจากนี้เมื่อ `ccs.checkError()` ค้างยังไม่เคยเรียก `ccs.readData()` เคลียร์ register
   - **การแก้ไข:** เพิ่มฟังก์ชันบริสุทธิ์ `voc_logic::shouldMarkSensorOffline(...)` ใน `voc_logic.h` ให้ต้องพ้นทั้ง `lastValidMs` และ `lastInitMs` เกิน `30s` จึงจะตัด offline (ให้เวลาตั้งตัว `30s` หลัง reconnect ทุกครั้ง) และเพิ่มการเคลียร์ `ccs.checkError()` ด้วย `ccs.readData()`
2. **`ERR-FW-08` (High) — `ADS1115` หลุดเป็น `0 mV` ชั่วคราว 15 วินาทีจังหวะรีเลย์สับพร้อมกัน 3 ตัว:**
   - **อาการที่พบจริงหน้างาน:** ตอนทดสอบ Full-Load เปิดพัดลมพร้อมกัน 3 ตัว (`IN1 + IN2 + IN3 = ON`) สัญญาณรบกวนจังหวะรีเลย์สับทำให้ `i2cProbeAddr(Wire1, 0x48)` พลาด 1 เฟรม → เฟิร์มแวร์ตั้ง `isAdsReady = false` ทันทีและส่งค่า `0 mV` (`mics_co = 0, no2 = 0, nh3 = 0`) เข้าฐานข้อมูล
   - **การแก้ไข:** ลอง `i2cProbeAddr` ซ้ำทันทีหลังหน่วง `5 ms`, ต้องพลาด `3 รอบติด` จึงจะตัด `isAdsReady = false`, ใช้ sliding freshness cache `15s` และหากหลุดจริงให้ส่ง `nullptr` แทนค่าปลอม `0 mV` (รวมถึงเปลี่ยน `pm25/pm10 < 0` ให้ส่ง `nullptr` แทน `-1`)
3. **`ERR-FW-09` (High) — `FAN_BOOST` ทับสถานะพัดลม Manual เดิมของการทดลอง:**
   - **สาเหตุ:** เมื่อได้รับคำสั่ง `FAN_BOOST` ชั่วคราว โค้ดเรียก `applyThreeFans(true, true, true, false)` ทับ `fan1State..fan3State` และล้าง `fanManualOverride` ทำให้พอหมดเวลา Boost ไม่คืนสถานะพัดลมก่อนหน้า
   - **การแก้ไข:** บันทึก `savedPreBoostF1/F2/F3/Manual` ก่อนเข้า Boost และคืนค่าเดิมเมื่อครบกำหนดเวลา

### B. ฝั่ง Backend (`vocs-website/backend/routers/training.py`, `main.py`)
4. **Session ค้างซ้อนทับกัน (`routers/training.py`):** `POST /api/training/sessions` ไม่ได้ปิด Session เก่าที่เปิดค้าง (`ended_at IS NULL`) ของ `box_id` เดียวกันก่อนเริ่มใหม่ → เพิ่ม `UPDATE training_sessions SET ended_at = NOW() WHERE box_id = $1 AND ended_at IS NULL` ก่อนสร้าง Session ใหม่
5. **คิว `device_commands` เกิด Head-of-Line Blocking (`main.py`):** คำสั่งที่ค้างสถานะ `PENDING/DELIVERED` เกิน 5 นาทีไม่เคยหมดอายุ อาจบล็อกคำสั่งพัดลมใหม่บน `/api/device-command` → เพิ่มการปรับสถานะเป็น `EXPIRED` อัตโนมัติสำหรับคำสั่งที่อายุเกิน `5 นาที`

### C. ฝั่ง Frontend (`vocs-website/frontend/src/pages/DataCollection.jsx`)
6. **รีเฟรชหน้าแล้วลืม Active Session:** เพิ่มการเรียก `GET /api/active-session?box_id=BOX-001` ตอนโหลดหน้าเพื่อกู้คืน `activeSessionId` และสถานะกำลังบันทึก (`isSampling = true`) อัตโนมัติ
7. **Rollback Optimistic UI เมื่อสั่งพัดลมล้มเหลว:** บันทึก `prevFans` ก่อนอัปเดตหน้าจอ และคืนค่า `fans` + `localStorage` + รีเซ็ต `lastManualFanChangeRef` ใน `catch`
8. **แก้บัคย่อยตาม Guardrails:** ลบ hardcoded mock `pastSessions` เริ่มต้นเป็น `[]`, แก้ `parseFloat(concentration) || 50` ให้รองรับค่า `0 ppm` (อากาศสะอาด) ด้วย `Number.isFinite(...)`, เปลี่ยน `||` เป็น `??` ใน `handleCaptureBaseline()`, และแก้ timer ไม่ให้วนกลับ `0` ที่ `180 วินาที`

---

## 2. การตรวจสอบ (Verification & QA Gate)
- **Firmware C++17 Unit Tests (`hardware/firmware/tests/test_logic.cpp`):** เพิ่ม 8 regression assertions สำหรับ `shouldMarkSensorOffline()` → **ผ่าน `128 / 128`**
- **Backend Automated Tests (`vocs-website/backend`):** `./venv/bin/python -m unittest discover -s tests` → **ผ่าน `55 / 55`**
- **Frontend Tests / Lint / Build (`vocs-website/frontend`):** `npm run test` (**`27 / 27` ผ่าน**), `oxlint` (**`0 errors`**), `vite build` (**`✓ built`**)
- **Hardware Flash:** คอมไพล์และแฟลช `voc_esp32.ino` ลง ESP32 (`/dev/cu.usbserial-0001`, `PartitionScheme=min_spiffs`) สำเร็จ (`64%` Flash, `17%` RAM)
