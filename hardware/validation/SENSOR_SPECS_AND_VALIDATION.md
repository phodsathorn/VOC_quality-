# 🔬 ข้อมูลจำเพาะเซนเซอร์ ทฤษฎีการสอบเทียบ MOX และกฎการตรวจสอบความถูกต้องของสัญญาณ (Sensor Specifications, Calibration Theory & Validation Rules)

> **เอกสารฉบับรวม (Consolidated Hardware Specs & Validation Guide — อัปเดต 14 ธันวาคม 2569):**
> ยุบรวมเนื้อหาทั้งหมดจาก `hardware/validation/SENSOR_VALIDATION.md`, `hardware/validation/experimental_components.md`, และ `docs/research/reference/MQ-2.md` เข้าไว้ในไฟล์เดียว ครอบคลุมข้อมูลจำเพาะของอุปกรณ์ทั้งหมดในชุดต้นแบบ `PROTO`, ลิงก์ Datasheet ผู้ผลิตแท้, ทฤษฎีความต้านทาน `Rs/R0` ของเซนเซอร์ MOX, และกฎการคัดกรองสัญญาณผิดปกติในเฟิร์มแวร์ `v1.3.0` + Backend

---

## 1. ตารางข้อมูลจำเพาะและกฎตรวจจับความผิดปกติของหัววัดทั้ง 8 ตัว (`PROTO` Hardware)

