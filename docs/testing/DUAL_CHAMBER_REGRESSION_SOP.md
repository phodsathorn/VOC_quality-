# 🧪 คู่มือปฏิบัติการทดลองระบบ 2 Chamber แบบหลายระดับความเข้มข้น และ Checklist ความพร้อมหน้าห้องแล็บ (Dual-Chamber Multi-Dose SOP & Pre-Flight Checklist)

> **เอกสารฉบับรวม (Consolidated SOP & Lab Checklist — อัปเดต 14 ธันวาคม 2569):**
> ยุบรวมเนื้อหาทั้งหมดจาก `DUAL_CHAMBER_REGRESSION_SOP.md` และ `PRE_EXPERIMENT_HANDOVER_CHECKLIST.md` เพื่อให้ผู้ทดลองเปิดคู่มือฉบับเดียวตรวจความพร้อมฮาร์ดแวร์ ระบบเว็บ อุปกรณ์ห้องแล็บ และดำเนินการทดลองตามมาตรฐานงานวิจัย **Multi-Output Concentration Regression** (`hw_rev = PROTO` และ `REVA`, Firmware `v1.3.0+`)

---

## 0. Checklist ตรวจสอบความพร้อมก่อนเริ่ม Run 1 (Pre-Experiment Handover & Sanity Check)

### 0.1 ระบบไฟเลี้ยง วงจร Pull-up และรีเลย์พัดลม 2 ตัว
- [ ] **แรงดันไฟเลี้ยงหลัก `5.0V` แยกราง (สำคัญที่สุด):**
  - **รางที่ 1 (Sensor Heater Rail `5.0V`):** จ่ายให้ `MQ-2, MQ-3, MQ-8, MQ-135`, `MiCS-6814 (VCC 5V)`, และ `PMS5003` (หรือ `SPS30` ในชุด `Rev A`) วัดด้วยมัลติมิเตอร์ต้องได้ **`4.9V – 5.2V`**
  - **รางที่ 2 (Actuator Rail `5.0V`):** จ่ายแยกให้พัดลม 2 ตัว (`IN2: GPIO 26`, `IN3: GPIO 4`) และบอร์ดรีเลย์ / `LR7843 MOSFET`
  - ⚠️ **ห้ามต่อไฟต้นทาง `5V` ผ่านโมดูลลดแรงดัน `LM2596` เด็ดขาด** เพราะจะเกิดแรงดันตกคร่อมเหลือ `~3.1–4.1V` ทำให้รีเลย์ไม่ดูดและฮีตเตอร์ร้อนไม่ถึงจุดทำงาน (ใช้ `LM2596` เฉพาะเมื่อไฟต้นทางเป็น `7.4V–12V` เท่านั้น)
  - **Common Star Ground:** เชื่อม `GND` ของแหล่งจ่ายทั้งสองชุด, `ESP32`, `ADS1115`, บอร์ดรีเลย์ และเซนเซอร์ทุกตัวถึงกันทั้งหมด
- [ ] **วงจร Pull-up ของ `MiCS-6814` (`CJMCU-6814`) เข้า `ADS1115` (`I2C2: SDA=32, SCL=13`):**
  - ถอดตัวแบ่งแรงดัน `10kΩ/15kΩ` เดิมออกจากช่อง `MiCS-6814` ทั้งหมด (คง `10kΩ/15kΩ` ไว้เฉพาะเซนเซอร์ `MQ` 4 ตัวที่เข้า `ADC1` ของ ESP32)
  - วัดค่าความต้านทานจริงนอกวงจรด้วยมัลติมิเตอร์โหมด $\Omega$ และจดบันทึกก่อนเสียบสาย:
    - `CO` (`RED` → `ADS1115 A0`): Metal Film 1% **`100 kΩ`** ดึงขึ้น `3.3V` + ตัวเก็บประจุเซรามิก `100 nF` ลง `GND`
    - `NO2` (`OX` → `ADS1115 A1`): Metal Film 1% **`10 kΩ`** ดึงขึ้น `3.3V` + ตัวเก็บประจุเซรามิก `100 nF` ลง `GND`
    - `NH3` (`NH3` → `ADS1115 A2`): Metal Film 1% **`100 kΩ`** ดึงขึ้น `3.3V` + ตัวเก็บประจุเซรามิก `100 nF` ลง `GND`
    - สายอ้างอิง $V_{\text{DD}}$ Ratiometric: พ่วงไฟ `3.3V` จุดเดียวกับหัวตัวต้านทาน Pull-up เข้าขา **`A3` ของ `ADS1115`** (`mics_vdd`)
- [ ] **พัดลม 2 ตัวและบอร์ดรีเลย์:**
  - ตอนเปิดไฟเลี้ยงบอร์ด ESP32 ครั้งแรก **พัดลมทั้ง 2 ตัวต้องดับสนิท (`OFF`)**
  - ต่อสายไฟบวกพัดลมผ่านขั้ว **`COM` และ `NO` (Normally Open)** เท่านั้น (ห้ามต่อ `NC`) และตรวจว่าไม่มีช่องรีเลย์ช็อตค้าง (ถอดสาย `IN` แล้ว LED ต้องดับ)
  - ทิศทางลม: **`IN3 (GPIO 4)`** = ดูดไอสารจากกล่องใส่สาร (`Chamber A`) เข้ากล่องเซนเซอร์ (`Chamber B`); **`IN2 (GPIO 26)`** = เป่าออกจากกล่องเซนเซอร์ทิ้งภายนอก; `IN1 (GPIO 25)` = พัดลมในกล่องใส่สาร **ถอดออกแล้ว** ต้องปลดสายเก่าออกจากรีเลย์ก่อนวางสารไวไฟ
