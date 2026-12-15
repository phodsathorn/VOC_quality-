# 2026-12-15 — สอบเทียบค่าความต้านทานโหลดจริงบนโมดูล `MQ` (`RL_board`), ปิดช่องโหว่ค่าปลอมเมื่อ `DHT22/CCS811` สายหลุด, และอัปเกรด `sensor_diag.ino`

## สรุป
ดำเนินการตรวจสอบเชิงลึกกับเซนเซอร์ทั้ง 7 ตัวที่เหลือนอกเหนือจาก `MiCS-6814` ทั้งในระดับวงจรฮาร์ดแวร์แผ่นโมดูลจริงและระดับโค้ดเฟิร์มแวร์:
1. วัดค่าความต้านทานโหลดจริงบนบอร์ดโมดูล `MQ` (`AOUT ↔ GND` ขณะถอดสายลอย) ด้วยมัลติมิเตอร์ พบว่าบอร์ดเชิงพาณิชย์ไม่ได้ใส่ `10 kΩ` เท่ากันทุกตัว แต่มีค่าจริงคือ **`MQ-3 = 8.00 kΩ`**, **`MQ-2 = 0.99 kΩ`**, **`MQ-8 = 0.98 kΩ`**, และ **`MQ-135 = 0.98 kΩ`** (ส่วนรหัส `P103` สีฟ้าบนบอร์ดคือ Potentiometer `10 kΩ` ของวงจร Comparator `LM393` ขา `DOUT`) จึงนำค่าจริงเข้าสู่สมการคำนวณ $R_{L,\text{eff}}$ ทั้งใน Frontend, Backend, ML Pipeline และ Firmware
2. แก้ไขช่องโหว่ Silent Fallback Masking ใน `voc_esp32.ino` ที่เคยส่งค่าจำลอง `25.0°C / 55.0%` (`DHT22`) และ `10 ppb / 400 ppm` (`CCS811`) ไม่มีวันหมดอายุเมื่อสายเซนเซอร์หลุด โดยเพิ่มตัวตรวจอายุข้อมูล `isSensorCacheFresh(..., 30000UL)` ส่งค่า `nullptr` ทันทีเมื่อสายหลุดเกิน `30 วินาที` (หรือยังไม่เคยอ่านสำเร็จตั้งแต่เปิดเครื่อง)
3. อัปเกรดสเก็ตช์วินิจฉัยฮาร์ดแวร์แยกชิ้น `hardware/firmware/sensor_diag/sensor_diag.ino` และคู่มือ `README.md` ให้รองรับ Dual I2C (`Wire` + `Wire1`), `ADS1115` ที่ `GAIN_ONE` (`A0..A3` Ratiometric `3.3V`), และแสดงค่าความต้านทานจริง $R_s$ (`kΩ`) สดครบทั้ง 7 ช่องก๊าซแอนะล็อก

---

## 1. สิ่งที่เปลี่ยน / การกระทำทั้งหมด
- **Frontend:** `vocs-website/frontend/src/utils/ppmConverter.js`, `src/pages/DataCollection.jsx`, `src/pages/ExperimentPaperTables.jsx`, `tests/ppmConverter.test.js`
- **Backend:** `vocs-website/backend/experiment_excel.py`, `tests/test_security_and_regressions.py`
- **ML Pipeline:** `vocs-website/ml/train_regression_benchmark.py`
- **Firmware & Diagnostics:** `hardware/firmware/voc_esp32/voc_logic.h`, `hardware/firmware/voc_esp32/voc_esp32.ino`, `hardware/firmware/tests/test_logic.cpp`, `hardware/firmware/sensor_diag/sensor_diag.ino`, `hardware/firmware/sensor_diag/README.md`
- **Documentation:** `hardware/wiring/wiring_design.md`, `docs/research/PROJECT_ERROR_AND_EVOLUTION_CHRONICLE.md` (`ERR-HW-05`, `ERR-FW-06`)

---

## 2. ข้อผิดพลาดที่พบและสาเหตุรากเหง้า (Bug / Error & Root Cause Analysis)