| อุปกรณ์ | พารามิเตอร์ที่วัด | การเชื่อมต่อ (`voc_esp32.ino`) | ช่วงค่าทางกายภาพที่ระบบยอมรับ (Online Gate) | เงื่อนไข Datasheet & การอุ่นหัววัด | ลิงก์ Datasheet ผู้ผลิต |
|---|---|---|---|---|---|
| **ESP32-WROOM-32U** | MCU หลัก (Dual-Core 240 MHz, 520 KB SRAM, 4 MB Flash) | ขั้วเสาอากาศภายนอก `U.FL/IPEX` *(ห้ามเปิด Wi-Fi โดยไม่ต่อเสา)* | แรงดันขา `GPIO/ADC1` สูงสุด `3.3V` (`analogReadMilliVolts` eFuse-calibrated) | จ่ายไฟ `5V` สะอาดแยกจากรางมอเตอร์พัดลม | [Espressif ESP32-WROOM-32U PDF](https://www.espressif.com/sites/default/files/documentation/esp32-wroom-32d_esp32-wroom-32u_datasheet_en.pdf) |
| **DHT22 (AM2302)** | อุณหภูมิ (`°C`) & ความชื้นสัมพัทธ์ (`%RH`) | `GPIO 27` (`3.3V`, Pull-up `4.7kΩ`) | อุณหภูมิ `-40` ถึง `80 °C`, ความชื้น `0` ถึง `100 %RH` | อ่านค่าไม่ถี่กว่า `0.5 Hz` (`2 วินาที/ครั้ง`), ติดตั้งฝั่งทางลมเข้าห่างฮีตเตอร์ MQ | [DHT22 Datasheet](https://github.com/OCFreaks/datasheet-archive/blob/main/Sensors/dht22.pdf) |
| **CCS811** | `TVOC` (`ppb`) & `eCO2` (`ppm` ประมาณค่า) | `I2C Bus 1` (`SDA=21, SCL=22`), ขา `nWAKE → GND`, `3.3V` | `TVOC`: `0–1,187 ppb`<br>`eCO2`: `400–8,192 ppm` *(เป็นค่าคำนวณจาก VOC ไม่ใช่ NDIR CO₂ แท้)* | Burn-in ครั้งแรก `48 ชม.`, Run-in ทุกครั้ง `20 นาที`, ส่งค่า `Temp/RH` ชดเชยในโค้ด | [ams CCS811 DS000459 PDF](https://cdn.sparkfun.com/assets/learn_tutorials/1/4/3/CCS811_Datasheet-DS000459.pdf) |
| **PMS5003** | `PM1.0, PM2.5, PM10` (`µg/m³` Laser Scattering) | `UART2` (`RX2=16, TX2=17, SET=23`), ไฟพัดลม `5V`, Logic `3.3V` | `PM2.5 >= 0` และไม่เกินเพดานทางกายภาพ (`<= 1,000 µg/m³`), `PM10 >= PM2.5` | รอพัดลมในตัวนิ่งอย่างน้อย `30 วินาที` หลังปลุกขา `SET=HIGH` | [Plantower PMS5003 Catalogue](https://www.plantower.com/en/products_31/) |
| **MQ-2** | ก๊าซไวไฟ (LPG, Propane, H₂) และควัน (Smoke) | `GPIO 33` (`ADC1`) ผ่าน Divider `10kΩ/15kΩ`, ฮีตเตอร์ `5.0V` (`~800 mW`) | ADC `6 – 4,090` (ภายใน `5 counts` จากขอบ `0/4095` ถือเป็น `RAIL FAULT`), อัตราส่วนอากาศสะอาด $R_{s,\text{air}}/R_0 \approx 9.8$ | Burn-in `24–48 ชม.`, Warm-up `20–30 นาที` | [Winsen MQ-2 Official](https://www.winsen-sensor.com/sensors/combustible-sensor/mq2.html) |
| **MQ-3 / MQ-3B** | ไอแอลกอฮอล์ (Ethanol) และตัวทำละลายอินทรีย์ | `GPIO 36` (`ADC1`) ผ่าน Divider `10kΩ/15kΩ`, ฮีตเตอร์ `5.0V` (`~750 mW`) | ช่วง Datasheet `25–500 ppm` (UI ไม่เคลมค่าเกิน `500 ppm`), Median 9 ตัวอย่าง Spread `<= 150 counts` | **บังคับ Preheat ต่อเนื่อง `> 48 ชม.`** ก่อนยอมรับการคาลิเบรต $R_0$ หรือยิง Alert แอลกอฮอล์ | [Winsen MQ-3B Manual PDF](https://www.cnwinsen.com/wp-content/uploads/2021/08/MQ-3B-ver1.5-Manual.pdf) |
| **MQ-8** | ก๊าซไฮโดรเจน (H₂) และไอระเหยร่วมใน E-Nose Array | `GPIO 34` (`ADC1`) ผ่าน Divider `10kΩ/15kΩ`, ฮีตเตอร์ `5.0V` | ADC `6 – 4,090` (ตรวจ Rail/Saturation & Rolling StdDev Noise) | Burn-in `24–48 ชม.`, Warm-up `20–30 นาที` | [Winsen MQ Series Catalogue](https://www.winsen-sensor.com/mq-sensor.html) |
| **MQ-135** | แอมโมเนีย (`NH3`), เบนซีน, ซัลไฟด์, ไอระเหย VOC กว้าง | `GPIO 39` (`ADC1`) ผ่าน Divider `10kΩ/15kΩ`, ฮีตเตอร์ `5.0V` | ADC `6 – 4,090` (ตรวจ Rail/Saturation & Rolling StdDev Noise) | Burn-in `24–48 ชม.`, Warm-up `20–30 นาที` | [Winsen MQ-135 PDF](https://www.winsen-sensor.com/d/files/semiconductor/mq135.pdf) |
| **MiCS-6814 + ADS1115** | 3 ช่องก๊าซ MEMS MOX: `CO (RED)`, `NO2 (OX)`, `NH3` อ่านผ่าน ADC 16-bit | `I2C Bus 2` (`SDA=32, SCL=13`, `ADDR=GND`), `GAIN_ONE` (`±4.096V`, $R_{\text{in}}=6.0\text{ M}\Omega$), ฮีตเตอร์ `5V` | แรงดัน `A0, A1, A2` ต้องไม่ลอยชน `A3 (mics_vdd ≈ 3.3V)` และไม่ช็อต `0 mV`; ใช้ Pull-up แยกช่อง `100kΩ / 10kΩ / 100kΩ` (1% Metal Film) | Warm-up `30–120 นาที` (ห้ามใช้มัลติมิเตอร์โหมด $\Omega$ วัดขณะจ่ายไฟเด็ดขาด) | [SGX MiCS-6814 Rev.8 PDF](https://www.sgxsensortech.com/content/uploads/2015/02/1143_Datasheet-MiCS-6814-rev-8.pdf) · [TI ADS1115 Datasheet](https://www.ti.com/lit/ds/symlink/ads1115.pdf) |

---

## 2. อุปกรณ์ภาคกำลัง ระบบขับพัดลม และอุปกรณ์ป้องกันทางไฟฟ้า

- **ระบบควบคุมพัดลม 3 ตัว (`40 mm / 5V DC Fans`):**
  - ชุดต้นแบบ `PROTO`: ใช้บอร์ดรีเลย์ `5V` Optocoupler-isolated (`SRD-05VDC-SL-C`, Active-LOW) ต่อขั้ว `COM–NO` คุมพัดลม `IN1 (GPIO 25)`, `IN2 (GPIO 26)`, `IN3 (GPIO 4)` พร้อมระบบ **Staggered Soft-Start** ในเฟิร์มแวร์ (หน่วงเปิดทีละตัวห่างกันเพื่อลดกระแสกระชาก Inrush Current) และตั้งโหมดขาเป็น High-Z (`INPUT`) ขณะปิดเพื่อไม่ให้ไฟ `5V` จากคอยล์รีเลย์ไหลย้อนเข้า GPIO `3.3V`
  - ชุดอัปเกรด `Rev A`: เปลี่ยนเป็นโมดูล **`MOSFET LR7843`** พร้อม Optocoupler และ Flyback Diode เพื่อตัดไฟกระชากเชิงกลของหน้าสัมผัสรีเลย์
- **ภาคจ่ายไฟและอุปกรณ์ป้องกัน (Power & Electrical Protection):**
  - แนะนำใช้แหล่งจ่าย DC `5V` เสถียรแยก 2 ราง (Heater/Sensor Rail แยกจาก Fan/Relay Rail) หรือกรณีใช้แบตเตอรี่ `18650 2S (7.4V)` ต้องผ่าน **`BMS 2S`** → ไดโอดป้องกันกลับขั้ว **Schottky `1N5822`** → สวิตช์และฟิวส์ **`3A`** → โมดูล Buck Converter ปรับแรงดันด้วยมัลติมิเตอร์ให้ตรง `5.00V` และ `3.30V` ก่อนต่อโหลด
  - **Decoupling Capacitors:** คร่อม `100 µF Electrolytic` ที่ราง `5V` หลัก และคร่อม `100 nF (0.1 µF) Ceramic` ชิดขา `VCC–GND` ของ `ESP32`, `CCS811`, `PMS5003` และช่องอินพุต `A0–A2` ของ `ADS1115` เพื่อกรองสัญญาณรบกวนความถี่สูง

---

## 3. ทฤษฎีการทำงานของโมดูล MOX (`AOUT` vs `DOUT`), การสอบเทียบ `Rs/R0` และการติดตาม Drift

### 3.1 บทบาทของขา `AOUT`, `DOUT` และน็อตปรับค่า (Trimpot) บนโมดูล MQ
- **`AOUT` (Analog Output):** สัญญาณแรงดันต่อเนื่องจากตัวแบ่งแรงดันระหว่างวัสดุไวก๊าซ $\text{SnO}_2$ ($R_s$) กับตัวต้านทานโหลด ($R_L$) — **โปรเจกต์ใช้ขา `AOUT` เท่านั้น** สำหรับคำนวณ $R_s$ และป้อนเข้าโมเดล ML
- **`DOUT` (Digital Output) & Trimpot:** น็อตหมุนสีฟ้า/ทองเหลืองบนบอร์ดโมดูล MQ คือตัวต้านทานปรับค่าสำหรับตั้งจุดตัด Comparator ของขา `DOUT` (0/1) เท่านั้น **การหมุน Trimpot ไม่ได้ช่วยคาลิเบรตความแม่นยำของสัญญาณ `AOUT`** (และหากเป็นโมดูลที่นำ Trimpot ไปต่อเป็น $R_L$ การหมุนจะทำให้ค่า $R_L$ เพี้ยน จึงห้ามหมุนเล่นหลังบันทึก Baseline แล้ว)

### 3.2 การสอบเทียบ 2 ระดับ (Practical Clean-Air Baseline vs. Traceable Gas Calibration)
1. **Practical Relative Calibration (ใช้ในระบบ E-Nose & Multi-Output Headspace Regression):**
   - วัดค่าความต้านทานในอากาศสะอาดหลังอุ่นเครื่องครบเวลา ได้ค่า $R_{\text{clean}}$ (และสำหรับเทียบกราฟ Datasheet เช่น `MQ-2` ใช้ความสัมพันธ์ $R_0 = R_{\text{clean}} / 9.8$)
   - ใช้คุณลักษณะสัมพัทธ์ $R_s / R_{\text{clean}}$ และ $-\ln(R_s / R_{\text{clean}})$ เพื่อตัดความแตกต่างระหว่างเซนเซอร์แต่ละชิ้นงาน
   - **สมการวงจรจริงของโปรเจกต์ (ชดเชยตัวแบ่งแรงดัน `10kΩ/15kΩ` หน้าขา ADC ของ ESP32):**
     $$V_{\text{AOUT}} = \frac{V_{\text{ADC}}}{0.6}, \qquad R_{L,\text{eff}} = 10\text{ k}\Omega \parallel (10\text{ k}\Omega + 15\text{ k}\Omega) = 7,142.86\,\Omega, \qquad R_s = R_{L,\text{eff}} \cdot \frac{5.0 - V_{\text{AOUT}}}{V_{\text{AOUT}}}$$
2. **Traceable Standard Gas Calibration (เมื่อต้องการรับรองค่า ppm เชิงกฎหมาย):**
   - ต้องใช้ถังก๊าซมาตรฐานที่ทราบความเข้มข้นแน่นอน (เช่น `1000 ppm iso-butane in air`) ร่วมกับ Mass Flow Controller หรือเครื่องวัดอ้างอิง (GC-MS / PID) เพื่อสร้างกราฟสอบเทียบ $\log_{10}(\text{ppm}) = a \log_{10}(R_s/R_0) + b$ เฉพาะหัววัดนั้น

### 3.3 เกณฑ์ตรวจสุขภาพเซนเซอร์จากค่า Baseline Drift และระบบนับชั่วโมงทำงานจริง (`sensor_runtime`)
- **กฎการคัดกรอง Alert ของ `MQ-3` บนเซิร์ฟเวอร์:** การแจ้งเตือนแอลกอฮอล์ต้องผ่านครบ 4 เงื่อนไขพร้อมกัน ได้แก่ (1) ผ่านธงอุ่นเครื่อง 48 ชั่วโมง, (2) ค่ากระจายตัว `sample_spread <= 150 ADC counts`, (3) ความเชื่อมั่น AI `>= 80%`, และ (4) ตรวจพบต่อเนื่องครบ `3 เฟรม`
- **ระบบนับชั่วโมงทำงานสะสมรายหัววัด (`sensor_runtime` & `sensor_status_logs`):**
  - ทุกแพ็กเก็ตจาก ESP32 ส่งค่า `device_uptime_sec` แบบ Monotonic มาที่ Backend
  - เซิร์ฟเวอร์บวกเวลาทำงานสะสมแยกแต่ละหัววัด (`DHT22, CCS811, PMS5003, MQ-2, MQ-3, MQ-8, MQ-135, MiCS-6814`) **เฉพาะช่วงเวลาที่หัววัดนั้นส่งค่าถูกต้องไม่เป็น `FAULT`** และจำกัดช่องว่างต่อครั้งไม่เกิน `120 วินาที` เพื่อไม่ให้นับช่วงเน็ตหลุดหรือปิดเครื่องเป็นชั่วโมงทำงานเทียม
- **เกณฑ์ประเมินการเลื่อนไหลของค่าพื้นฐาน ($R_{\text{clean}}$ / $R_0$ Drift) เพื่อการบำรุงรักษา:**
  - `Drift < 10%`: สถานะปกติ (`Good`)
  - `Drift 10% – 20%`: เริ่มเลื่อนไหล (`Warning`) → แนะนำทำ Zero-Air Baseline Calibration ใหม่ในหน้า `/settings` หรือ `/maintenance`
  - `Drift > 20%` หรือเวลาฟื้นตัว (`Recovery Time`) ช้าลงเกิน `30%`: เสี่ยงเกิดผิวเซนเซอร์ปนเปื้อนหรือเสื่อมสภาพ (`Critical`) → ตรวจสอบรางไฟ `5.0V` และพิจารณาเปลี่ยนโมดูลหัววัด