- [ ] **การอุ่นหัวเซนเซอร์ (Warm-up / Conditioning):**
  - เซนเซอร์ใหม่ต้องผ่าน Burn-in `24–48 ชั่วโมง` ครั้งแรก และก่อนเริ่มเก็บข้อมูลแต่ละวันต้องอุ่นเครื่องในอากาศสะอาดอย่างน้อย **`30 นาที`** (ห้ามใช้มัลติมิเตอร์โหมด $\Omega$ จิ้มวัดขาเซนเซอร์ขณะมีไฟเลี้ยง)

### 0.2 ตารางตรวจสอบค่าปกติของเซนเซอร์ครบทั้ง 8 ตัวในอากาศสะอาด (Sanity Check)
ตรวจผ่านหน้าเว็บ `/data-collection` หรือ Serial Monitor (`115200 baud`) ว่าค่าอัปเดตสดทุก `~3 วินาที`:

| ลำดับ | เซนเซอร์ | พินเชื่อมต่อ (`PROTO`) | ช่วงค่าปกติในอากาศสะอาด (Pass) | อาการผิดปกติที่ต้องหยุดแก้ก่อนเริ่ม (Fail) |
|:---:|---|---|---|---|
| 1 | **MQ-3** (Alcohol) | `GPIO 36` (`ADC1`) | `150 – 1,200` ADC (นิ่ง, Spread $\le 150$) | ค้าง `0` หรือ `4095` → เช็กไฟ 5V และ Divider `10kΩ/15kΩ` |
| 2 | **MQ-135** (NH3/VOC) | `GPIO 39` (`ADC1`) | `150 – 1,200` ADC (นิ่ง) | ค้าง `0` หรือ `4095` → เช็กสาย `AOUT` และไฟ 5V |
| 3 | **MQ-2** (Smoke/LPG) | `GPIO 33` (`ADC1`) | `150 – 1,200` ADC (นิ่ง) | ค้าง `0` หรือ `4095` → เช็กสาย `AOUT` และไฟ 5V |
| 4 | **MQ-8** (H2/Solvent) | `GPIO 34` (`ADC1`) | `150 – 1,000` ADC (นิ่ง) | ค้าง `0` หรือ `4095` → เช็กสาย `AOUT` และไฟ 5V |
| 5 | **CCS811** (TVOC/eCO2) | `I2C1 (SDA=21, SCL=22)` | TVOC `0–50 ppb`, eCO2 `400–600 ppm` | ค้างไม่ขยับ → เช็กขา `nWAKE` ต่อลง `GND` และไฟ `3.3V` |
| 6 | **MiCS-6814 + ADS1115** | `I2C2 (SDA=32, SCL=13)` | `A0, A1, A2` อยู่ในช่วง **`300 – 3,100 mV`** และ `A3 (mics_vdd)` $\approx$ **`3,250 – 3,350 mV`** | `0 mV` หรือชนเท่ากับ `A3` ตลอด → เช็ก R Pull-up `100k/10k/100k`, ขา `ADDR=GND`, และไฟ 5V ฮีตเตอร์ |
| 7 | **PMS5003** (PM2.5/PM10) | `UART2 (RX=16, TX=17, SET=23)` | PM2.5 `0–35 µg/m³`, `PM10 >= PM2.5` | ขึ้น `-1` หรือ `FAULT` → เช็กการไขว้สาย `TX↔RX`, ขา `SET`, และไฟ 5V |
| 8 | **DHT22** (Temp/RH) | `GPIO 27` | Temp `20–35 °C`, RH `35–80 %RH` | `NaN` หรือค้างค่าเดิมตลอด → เช็กสาย DATA และ R Pull-up `4.7kΩ` ไป `3.3V` |

### 0.3 ตรวจสอบระบบเว็บและอุปกรณ์ห้องปฏิบัติการ
- [ ] หน้า `/devices` แสดง `BOX-001` ออนไลน์ (`ONLINE`) ด้วยเฟิร์มแวร์เวอร์ชัน **`1.3.0`** ขึ้นไป *(หากอัปโหลดบน macOS แล้วติด `Operation timed out` ให้คลิกขวาโฟลเดอร์ `Documents/Arduino` → `Keep Downloaded`)*
- [ ] ทดสอบกดปุ่มสั่งพัดลม 4 สเตจในหน้า `/data-collection` (โหมด `Active LOW` สำหรับบอร์ดรีเลย์ 5V) พัดลมจริงต้องหมุน/หยุดตรงตามสเตจภายใน `1–3 วินาที`
- [ ] ทดสอบกด **`Capture R0 Baseline`** แล้ว Refresh หน้าเว็บ ค่าตารางที่ 1 ต้องยังคงอยู่ และเคลียร์ Alert เก่าที่ค้างในหน้า `/alerts` ให้สะอาดก่อนเริ่ม
- [ ] **อุปกรณ์ตวงสารครบ:** ไมโครปิเปตต์ช่วง `2–30 µL` (แยกทิปต่อสาร **ห้ามใช้ปนกันเด็ดขาด** และ**ห้ามใช้หลอดหยด** เพราะ 1 หยด `~50 µL`), ช้อนตวงผงสี (ปริมาณต้องคำนวณก่อนใช้), แผ่นสำลีบริสุทธิ์ตัดขนาด `2×2 cm`, กระจกนาฬิกา (Watch Glass), แหนบสแตนเลส, และถุงซิปล็อกเก็บสำลีใช้แล้ว 2 ชั้น