### ก. `ERR-HW-05`: ค่าความต้านทานโหลดบนโมดูล `MQ` เชิงพาณิชย์ (`RL_board`) ต่างจากค่าสมมติ `10 kΩ`
- บนบอร์ดโมดูล 4 ขา (`VCC, GND, DOUT, AOUT`) มีตัวต้านทานปรับค่าสีฟ้าพิมพ์รหัส `P103` (`10 kΩ`) ซึ่งทำหน้าที่แบ่งแรงดันอ้างอิงเข้าขาเปรียบเทียบของชิป `LM393` สำหรับขา `DOUT` เท่านั้น ส่วนตัวต้านทานโหลดจริงของขา `AOUT` เป็นตัวต้านทาน SMD ที่บัดกรีมาจากโรงงานระหว่าง `AOUT` กับ `GND`
- ผลวัดจริงด้วยมัลติมิเตอร์โหมด $\Omega$ คร่อมขา `AOUT ↔ GND` ขณะถอดลอยออกจากวงจรแบ่งแรงดัน `10kΩ + 15kΩ = 25kΩ`:

| โมดูลเซนเซอร์ | ขา ESP32 | ค่าตาม Datasheet | ค่า $R_{L,\text{board}}$ ที่วัดได้จริง | ค่าโหลดสมมูลสุทธิ $R_{L,\text{eff}} = R_{L,\text{board}} \parallel 25\text{ k}\Omega$ | ความคลาดเคลื่อนของค่า `kΩ` หากใช้ค่าสมมติเดิม (`7,142.86 Ω`) |
|---|---|---|---|---|---|
| **`MQ-3`** | `GPIO 36` | `200 kΩ` | **`8.00 kΩ`** (`8,000 Ω`) | **`6,060.61 Ω`** | เดิมสูงเกินจริง `+17.9%` |
| **`MQ-2`** | `GPIO 33` | `20 kΩ` | **`0.99 kΩ`** (`990 Ω`, SMD `102`) | **`952.29 Ω`** | เดิมสูงเกินจริง `7.50 เท่า` (`+650.1%`) |
| **`MQ-8`** | `GPIO 34` | `10 kΩ` | **`0.98 kΩ`** (`980 Ω`, SMD `102`) | **`943.03 Ω`** | เดิมสูงเกินจริง `7.57 เท่า` (`+657.4%`) |
| **`MQ-135`** | `GPIO 39` | `20 kΩ` | **`0.98 kΩ`** (`980 Ω`, SMD `102`) | **`943.03 Ω`** | เดิมสูงเกินจริง `7.57 เท่า` (`+657.4%`) |

### ข. `ERR-FW-06`: การซ่อนอาการสายหลุดของ `DHT22` และ `CCS811` ด้วยค่าคงที่สำรองไม่มีวันหมดอายุ
- ใน `voc_esp32.ino` เดิมกำหนด `static float lastValidTemp = 25.0; lastValidRh = 55.0;` และ `lastValidTvoc = 10.0; lastValidEco2 = 400.0;` โดยไม่มีตัวจับเวลาหมดอายุ (TTL) ส่งผลให้เมื่อเซนเซอร์ไม่ได้เสียบหรือสายหลุดกลางการทดลอง ระบบยังคงส่งค่าจำลองที่ดูเหมือนอากาศสะอาดปกติขึ้นเซิร์ฟเวอร์ ทำให้ `sensor_runtime` นับชั่วโมงออนไลน์ผิดพลาดและเสี่ยงบันทึกค่าปลอมลงตารางข้อมูลเทรน ML
- นอกจากนี้ `sensor_diag.ino` ยังคงค้างโค้ดทดสอบชั่วคราวเมื่อวันที่ 10 ธ.ค. ที่อ่าน `MiCS-6814` ตรงผ่าน `GPIO 32/35/13` โดยไม่ผ่าน `ADS1115`

---

