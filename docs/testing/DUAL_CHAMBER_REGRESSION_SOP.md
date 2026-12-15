# 🧪 คู่มือปฏิบัติการทดลองระบบ 2 Chamber แบบหลายระดับความเข้มข้น และ Checklist ความพร้อมหน้าห้องแล็บ (Dual-Chamber Multi-Dose SOP & Pre-Flight Checklist)

> **เอกสารฉบับรวม (Consolidated SOP & Lab Checklist — อัปเดต 14 ธันวาคม 2569):**
> ยุบรวมเนื้อหาทั้งหมดจาก `DUAL_CHAMBER_REGRESSION_SOP.md` และ `PRE_EXPERIMENT_HANDOVER_CHECKLIST.md` เพื่อให้ผู้ทดลองเปิดคู่มือฉบับเดียวตรวจความพร้อมฮาร์ดแวร์ ระบบเว็บ อุปกรณ์ห้องแล็บ และดำเนินการทดลองตามมาตรฐานงานวิจัย **Multi-Output Concentration Regression** (`hw_rev = PROTO` และ `REVA`, Firmware `v1.3.0+`)

---

## 0. Checklist ตรวจสอบความพร้อมก่อนเริ่ม Run 1 (Pre-Experiment Handover & Sanity Check)

### 0.1 ระบบไฟเลี้ยง วงจร Pull-up และรีเลย์พัดลม 3 ตัว
- [ ] **แรงดันไฟเลี้ยงหลัก `5.0V` แยกราง (สำคัญที่สุด):**
  - **รางที่ 1 (Sensor Heater Rail `5.0V`):** จ่ายให้ `MQ-2, MQ-3, MQ-8, MQ-135`, `MiCS-6814 (VCC 5V)`, และ `PMS5003` (หรือ `SPS30` ในชุด `Rev A`) วัดด้วยมัลติมิเตอร์ต้องได้ **`4.9V – 5.2V`**
  - **รางที่ 2 (Actuator Rail `5.0V`):** จ่ายแยกให้พัดลม 3 ตัว (`IN1: GPIO 25`, `IN2: GPIO 26`, `IN3: GPIO 4`) และบอร์ดรีเลย์ / `LR7843 MOSFET`
  - ⚠️ **ห้ามต่อไฟต้นทาง `5V` ผ่านโมดูลลดแรงดัน `LM2596` เด็ดขาด** เพราะจะเกิดแรงดันตกคร่อมเหลือ `~3.1–4.1V` ทำให้รีเลย์ไม่ดูดและฮีตเตอร์ร้อนไม่ถึงจุดทำงาน (ใช้ `LM2596` เฉพาะเมื่อไฟต้นทางเป็น `7.4V–12V` เท่านั้น)
  - **Common Star Ground:** เชื่อม `GND` ของแหล่งจ่ายทั้งสองชุด, `ESP32`, `ADS1115`, บอร์ดรีเลย์ และเซนเซอร์ทุกตัวถึงกันทั้งหมด
- [ ] **วงจร Pull-up ของ `MiCS-6814` (`CJMCU-6814`) เข้า `ADS1115` (`I2C2: SDA=32, SCL=13`):**
  - ถอดตัวแบ่งแรงดัน `10kΩ/15kΩ` เดิมออกจากช่อง `MiCS-6814` ทั้งหมด (คง `10kΩ/15kΩ` ไว้เฉพาะเซนเซอร์ `MQ` 4 ตัวที่เข้า `ADC1` ของ ESP32)
  - วัดค่าความต้านทานจริงนอกวงจรด้วยมัลติมิเตอร์โหมด $\Omega$ และจดบันทึกก่อนเสียบสาย:
    - `CO` (`RED` → `ADS1115 A0`): Metal Film 1% **`100 kΩ`** ดึงขึ้น `3.3V` + ตัวเก็บประจุเซรามิก `100 nF` ลง `GND`
    - `NO2` (`OX` → `ADS1115 A1`): Metal Film 1% **`10 kΩ`** ดึงขึ้น `3.3V` + ตัวเก็บประจุเซรามิก `100 nF` ลง `GND`
    - `NH3` (`NH3` → `ADS1115 A2`): Metal Film 1% **`100 kΩ`** ดึงขึ้น `3.3V` + ตัวเก็บประจุเซรามิก `100 nF` ลง `GND`
    - สายอ้างอิง $V_{\text{DD}}$ Ratiometric: พ่วงไฟ `3.3V` จุดเดียวกับหัวตัวต้านทาน Pull-up เข้าขา **`A3` ของ `ADS1115`** (`mics_vdd`)