---

## 1. สมการคำนวณความต้านทานจริงและค่าคาดหวังเชิงทฤษฎี

### 1.1 สมการแปลงสัญญาณเซนเซอร์เป็นความต้านทาน ($R_s$)
- **เซนเซอร์ `MQ-2, MQ-3, MQ-8, MQ-135` (ผ่านตัวแบ่งแรงดัน $10\text{ k}\Omega / 15\text{ k}\Omega$, $k = 0.6$, $R_{L,\text{eff}} = 10\text{k} \parallel 25\text{k} = 7,142.86\,\Omega$):**
  $$V_{\text{AOUT}} = \frac{V_{\text{ADC}}}{0.6}, \qquad R_s = 7142.86 \left(\frac{5.0 - V_{\text{AOUT}}}{V_{\text{AOUT}}}\right), \qquad \frac{R_s}{R_{\text{clean}}} = \frac{3.0 - V_{\text{ADC}}}{3.0 - V_{\text{ADC,clean}}} \cdot \frac{V_{\text{ADC,clean}}}{V_{\text{ADC}}}$$

- **เซนเซอร์ `MiCS-6814` (ผ่าน Pull-up $R_p$ เข้า `ADS1115` ที่ `GAIN_ONE` $\pm 4.096\text{ V}$, $R_{\text{in}} = 6.0\text{ M}\Omega$):**
  $$R_s = \frac{1}{\dfrac{V_{\text{DD,A3}} - V_s}{R_p \cdot V_s} - \dfrac{1}{6.0 \times 10^6}}$$

### 1.2 สมการคำนวณความเข้มข้นคาดหวังเชิงทฤษฎี ($C_{\text{expected}}$ — Ground Truth $\mathbf{y}$)
วัดปริมาตรสุทธิของระบบกล่องทดลอง $V_{\text{sys}}\,(\text{L})$ (= กว้าง $\times$ ยาว $\times$ สูง เป็นซม. $\div 1000$) เมื่อปิเปตต์สารปริมาตร $V_{\text{liq}}\,(\mu\text{L})$:
$$m_{\text{solute}}\,(\text{mg}) = V_{\text{liq}}\,(\mu\text{L}) \times \rho\,(\text{g/mL}) \times w$$
$$C_{\text{expected}}\,(\text{ppm}_v) = \frac{m_{\text{solute}}\,(\text{mg}) \times 0.082057 \times (T_{^\circ\text{C}} + 273.15) \times 1000}{M_w\,(\text{g/mol}) \times V_{\text{sys}}\,(\text{L})}$$

| ชนิดสารเคมี | สารอ้างอิง | $\rho$ ($\text{g/mL}$) | $w$ | $M_w$ ($\text{g/mol}$) | ระดับ `Low` | ระดับ `Medium` | ระดับ `High` |
|---|---|---|---|---|---|---|---|
| **Alcohol 70%** | Ethanol | $0.885$ | $0.70$ | $46.07$ | $10\,\mu\text{L}$ ($274\text{ ppm}^*$) | $20\,\mu\text{L}$ ($548\text{ ppm}^*$) | $30\,\mu\text{L}$ ($822\text{ ppm}^*$) |
| **Industrial Thinner** | Toluene-eq | $0.867$ | $1.00$ | $92.14$ | $5\,\mu\text{L}$ ($96\text{ ppm}^*$) | $10\,\mu\text{L}$ ($192\text{ ppm}^*$) | $15\,\mu\text{L}$ ($288\text{ ppm}^*$) |
| **Turpentine** | $\text{C}_{10}\text{H}_{16}$ | $0.860$ | $1.00$ | $136$ | $5\,\mu\text{L}$ ($64\text{ ppm}^*$) | $10\,\mu\text{L}$ ($129\text{ ppm}^*$) | $15\,\mu\text{L}$ ($193\text{ ppm}^*$) |
| **Ammonia 10%** | $\text{NH}_3$ | $0.960$ | $0.10$ | $17.03$ | $2.5\,\mu\text{L}$ ($29\text{ ppm}^*$) | $5\,\mu\text{L}$ ($57\text{ ppm}^*$) | $10\,\mu\text{L}$ ($115\text{ ppm}^*$) |
| **Powder Coating Dust** | PM2.5 / PM10 | — | — | — | ต้องคำนวณก่อนใช้ | ต้องคำนวณก่อนใช้ | ต้องคำนวณก่อนใช้ |

*(\*คำนวณที่ $V_{\text{sys}} = 12\text{ L}, T = 25\,^\circ\text{C}$ ถ้าระเหยหมดและกระจายทั่วระบบ — สคริปต์ `train_regression_benchmark.py` จะคำนวณตามค่า `chamber_volume_l` และ `temp` จริงของแต่ละ Session อัตโนมัติ)*

**ปริมาตรระบบ $V_{\text{sys}} \approx 12\text{ L}$ (วัด 2026-12-23):** Chamber 2 `~8.0 L` สุทธิ (`23 × 31 × 12 cm` = `8.56 L` หักอุปกรณ์ `~0.5 L` ซึ่งเป็นค่าประมาณ) + Chamber 1 `~3.4 L` (สูงด้านใน `11 cm`, ด้านกว้าง/ยาวอ่านจากรูป) + ท่อ `~0.5 L` (ยาว `11 cm`)