## 3. วิธีการแก้ไขและเหตุผลทางวิทยาศาสตร์/วิศวกรรม
1. **การสอบเทียบ $R_{L,\text{eff}}$ รายแชนแนลโดยไม่ต้องดัดแปลงฮาร์ดแวร์บอร์ด `MQ`:**
   - จากข้อมูลวัดจริงบนบอร์ด แรงดันขา ADC ในอากาศสะอาดของ `MQ` ทั้ง 4 ตัวอยู่ที่ `576 – 1,455 counts` (`0.46V – 1.17V`) ซึ่งสูงพ้นเขต Dead-zone ล่างของ ESP32 SAR ADC (`~0.10V`) อย่างปลอดภัย และมีพื้นที่ไดนามิกเหลือถึง `3.00V` เมื่อความเข้มข้นก๊าซสูง จึงไม่ต้องบัดกรีเปลี่ยนตัวต้านทาน SMD บนบอร์ด `MQ`
   - อัปเดตสมการ $R_s = R_{L,\text{eff},i} \cdot \frac{5.0 - V_{\text{AOUT}}}{V_{\text{AOUT}}}$ ให้ดึงค่า $R_{L,\text{eff},i}$ เฉพาะตัวของแต่ละช่อง (`6060.61, 952.29, 943.03, 943.03 Ω`) ทำให้ตารางรายงานค่าความต้านทานสัมบูรณ์ในเล่มรายงานและไฟล์ Excel ตรงกับค่าทางฟิสิกส์จริง (เช่น ที่ `MQ-2 ADC = 718` คำนวณ $R_{s,\text{clean}} \approx 4.01\text{ k}\Omega$ สอดคล้องกับช่วง `3–30 kΩ` ใน Winsen Datasheet)
2. **การบังคับใช้ Sliding Freshness TTL `30 วินาที` (`isSensorCacheFresh`):**
   - ใช้การลบเลขจำนวนเต็มไม่คิดเครื่องหมาย `(nowMs - lastValidMs) <= 30000UL` (ปลอดภัยต่อการวนรอบ `millis()` ที่ 49.7 วัน) หากยังไม่เคยอ่านค่าจริงได้ตั้งแต่เปิดเครื่อง (`hasEverRead == false`) หรือไม่มีข้อมูลใหม่เกิน `30 วินาที` เฟิร์มแวร์จะส่ง `nullptr` (`JSON null`) ไปยัง `/api/ingest` เพื่อให้ Backend ตัดสถานะออนไลน์ของหัววัดนั้นและบันทึก `NULL` ตามความจริง

---

## 4. ผลกระทบต่อระบบและต่อชุดข้อมูลวิจัย
- ฟีเจอร์อัตราส่วน $-\ln(R_s / R_{\text{clean}})$ สำหรับโมเดล ML ไม่เกิดความไม่ต่อเนื่อง เพราะค่าคงที่ $R_{L,\text{eff},i}$ ตัดกันทั้งเศษและส่วน แต่ค่าความต้านทานสัมบูรณ์ $R_s$ (`Ω / kΩ`) ในตารางผลการทดลองที่ 1 และ 2 มีความแม่นยำตรงกับฮาร์ดแวร์จริงของ `BOX-001` ทุกช่อง
- ป้องกันข้อมูลเทียมจาก `DHT22` และ `CCS811` กรณีสายหลวมระหว่างการทดลอง 25 นาทีไม่ให้ปะปนในชุดข้อมูลวิจัยชุดใหม่ที่จะเริ่มเก็บ

---

## 5. การตรวจสอบ (Verification & QA Gate)
- **Firmware Host C++17 Unit Tests:** `120/120 assertions passed` (`0` warnings) รวมการทดสอบค่า `RL_eff` ทั้ง 4 ช่อง และ `isSensorCacheFresh` (รวมกรณี `millis()` wraparound)
- **Schematic Pin & Net Verification:** `generate_schematic.py --check` และ `generate_iec_circuit_diagram.py --check` ผ่าน 100%
- **Frontend Unit Tests / Lint / Build:** `27/27 tests passed`, `oxlint 0 errors`, `vite build` ผ่านสมบูรณ์
- **Backend Automated Tests:** `55/55 tests passed`

---

## 6. สถานะและงานค้าง (Next Steps)
- แฟลช `hardware/firmware/sensor_diag/sensor_diag.ino` ลงบอร์ด ESP32 เพื่อตรวจเช็กค่า `mV` และ `Rs (kΩ)` สดครบทั้ง 8 เซนเซอร์ตามเมนู `0`–`6` และ `a`
- เมื่อผ่านครบทุกช่อง ให้แฟลช `hardware/firmware/voc_esp32/voc_esp32.ino` (`v1.3.0`) แล้วเริ่มเก็บข้อมูลการทดลอง Multi-Dose ตาม `docs/testing/DUAL_CHAMBER_REGRESSION_SOP.md`