- [ ] **พัดลม 3 ตัวและบอร์ดรีเลย์:**
  - ตอนเปิดไฟเลี้ยงบอร์ด ESP32 ครั้งแรก **พัดลมทั้ง 3 ตัวต้องดับสนิท (`OFF`)**
  - ต่อสายไฟบวกพัดลมผ่านขั้ว **`COM` และ `NO` (Normally Open)** เท่านั้น (ห้ามต่อ `NC`) และตรวจว่าไม่มีช่องรีเลย์ช็อตค้าง (ถอดสาย `IN` แล้ว LED ต้องดับ)
  - ทิศทางลม: **`IN1 (GPIO 25)`** = ดูดไอสารจากกล่องใส่สาร (`Chamber A`) เข้ากล่องเซนเซอร์ (`Chamber B`); **`IN2 (GPIO 26)`** = ดูดระบายออกจากกล่องเซนเซอร์ทิ้งภายนอก; **`IN3 (GPIO 4)`** = พัดลมหมุนเวียน/ช่วยไล่อากาศในกล่องใส่สาร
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
- [ ] **อุปกรณ์ตวงสารครบ:** ไมโครปิเปตต์ (หรือหลอดหยดสเกลละเอียด แยกหลอดต่อสาร **ห้ามใช้ปนกันเด็ดขาด**), ช้อนตวงผงสี `0.15–0.50 g`, แผ่นสำลีบริสุทธิ์ตัดขนาด `2×2 cm`, กระจกนาฬิกา (Watch Glass), แหนบสแตนเลส, และถุงซิปล็อกเก็บสำลีใช้แล้ว 2 ชั้น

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
| **Alcohol 70%** | Ethanol | $0.885$ | $0.70$ | $46.07$ | $20\,\mu\text{L}$ ($330\text{ ppm}^*$) | $50\,\mu\text{L}$ ($824\text{ ppm}^*$) | $100\,\mu\text{L}$ ($1648\text{ ppm}^*$) |
| **Industrial Thinner** | Toluene-eq | $0.867$ | $1.00$ | $92.14$ | $10\,\mu\text{L}$ ($115\text{ ppm}^*$) | $25\,\mu\text{L}$ ($288\text{ ppm}^*$) | $50\,\mu\text{L}$ ($575\text{ ppm}^*$) |
| **Ammonia 10%** | $\text{NH}_3$ | $0.960$ | $0.10$ | $17.03$ | $10\,\mu\text{L}$ ($69\text{ ppm}^*$) | $25\,\mu\text{L}$ ($172\text{ ppm}^*$) | $50\,\mu\text{L}$ ($345\text{ ppm}^*$) |
| **Powder Coating Dust** | PM2.5 / PM10 | — | — | — | $0.15\text{ g}$ | $0.30\text{ g}$ | $0.50\text{ g}$ |

*(\*ค่าตัวอย่างคำนวณที่ $V_{\text{sys}} = 20.0\text{ L}, T = 25\,^\circ\text{C}$ — สคริปต์ `train_regression_benchmark.py` จะคำนวณตามค่า `chamber_volume_l` และ `temp` จริงของแต่ละ Session อัตโนมัติ)*

---

## 2. ขั้นตอนการทดลองมาตรฐานต่อ 1 Run (25-Minute Dynamic Dual-Chamber Protocol)

เรียงลำดับจากสารที่ตกค้างน้อยไปมาก (เช่น `Ambient → Powder Dust → Alcohol → Thinner → Ammonia → Mixtures`) ทำซ้ำครบ **16 สภาวะ** (อากาศสะอาด + สารเดี่ยว 4 ชนิด $\times$ 3 ระดับความเข้มข้น + สารผสม 3 คู่: `Dust+Thinner`, `Thinner+Alcohol`, `Alcohol+Ammonia`) อย่างน้อย **3 Sessions ต่างช่วงเวลา/วัน** เพื่อให้ประเมินผลด้วย `GroupKFold / Leave-One-Session-Out CV` ได้โดยไม่มี Data Leakage:

1. **นาทีที่ `00:00 – 03:00` (`1_BASELINE` — พัดลมปิดทั้ง 3 ตัว):**
   - กด `Capture R0 Baseline` บันทึกค่า $R_{\text{clean}}$ และ $V_0$ ของรอบนั้น
2. **นาทีที่ `03:00 – 03:30` (Dosing in `Chamber A`):**
   - ใช้ไมโครปิเปตต์หยดสารตามปริมาตรที่กำหนดลงบนแผ่นสำลี $2\times 2\text{ cm}$ บนกระจกนาฬิกาใน `Chamber A` แล้วปิดฝาสนิททันที *(กรณีสารผสม ให้หยดแยกสำลีคนละแผ่นวางห่างกัน ห้ามผสมของเหลวเข้าด้วยกันโดยตรง)*
3. **นาทีที่ `03:30 – 10:00` (`2_EXPOSURE` — เปิดพัดลม `IN1` + `IN3`):**
   - กดเริ่มบันทึก Session บนหน้า `/data-collection` (ระบุชนิดสาร ปริมาตร $\mu\text{L}$ และขนาดกล่อง $\text{L}$)
   - บันทึกเวลาเดินทางข้ามกล่อง ($\Delta t_{\text{lag}}$), เวลาตอบสนอง $t_{90}$, และค่า Steady-State Peak
4. **นาทีที่ `10:00 – 22:00` (`3_PURGE` — เปิดพัดลมระบายทั้ง 3 ตัว `IN1 + IN2 + IN3` 100%):**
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