> ⚠️ **ปริมาณสูงสุดต่อ 1 Run (ห้ามเกิน): แอลกอฮอล์ 70% `30 µL`, ทินเนอร์ `15 µL`, น้ำมันสน `15 µL`, แอมโมเนีย 10% `10 µL`**
> - **ที่มา (สารไวไฟ):** ถ้าระเหยหมดใน Chamber 1 (`3.4 L`) เพียงกล่องเดียว จะได้ราว 9% ของ LEL: แอลกอฮอล์ `~2,903 ppm` (LEL `33,000`), ทินเนอร์คิดเป็นโทลูอีน `~1,016 ppm` (LEL `11,000`), น้ำมันสน `~683 ppm` (LEL `8,000`)
> - **ที่มา (แอมโมเนีย):** จำกัดด้วยความเป็นพิษ (IDLH `300 ppm`) ที่ `10 µL` ค่าเฉลี่ยทั้งระบบ `~115 ppm` แต่ถ้าไออยู่ใน Chamber 1 อย่างเดียวจะ `~406 ppm` **ซึ่งเกิน IDLH** จึงห้ามเปิดฝาหรือสูดดมก่อน Purge เสร็จ และต้องต่อปลายลมออกนอกห้องหรือเข้าตู้ดูดควัน
> - **ไอใกล้สำลีเข้มข้นกว่าค่าเฉลี่ยเสมอ** เพดานนี้จึงไม่ได้รับรองว่าปลอดภัย ห้ามมีประกายไฟหรือขั้วไฟเปิดใกล้ Chamber 1
> - **ห้ามใช้หลอดหยด** เพราะ 1 หยด `~50 µL` เกินเพดานของทุกสาร ให้ใช้ไมโครปิเปตต์เท่านั้น
> - ทินเนอร์จริงเป็นสารผสม ให้เทียบ LEL และพิษกับ SDS ของยี่ห้อที่ใช้ก่อน
> - **สารที่ไม่มีเพดานข้างต้น สารผสม และสีฝุ่น: ต้องคำนวณก่อนใช้** ห้ามใช้ปริมาณจากเอกสารรุ่นเก่า

---

## 2. ขั้นตอนการทดลองมาตรฐานต่อ 1 Run (25-Minute Dynamic Dual-Chamber Protocol)

เรียงลำดับจากสารที่ตกค้างน้อยไปมาก (เช่น `Ambient → Powder Dust → Alcohol → Thinner → Ammonia → Mixtures`) ทำซ้ำครบ **16 สภาวะ** (อากาศสะอาด + สารเดี่ยว 4 ชนิด $\times$ 3 ระดับความเข้มข้น + สารผสม 3 คู่: `Dust+Thinner`, `Thinner+Alcohol`, `Alcohol+Ammonia`) อย่างน้อย **3 Sessions ต่างช่วงเวลา/วัน** เพื่อให้ประเมินผลด้วย `GroupKFold / Leave-One-Session-Out CV` ได้โดยไม่มี Data Leakage:

1. **นาทีที่ `00:00 – 03:00` (`1_BASELINE` — พัดลมปิดทั้ง 2 ตัว):**
   - กด `Capture R0 Baseline` บันทึกค่า $R_{\text{clean}}$ และ $V_0$ ของรอบนั้น
2. **นาทีที่ `03:00 – 03:30` (Dosing in `Chamber A`):**
   - ใช้ไมโครปิเปตต์หยดสารตามปริมาตรที่กำหนดลงบนแผ่นสำลี $2\times 2\text{ cm}$ บนกระจกนาฬิกาใน `Chamber A` แล้วปิดฝาสนิททันที *(กรณีสารผสม ให้หยดแยกสำลีคนละแผ่นวางห่างกัน ห้ามผสมของเหลวเข้าด้วยกันโดยตรง และต้องคำนวณปริมาณก่อนใช้ เพราะเพดานในข้อ 1.2 เป็นของสารเดี่ยว)*
3. **นาทีที่ `03:30 – 10:00` (`2_EXPOSURE` — เปิดพัดลมดูดเข้า `IN3`):**
   - กดเริ่มบันทึก Session บนหน้า `/data-collection` (ระบุชนิดสาร ปริมาตร $\mu\text{L}$ และขนาดกล่อง $\text{L}$)
   - บันทึกเวลาเดินทางข้ามกล่อง ($\Delta t_{\text{lag}}$), เวลาตอบสนอง $t_{90}$, และค่า Steady-State Peak
4. **นาทีที่ `10:00 – 22:00` (`3_PURGE` — เปิดพัดลมทั้ง 2 ตัว `IN2 + IN3` 100%):**
   - นำสำลีออกจาก `Chamber A` ใส่ถุงซิปล็อก 2 ชั้นปิดมิดชิด ดูดอากาศสะอาดไล่สารตกค้าง และจับเวลาคืนตัว $t_{10,\text{measured}}$ เพื่อเทียบกับค่าทฤษฎี $t_{10,\text{expected}} = 2.303 (V_B / Q)$
5. **นาทีที่ `22:00 – 25:00` (`4_GATE_CHECK` — ปิดพัดลมและตรวจเกต $\pm 5\%$):**
   - ตรวจตารางที่ 4 ว่าเซนเซอร์ทุกตัวกลับเข้าช่วง Baseline $\pm 5\%$ (`TVOC < 50 ppb`, `PM2.5 < 15 µg/m³`) หากยังไม่ผ่านให้เปิดพัดลม Purge ต่อครั้งละ 3 นาทีจนกว่าจะขึ้น `PASS` ก่อนเริ่ม Run ถัดไป

---

## 3. การรันเปรียบเทียบโมเดล Multi-Output Regression และสร้างไฟล์ TinyML สำหรับ ESP32

