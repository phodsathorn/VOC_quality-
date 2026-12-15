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

---

## อัปเดตเวลา 23:58 ICT — การคำนวณและปรับเทียบเกณฑ์แจ้งเตือน (Thresholds) ทั้ง 12 ช่องตาม Datasheet จริงและฟิสิกส์วงจร `BOX-001`

### สาเหตุที่หน้าเว็บขึ้น `Warning` สีเหลืองบน `MiCS-6814` ในอากาศสะอาด
- วงจร `MiCS-6814` แบบ Pull-up `3.3V` (`100 kΩ / 10 kΩ / 100 kΩ`, `V_DD = 3.24 V`, `ADS1115 R_in = 6.0 MΩ`) ให้แรงดันอากาศสะอาดสูงตามฟิสิกส์ ($V_s = V_{\text{DD}} \frac{R_s \parallel R_{\text{in}}}{R_p + (R_s \parallel R_{\text{in}})}$): `CO ≈ 2,896 mV` ($R_0 \approx 979\text{ k}\Omega$), `NO₂ ≈ 2,408 mV` ($R_0 \approx 29.1\text{ k}\Omega$), `NH₃ ≈ 1,794 mV` ($R_0 \approx 126.7\text{ k}\Omega$)
- เดิมเกณฑ์ใน Backend/Frontend รวม `MiCS-6814` ไว้เป็นคีย์เดียว (`mics`) และใช้เกณฑ์เก่าก่อนเปลี่ยนวงจร ซึ่งขัดกับทิศทางฟิสิกส์จริงเพราะ `CO` และ `NH₃` เป็น **Reducing Gas (Active-Low: เจอแก๊ส → `mV` ลดลง)** ส่วน `NO₂` เป็น **Oxidizing Gas (Active-High: เจอแก๊ส → `mV` เพิ่มขึ้น)**

### ตารางเกณฑ์ที่คำนวณใหม่จาก Datasheet ผู้ผลิตและมาตรฐานความปลอดภัย (อัปเดตใน `main.py`, `SettingsContext.jsx`, `Settings.jsx`, `Dashboard.jsx`)
| ช่องเซนเซอร์ | ขั้วการตอบสนอง | เกณฑ์ Warning | เกณฑ์ Critical | แหล่งอ้างอิง Datasheet / มาตรฐาน |
|---|---|---:|---:|---|
| **`CCS811` TVOC** | Active-High (`≥`) | `220 ppb` | `660 ppb` | German UBA / WHO IAQ Level 2→3 / Level 4 |
| **`CCS811` eCO₂** | Active-High (`≥`) | `1,000 ppm` | `2,000 ppm` | ASHRAE 62.1 / EN 16798 IAQ |
| **`PMS5003` PM2.5** | Active-High (`≥`) | `37.5 µg/m³` | `75 µg/m³` | Thailand PCD 24-hr Standard |
| **`MQ-2`** (`RL_eff = 952.3 Ω`) | Active-High (`≥`) | `1,050 ADC` | `1,650 ADC` | Hanwei MQ-2 (`Rs/R0 = 0.30 / 0.15` ≈ 1,000 / 3,000 ppm LPG) |
| **`MQ-3`** (`RL_eff = 6,060.6 Ω`) | Active-High (`≥`) | `1,000 ADC` | `1,700 ADC` | Hanwei MQ-3 (`Rs/R0 = 0.35 / 0.15` ≈ 200 / 750 ppm Alcohol) |
| **`MQ-8`** (`RL_eff = 943.0 Ω`) | Active-High (`≥`) | `1,350 ADC` | `2,000 ADC` | Hanwei MQ-8 (`Rs/R0 = 0.50 / 0.25` ≈ 300 / 1,000 ppm H₂) |
| **`MQ-135`** (`RL_eff = 943.0 Ω`) | Active-High (`≥`) | `900 ADC` | `1,450 ADC` | Hanwei MQ-135 (`Rs/R0 = 0.40 / 0.20` ≈ 50 / 200 ppm NH₃/VOC) |
| **`MiCS-6814` CO** (`100 kΩ` PU) | **Active-Low (`≤`)** | **`2,250 mV`** | **`1,600 mV`** | SGX MiCS-6814 RED (`Rs/R0 = 0.25 / 0.10` ≈ 25–35 / 100 ppm CO ACGIH/NIOSH) |
| **`MiCS-6814` NO₂** (`10 kΩ` PU) | **Active-High (`≥`)** | **`2,750 mV`** | **`2,980 mV`** | SGX MiCS-6814 OX (`Rs/R0 = 2.0 / 4.0` ≈ 0.25 / 1.0 ppm NO₂) |
| **`MiCS-6814` NH₃** (`100 kΩ` PU) | **Active-Low (`≤`)** | **`1,000 mV`** | **`520 mV`** | SGX MiCS-6814 NH₃ (`Rs/R0 = 0.35 / 0.15` ≈ 25 / 100 ppm NH₃ ACGIH TLV) |

---

## อัปเดตเวลา 00:08 ICT (16 ธ.ค. 2026) — ปรับ UX/UI หน้า Dashboard ให้ผู้ใช้ทั่วไปเข้าใจง่าย (ชื่อพัดลมภาษาคน + โหมดค่าประมาณ `ppm`)

- **เปลี่ยนชื่อปุ่มควบคุมพัดลมบนหน้า Dashboard (`Dashboard.jsx`):** จากศัพท์เทคนิค `IN1 (G25)` / `IN2 (G26)` / `IN3 (G4)` เป็นชื่อที่ผู้ใช้ทั่วไปเข้าใจทันที (**`ดูดเข้า` / `ระบายออก` / `กวนอากาศ`** ในภาษาไทย และ **`Intake` / `Exhaust` / `Circulate`** ในภาษาอังกฤษ) พร้อมใส่ `aria-pressed` และคงข้อมูลขา GPIO ไว้ใน Tooltip สำหรับวิศวกร
- **เพิ่มโหมดแสดงผล `อ่านง่าย (ppm)` เป็นค่าเริ่มต้นใน `TelemetryDrawer.jsx` + `Dashboard.jsx` + `probeStatus.js` + `ppmConverter.js`:**
  - ปรับ `DEFAULT_R0` ใน `ppmConverter.js` ให้ตรงกับค่าอากาศสะอาดจริงของ `BOX-001` (`mq2=400`, `mq3=435`, `mq8=900`, `mq135=430`, `mics_co=2896`, `no2=2408`, `nh3=1794`) เพื่อให้ในอากาศสะอาดแสดง `~0.00 ppm`
  - เพิ่มสวิตช์สลับ **`อ่านง่าย (ppm)`** / **`ค่าดิบ (ADC / mV)`** ใน Drawer โดยโหมด `ppm` แสดงค่าประมาณ `~X.XX ppm` เป็นตัวหลักและซ้อนค่าดิบ `ADC/mV` ตัวเล็กไว้ด้านล่าง พร้อมแสดงเกณฑ์ความปลอดภัยในหน่วย `ppm` และแก้ข้อความ Footer จาก `Modbus TCP gateway` เป็น `ESP32 Wi-Fi (HTTPS)`
- **QA Gate:** Frontend `27/27` ผ่าน, `oxlint 0 errors`, `vite build ✓ built`