เมื่อเก็บข้อมูลครบ $\ge 3$ Sessions แล้ว ดาวน์โหลดชุดข้อมูล CSV และรันสคริปต์วิจัย:

```bash
cd vocs-website/ml
python3 train_regression_benchmark.py path/to/exported_training_data.csv --hw-rev PROTO --chamber-l 20.0 --out-dir ./artifacts_proto
```

สคริปต์จะสร้าง:
- *(หมายเหตุ: `--chamber-l 20.0` เป็นค่าสำรองของชุดนำร่อง 2026-12-18 ซึ่งใช้กล่องคนละชุด ข้อมูลจากกล่องปัจจุบันต้องบันทึก `chamber_volume_l = 12` ในแต่ละ Session)*
- `regression_benchmark_report.json`: ตารางเปรียบเทียบค่า $R^2$, $\text{RMSE}$, $\text{MAE}$, $\text{LOD}_{3\sigma}$, และ $\text{Presence F1}$ ของทั้ง 4 โมเดล (`Random Forest`, `PCA+SVR`, `Float32 MLP`, `TinyML Int8 MLP`) พร้อมค่าความคลาดเคลื่อน Parity ระหว่าง `Float32` กับ `Int8`
- `voc_tinyml_int8_model.h`: ไฟล์ C++17 Header แบบ Zero-Dependency พร้อม `#include` ลงในเฟิร์มแวร์ `ESP32-WROOM-32` หรือ `ESP32-S3` ทันที

---

## 4. เอกสารอ้างอิงมาตรฐาน IEEE Xplore สำหรับการออกแบบวงจรปรับสภาพสัญญาณ `MiCS-6814` และ `ADS1115`

1. M. Grassi, P. Malcovati, and A. Baschirotto, "A 160 dB Equivalent Dynamic Range Auto-Scaling Interface for Resistive Gas Sensors Arrays," *IEEE Journal of Solid-State Circuits*, vol. 42, no. 3, pp. 518–528, Mar. 2007, doi: [`10.1109/JSSC.2006.891008`](https://doi.org/10.1109/JSSC.2006.891008).
2. M. Grassi, P. Malcovati, and A. Baschirotto, "A 141-dB Dynamic Range CMOS Gas-Sensor Interface Circuit Without Calibration With 16-Bit Digital Output Word," *IEEE Journal of Solid-State Circuits*, vol. 42, no. 7, pp. 1543–1554, Jul. 2007, doi: [`10.1109/JSSC.2007.899101`](https://doi.org/10.1109/JSSC.2007.899101).
3. X. Zhou, Y. Wang, J. Wang, Z. Xie, X. Wu, N. Han, and Y. Chen, "Amplifying the Signal of Metal Oxide Gas Sensors for Low Concentration Gas Detection," *IEEE Sensors Journal*, vol. 17, no. 9, pp. 2841–2847, May 2017, doi: [`10.1109/JSEN.2017.2678985`](https://doi.org/10.1109/JSEN.2017.2678985).
4. A. Depari, A. Flammini, and E. Sisinni, "Measurement of Resistance and Capacitance of MOX Sensors With High Sampling Rate," *IEEE Transactions on Instrumentation and Measurement*, vol. 61, no. 9, pp. 2483–2491, Sep. 2012, doi: [`10.1109/TIM.2012.2192335`](https://doi.org/10.1109/TIM.2012.2192335).
5. J. Wang, L. Parra, R. Lacuesta, J. Lloret, and P. Lorenz, "Wearable Low-Cost and Low-Energy Consumption Gas Sensor With Machine Learning to Recognize Outdoor Areas," *IEEE Sensors Journal*, vol. 24, no. 19, pp. 31135–31147, Oct. 2024, doi: [`10.1109/JSEN.2024.3442874`](https://doi.org/10.1109/JSEN.2024.3442874).
6. R. Purbakawaca, H. Alatas, A. S. Yuwono, and I. D. M. Subrata, "Ambient Air Monitoring System With Adaptive Performance Stability," *IEEE Access*, vol. 10, pp. 120086–120105, 2022, doi: [`10.1109/ACCESS.2022.3222329`](https://doi.org/10.1109/ACCESS.2022.3222329).
7. Y. Liu, C. Zhao, J. Lin, H. Gong, and F. Wang, "Classification and Concentration Prediction of VOC Gases Based on Sensor Array with Machine Learning Algorithms," in *Proc. IEEE NEMS*, Sep. 2020, pp. 295–300, doi: [`10.1109/NEMS50311.2020.9265606`](https://doi.org/10.1109/NEMS50311.2020.9265606).
8. W. Zhang, L. Wang, J. Chen, X. Bi, C. Chen, J. Zhang, and V. Hans, "A Novel Gas Recognition and Concentration Estimation Model for an Artificial Olfactory System With a Gas Sensor Array," *IEEE Sensors Journal*, vol. 21, no. 17, pp. 18459–18468, Sep. 2021, doi: [`10.1109/JSEN.2021.3091582`](https://doi.org/10.1109/JSEN.2021.3091582).
9. L. Xu, L. Yao, Y. Wang, and X. Gao, "Hybrid Gas Sensor Array to Identify and Quantify Low-Concentration VOCs Mixtures Commonly Found in Chemical Industrial Parks," *IEEE Sensors Journal*, vol. 22, no. 13, pp. 13434–13441, Jul. 2022, doi: [`10.1109/JSEN.2022.3176049`](https://doi.org/10.1109/JSEN.2022.3176049).
10. L. Zhang and D. Zhang, "Domain Adaptation Extreme Learning Machines for Drift Compensation in E-Nose Systems," *IEEE Transactions on Instrumentation and Measurement*, vol. 64, no. 7, pp. 1790–1801, Jul. 2015, doi: [`10.1109/TIM.2014.2367775`](https://doi.org/10.1109/TIM.2014.2367775).
11. S. Zhang et al., "A Universal Calibration Method for Electronic Nose Based on Projection on to Convex Sets," *IEEE Transactions on Instrumentation and Measurement*, vol. 70, pp. 1–12, 2021, doi: [`10.1109/TIM.2021.3120149`](https://doi.org/10.1109/TIM.2021.3120149).

---

## 5. แผนการทดลองซ้ำหลายวันสำหรับงานวิจัย Regression ช่วงเวลา `14:00 น. เป็นต้นไป` (5-Day Randomized Complete Block & Latin-Square Schedule — อัปเดต 17 ธ.ค. 2569)

### 5.1 แนวคิดการออกแบบโมเดล Regression และหลักฐานงานวิจัยรองรับ
1. **ห้ามใช้ Single-Scalar Regressor ตัวเดียวทำนายค่า `ppm` รวมทุกสาร:** เนื่องจากความไว ($\Delta R_s / R_0$) ของเซนเซอร์ MOX ต่อความเข้มข้น `100 ppm` ของแต่ละสารต่างกันหลายเท่าตามกฎ Power-Law ของ Clifford–Tuma จึงต้องเปรียบเทียบ 2 สถาปัตยกรรมมาตรฐานตามงานวิจัย IEEE:
   - **สถาปัตยกรรมที่ 1 — Two-Stage Hierarchical (`Classifier → Compound-Specific Regressor`):** จำแนกชนิดสาร $k^*$ ก่อน แล้วส่งเข้า Regressor เฉพาะของสาร $k^*$ เพื่อคำนวณ $\hat{C}_{k^*}\,(\text{ppm})$ (*W. Zhang et al., IEEE Sensors J. 2021* `[8]`; *Liu et al., IEEE NEMS 2020* `[7]`)
   - **สถาปัตยกรรมที่ 2 — Multi-Output Concentration Vector Regressor ($\hat{\mathbf{y}} \in \mathbb{R}^K$):** ทำนายความเข้มข้นของทุกสารพร้อมกัน `[C_1, C_2, ..., C_K]` (สารที่ไม่มีในอากาศมีค่าเป้าหมาย `0 ppm`) รองรับทั้งสารเดี่ยวและสารผสม (*Xu et al., IEEE Sensors J. 2022* `[9]`)
2. **การทำให้กราฟเป็นเส้นตรงด้วยฟีเจอร์ Log-Ratio (ตัด Baseline Drift รายวัน):**
   - แปลงสัญญาณเซนเซอร์เป็น $x_i = -\ln(R_{s,i} / R_{\text{clean},i})$ (เทียบกับ $R_{\text{clean}}$ ที่กดวัดใน Stage 1 ของรอบนั้น) และแปลงค่าเป้าหมายเป็น $y_k = \log_{10}(1 + C_{\text{expected},k})$ ทำให้ความสัมพันธ์แบบยกกำลัง ($\frac{R_s}{R_0} \approx A \cdot C^{-\beta}$) กลายเป็นเชิงเส้น ลดผลกระทบจาก Baseline เลื่อนไหลข้ามวัน (*L. Zhang & D. Zhang, IEEE TIM 2015* `[10]`; *S. Zhang et al., IEEE TIM 2021* `[11]`)

### 5.2 การประเมินความเหมาะสมของ "ทำครบทุกสารใน 1 วัน" และจำนวนวันที่เหมาะสม
- **การทำครบทุกสารใน 1 วัน (1 วัน = 1 Complete Block):** **เหมาะสมมากในเชิงสถิติ (Randomized Complete Block Design — RCBD)** เพราะทำให้ทุกสารได้เจอสภาวะอากาศประจำวันเดียวกัน **แต่ต้องปฏิบัติตามกฎ 3 ข้ออย่างเคร่งครัด:**
  1. **คุมจำนวนรอบต่อวันให้จบภายใน `5–5.5 ชั่วโมง` (`14:00 – 19:15 น.`):** ใช้ชุด **6 สารหลักตัวแทน 6 หมู่ฟังก์ชัน** $\times$ **3 ระดับความเข้มข้น (`Low`, `Medium`, `High`)** + `1 Clean Air` = **19 Runs/วัน** (ใช้โปรโตคอลอัตโนมัติบนหน้าเว็บ `12 นาที/Run` + พักเปลี่ยนสำลี `2 นาที` = `14 นาที/Run`) เพื่อไม่ให้เซนเซอร์เกิดอาการล้า/อิ่มตัว (Sensor Poisoning) ในช่วงดึก *(หากต้องการขยายเป็น 8–10 สาร ให้แบ่งเป็น **Split-Block วันคี่กลุ่ม A (4–5 สาร) / วันคู่กลุ่ม B (4–5 สาร)** ทำกลุ่มละ 5 ซ้ำแทนการอัด 30 Runs ในวันเดียว)*
  2. **หมุนลำดับสารแต่ละวันแบบ Balanced Latin Square (ห้ามเรียงลำดับเดิมซ้ำทุกวัน):** ช่วง `14:00 – 19:15 น.` อุณหภูมิห้องจะลดลงตามธรรมชาติจากช่วงบ่ายแก่ (~33–35 °C) สู่ช่วงค่ำ (~27–29 °C) และความชื้นสัมพัทธ์สูงขึ้น หากเรียงสารเดิมเวลาเดิมทุกวัน โมเดลจะจำค่าอุณหภูมิ/เวลาแทนกลิ่นก๊าซ (Diurnal Confounding) การหมุนลำดับสารทำให้ทุกสารกระจายครบทุกช่วงเวลาบ่าย–ค่ำอย่างเท่าเทียม
  3. **ภายในสารชนิดเดียวกันต้องไล่ `Low → Medium → High` เสมอ:** ป้องกันไอสารความเข้มข้นสูงค้างผนังท่อแล้วไปปนเปื้อนรอบความเข้มข้นต่ำ (Carry-over / Memory Effect) และสำหรับ `AMMONIA` หรือ `THINNER` รอบ `High` ให้ขยายเวลา Purge จนกว่าค่าจะกลับเข้าเกต Baseline $\pm 5\%$ (`TVOC < 50 ppb`) ก่อนเริ่มสารตัวถัดไป
- **จำนวนวันที่เหมาะสมที่สุด:** **`5 วันทำการอิสระ (5 Independent Days)`** (แนะนำให้มีช่วงวันหยุดคั่นอย่างน้อย 1 ช่วง เช่น `พฤหัส–ศุกร์–เสาร์–จันทร์–อังคาร` เพื่อทดสอบทั้ง **Day-to-Day Repeatability** และ **48-Hour Idle Drift**) ได้ข้อมูลรวม $5 \times 19 = \mathbf{95 \text{ Sessions}}$ ($\sim 9,500\text{–}11,400$ เฟรมคุณภาพสูง) เพียงพอสำหรับการประเมินแบบ **5-Fold Leave-One-Day-Out Cross-Validation (LODOCV)** (เทรน 4 วัน ทดสอบบนวันที่โมเดลไม่เคยเห็นเลยทั้งวัน วนครบ 5 รอบ)

### 5.3 ชุดสาร VOC มาตรฐาน 6 ชนิด $\times$ 3 ระดับความเข้มข้น (ใช้เพดานปริมาณตามข้อ 1.2)

| รหัสสาร | ชื่อสารเคมี (ความบริสุทธิ์) | สูตร / หมู่ฟังก์ชัน | $\rho$ ($\text{g/mL}$) | $M_w$ ($\text{g/mol}$) | ปริมาตรหยด `Low` / `Med` / `High` | ช่วงความเข้มข้นโดยประมาณ (ที่ระบบ $12\text{ L}, 25\,^\circ\text{C}$) |
|---|---|---|---:|---:|---|---|
| **C1: `ETHANOL`** | เอทานอล 70% *(95% ต้องคำนวณก่อนใช้)* | $\text{C}_2\text{H}_5\text{OH}$ (Primary Alcohol) | 0.885 | 46.07 | `10` / `20` / `30 µL` | `~274` / `~548` / `~822 ppm` |
| **C2: `ISOPROPANOL`** | IPA ล้างแผงวงจร 99% | $\text{C}_3\text{H}_8\text{O}$ (Secondary Alcohol) | 0.786 | 60.10 | ต้องคำนวณก่อนใช้ | — |
| **C3: `ACETONE`** | อะซิโตนบริสุทธิ์ 99–100% | $\text{C}_3\text{H}_6\text{O}$ (Ketone) | 0.784 | 58.08 | ต้องคำนวณก่อนใช้ | — |
| **C4: `ETHYL_ACETATE`** | เอทิลอะซิเตต (Non-Acetone Remover) | $\text{C}_4\text{H}_8\text{O}_2$ (Ester) | 0.902 | 88.11 | ต้องคำนวณก่อนใช้ | — |
| **C5: `ACETIC_ACID`** | น้ำส้มสายชูกลั่น 5% | $\text{CH}_3\text{COOH}$ (Carboxylic Acid) | 1.005 | 60.05 | ต้องคำนวณก่อนใช้ | — |
| **C6: `AMMONIA`** *(หรือ `THINNER`)* | แอมโมเนีย 10% *(หรือ ทินเนอร์ AAA)* | $\text{NH}_3$ *(หรือ Toluene-eq)* | 0.960 | 17.03 | แอมโมเนีย `2.5` / `5` / `10 µL` *(ทินเนอร์ `5` / `10` / `15 µL`)* | แอมโมเนีย `~29` / `~57` / `~115 ppm` *(ทินเนอร์ `~96` / `~192` / `~288 ppm`)* |

*(ค่า ppm คำนวณที่ปริมาตรรวม `12 L` ถ้าระเหยหมดและกระจายทั่วระบบ ไอใกล้สำลีเข้มข้นกว่าค่าเฉลี่ย สารที่ระบุว่า "ต้องคำนวณก่อนใช้" ต้องเทียบ LEL และขีดจำกัดความเป็นพิษจาก SDS โดยคิดว่าระเหยหมดใน Chamber 1 (`3.4 L`) ก่อนกำหนดปริมาณ จึงยังรันแผน 6 สารในข้อ 5.4–5.5 ไม่ได้จนกว่าจะคำนวณครบ)*

### 5.4 ตารางเวลาปฏิบัติการจริงรายวัน ช่วงเวลา `14:00 – 19:15 น.` (ใช้ปุ่ม `Auto-Test Protocol` ตั้งเวลา `60s / 150s / 150s / 240s` = `10 นาที/Run` + พักตรวจ Gate `4 นาที`)

| เวลา (น.) | กิจกรรม / รอบการทดลอง | รายละเอียดการปฏิบัติบนหน้า `/data-collection` |
|---|---|---|
| **`14:00 – 14:30`** | **Warm-up & Sanity Check (30 นาที)** | เปิดไฟเลี้ยง `BOX-001` อุ่นหัวเซนเซอร์ในอากาศสะอาด 30 นาที ตรวจค่าทั้ง 8 เซนเซอร์ตามตาราง 0.2 และเปิด Purge ไล่อากาศค้าง 2 นาทีช่วงท้าย |
| **`14:30 – 14:42`** | **Run 0: `CLEAN_AIR` (`0 ppm`)** | รัน `Auto-Test Protocol` โดยไม่ใส่สารใน Chamber 1 เพื่อเก็บข้อมูลคลาส `0 ppm` ประจำวันและล็อกค่า $R_0$ ต้นวัน |
| **`14:45 – 15:27`** | **บล็อกสารลำดับที่ 1 (`Low → Med → High`)** | ทำ 3 Runs ต่อเนื่อง (`14:45`, `15:00`, `15:15`) เปลี่ยนสำลีแผ่นใหม่ทุกรอบ และนำสำลีเก่าใส่ถุงซิปล็อก 2 ชั้นทันทีเมื่อเข้า Stage 4 (Purge) |
| **`15:30 – 16:12`** | **บล็อกสารลำดับที่ 2 (`Low → Med → High`)** | ทำ 3 Runs (`15:30`, `15:45`, `16:00`) — ตรวจว่า `TVOC < 50 ppb` และค่าเซนเซอร์กลับเข้า $\pm 5\%$ ของ Baseline ก่อนเริ่ม |
| **`16:15 – 16:57`** | **บล็อกสารลำดับที่ 3 (`Low → Med → High`)** | ทำ 3 Runs (`16:15`, `16:30`, `16:45`) |
| **`16:57 – 17:15`** | **พักเบรกกลางวัน & Deep Purge (18 นาที)** | เปิดฝา Chamber 1 เช็ดกระจกนาฬิกาด้วยกระดาษสะอาด เปิดพัดลม Purge ทั้ง 2 ตัวระบายอากาศ 10 นาที แล้วปิดพักให้ฮีตเตอร์สมดุล |
| **`17:15 – 17:57`** | **บล็อกสารลำดับที่ 4 (`Low → Med → High`)** | ทำ 3 Runs (`17:15`, `17:30`, `17:45`) |
| **`18:00 – 18:42`** | **บล็อกสารลำดับที่ 5 (`Low → Med → High`)** | ทำ 3 Runs (`18:00`, `18:15`, `18:30`) |
| **`18:45 – 19:27`** | **บล็อกสารลำดับที่ 6 (`Low → Med → High`)** | ทำ 3 Runs (`18:45`, `19:00`, `19:15`) + เปิด Deep Purge ทิ้งท้าย 5 นาทีหลังจบรอบสุดท้าย และ Export CSV สำรองข้อมูลประจำวัน |

### 5.5 ตารางหมุนลำดับสาร 5 วัน (5-Day Balanced Rotation Matrix — ตัดอคติอุณหภูมิบ่าย/ค่ำ)

| วันทดลอง | บล็อก 1 (`14:45`) | บล็อก 2 (`15:30`) | บล็อก 3 (`16:15`) | บล็อก 4 (`17:15`) | บล็อก 5 (`18:00`) | บล็อก 6 (`18:45`) |
|---|---|---|---|---|---|---|
| **Day 1** | `C1: ETHANOL` | `C2: ISOPROPANOL` | `C3: ACETONE` | `C4: ETHYL_ACETATE` | `C5: ACETIC_ACID` | `C6: AMMONIA` |
| **Day 2** | `C2: ISOPROPANOL` | `C4: ETHYL_ACETATE` | `C1: ETHANOL` | `C5: ACETIC_ACID` | `C3: ACETONE` | `C6: AMMONIA` |
| **Day 3** | `C3: ACETONE` | `C5: ACETIC_ACID` | `C4: ETHYL_ACETATE` | `C1: ETHANOL` | `C2: ISOPROPANOL` | `C6: AMMONIA` |
| **Day 4** | `C4: ETHYL_ACETATE` | `C3: ACETONE` | `C5: ACETIC_ACID` | `C2: ISOPROPANOL` | `C1: ETHANOL` | `C6: AMMONIA` |
| **Day 5** | `C5: ACETIC_ACID` | `C1: ETHANOL` | `C2: ISOPROPANOL` | `C3: ACETONE` | `C4: ETHYL_ACETATE` | `C6: AMMONIA` |

> **เหตุผลทางวิศวกรรมที่วาง `C6: AMMONIA` (หรือ `THINNER` เข้มข้นสูง) ไว้บล็อกที่ 6 ท้ายวันเสมอ (หรือตามด้วย Deep Purge 15 นาที):** แอมโมเนียและสารอะโรมาติกหนักมีพลังงานยึดเกาะบนผิว $\text{SnO}_2$ สูงกว่าแอลกอฮอล์/คีโตน การวางไว้บล็อกสุดท้ายของวันช่วยป้องกัน Cross-Contamination ไปยังสารเบาตัวอื่น ขณะที่สาร `C1–C5` หมุนครบทุกช่วงเวลาบ่ายถึงค่ำตามหลัก Latin Square 100% *(และใน Day 3 หรือ Day 5 สามารถสลับ `C6` ขึ้นมาอยู่บล็อกที่ 3 ก่อนช่วงพัก Deep Purge `16:57–17:15` จำนวน 1–2 วัน เพื่อตรวจสอบว่า `C6` ไม่มีอคติช่วงเวลาเช่นกัน)*
