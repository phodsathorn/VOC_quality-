# รายงานตรวจสอบโปรเจกต์เชิงลึก: กรอบงานวิจัย คณิตศาสตร์ฟิสิกส์ ช่องโหว่ระบบ และแผนดำเนินงานต่อ (Master Research, System Audit & Roadmap)

> **โครงการ:** ระบบตรวจวัดสารระเหยอินทรีย์ (VOCs) และฝุ่นละอองด้วยโครงข่ายเซนเซอร์ร่วมกับการเรียนรู้ของเครื่อง (E-Nose & Edge AI Telemetry Platform)  
> **วันที่ตรวจสอบ:** 14 ธันวาคม 2026  
> **ขอบเขตการตรวจสอบ:** ซอร์สโค้ดและสถาปัตยกรรมทั้งระบบ (`hardware/firmware`, `vocs-website/backend`, `vocs-website/frontend`, `vocs-website/ml`, `CORE_SPEC.md`, และบันทึกการปฏิบัติงานใน `logbook/`)

---

## 1. การจัดวางโครงสร้างโปรเจกต์แบบแยก 2 แทร็ก (Dual-Track Strategic Alignment)

จากการทบทวนเอกสาร [CORE_SPEC.md](file:///Users/urworld/paper_sensor_VOC/CORE_SPEC.md) เทียบกับซอร์สโค้ดจริงและข้อสรุปจากการสัมภาษณ์ ความสับสนของขอบเขตงานทั้งหมดแก้ได้ด้วยการ **แยกแกนงานโรงงาน (Industrial Safety Track)** ออกจาก **แกนงานวิจัยเชิงวิชาการ (Academic Research Track)** อย่างเด็ดขาด:

```mermaid
flowchart TB
    subgraph TRACK_A["แทร็กที่ 1: ระบบความปลอดภัยโรงงาน (Industrial Safety Track — พร้อมใช้งาน)"]
        F1["เป้าหมาย: ตรวจสภาวะหลังฟิลเตอร์ (ปลอดภัย / เฝ้าระวัง / อันตราย)"]
        F2["ไม่อ้างหน่วย ppm กฎหมายหรือ CEMS (Non-claim ตาม CORE_SPEC 1.3)"]
        F3["การแจ้งเตือน 3 ชั้น: รีเลย์พัดลม + Web/Kiosk + LINE OA SLA Escalation"]
    end

    subgraph TRACK_B["แทร็กที่ 2: งานวิจัยเชิงลึก (Academic Research Track — แกนหลักเล่ม/เปเปอร์)"]
        R1["RQ1 (Physics & Protocol): ระบบทดลอง Dual-Chamber 3 พัดลม + สมการมวลสารทฤษฎีเทียบค่าจริง"]
        R2["RQ2 (Multi-Output Regression): จำแนกและประมาณปริมาณรายสารในอากาศเดี่ยวและอากาศผสม"]
        R3["RQ3 (Hardware Evolution): เทียบชุดเซนเซอร์ต้นทุนต่ำ PROTO vs ชุดเกรดอุตสาหกรรม Rev A (Massmore)"]
        R4["RQ4 (Edge TinyML): เทียบโมเดลบน Cloud (RF / SVR / MLP) vs TFLite Micro int8 บน ESP32 / ESP32-S3"]
    end

    TRACK_A -.->|"ใช้แพลตฟอร์มเก็บข้อมูลและฮาร์ดแวร์ฐานเดียวกัน"| TRACK_B
```

| มิติ | แทร็กโรงงาน (Factory Safety System) | แทร็กงานวิจัย (Thesis / Paper Contribution) |
|---|---|---|
| **โจทย์หลัก** | ดักตรวจหลังแผงกรอง (Post-filter) ว่าอากาศที่ปล่อยออกปลอดภัยหรือฟิลเตอร์ทะลุ (Breakthrough) หรือไม่ | พิสูจน์ความสามารถของ Sensor Array + Multi-Output Regression ในการแยกแยะและคำนวณปริมาณสารแต่ละชนิดในอากาศผสม |
| **ผลลัพธ์ที่ต้องการ** | สถานะความเสี่ยง 3 ระดับ (`Normal` / `Warning` / `Critical`) + สั่งพัดลม + แจ้งเตือน LINE | ค่าความแม่นยำเชิงสถิติ ($R^2$, $\text{RMSE}$, $\text{MAE}$, Macro-F1), เวลาตอบสนอง ($t_{90}, t_{10}$), และประสิทธิภาพ Edge AI (Latency, RAM/Flash) |
| **สถานะปัจจุบัน** | **ทำเสร็จสมบูรณ์และใช้งานได้แล้ว** บน Vercel + Render + LINE OA | **กำลังดำเนินการ** (ต้องล้างข้อมูลเก่าก่อน 12 ธ.ค., แก้สมการวงจร, และเก็บชุดข้อมูลหลายระดับความเข้มข้นใหม่) |

---

## 2. วิศวกรรมอากาศพลศาสตร์: ทำไมห้ามวางกล่องในท่อปล่องโดยตรง และวิธีแก้ที่เชื่อมโยงกับระบบ 2 Chamber

คำถามสำคัญจากหน้างานคือ *"หากนำกล่องเซนเซอร์ไปวางขวางอยู่ในท่อปล่อยควันหลังฟิลเตอร์ไม่ได้ จะแก้ปัญหาอย่างไร และระบบ 2 Chamber ในห้องแล็บตอบโจทย์นี้อย่างไร?"*

> [!CAUTION]
> **ห้ามนำกล่องวงจร ESP32 และแผงเซนเซอร์เข้าไปติดตั้งภายในท่อปล่องระบายอากาศ (In-Duct Direct Mounting) โดยเด็ดขาด** ด้วยเหตุผลทางฟิสิกส์และความปลอดภัย 3 ประการ

1. **ความเสี่ยงจุดระเบิด (Thermal Ignition Hazard):** ขดลวดฮีตเตอร์ของเซนเซอร์ตระกูล MQ, MiCS-6814 และ BME690 ทำงานที่อุณหภูมิพื้นผิว $250\text{–}400\,^\circ\text{C}$ หากเกิดเหตุฟิลเตอร์ทะลุหรือมีการใช้ทินเนอร์/ตัวทำละลายที่มีจุดวาบไฟต่ำ (เช่น Toluene Flash Point $4\,^\circ\text{C}$, Auto-ignition $\sim 480\,^\circ\text{C}$; Acetone/Alcohol) ร่วมกับรีเลย์กลไกและบอร์ดที่ไม่ได้อยู่ในกรอบกันระเบิด (Non-ATEX) ภายในท่อปิด จะเสี่ยงต่อการเกิดอัคคีภัยทันที
2. **ความคลาดเคลื่อนจากการพาความร้อนแบบบังคับ (Forced-Convection Cooling Error — King's Law):** เซนเซอร์กึ่งตัวนำโลหะออกไซด์ (MOS) อาศัยสมดุลอุณหภูมิคงที่บนผิว $\text{SnO}_2$ ตามสมการพาความร้อนของ King:
   $$P_{\text{conv}} = (A + B\sqrt{v})(T_s - T_{\text{air}})$$
   เมื่อความเร็วลมในท่อปล่องโรงงาน ($v \approx 5\text{–}15\text{ m/s}$) พัดปะทะหัวเซนเซอร์โดยตรงหรือแกว่งตัว อุณหภูมิผิวเซนเซอร์ $T_s$ จะตกลงอย่างรุนแรง ทำให้ความต้านทาน $R_s$ พุ่งสูงผิดธรรมชาติและอ่านค่าความเข้มข้นก๊าซผิดพลาด รวมถึงทำให้เซนเซอร์วัดฝุ่นแบบเลเซอร์ (`PMS5003` / `SPS30` ซึ่งออกแบบมาสำหรับอัตราไหลคงที่ต่ำระดับ $\sim 0.1\text{ L/min}$) เกิดภาวะ Turbulent Particle Loss และเลนส์บอดเร็ว
3. **กรงฟาราเดย์ (Faraday Cage RF Attenuation) และการซ่อมบำรุง:** ท่อปล่องโลหะกั้นคลื่น Wi-Fi $2.4\text{ GHz}$ เกือบสมบูรณ์ และไม่สามารถเปิดฝาเพื่อสอบเทียบ $R_0$ หรือเปลี่ยนหัววัดขณะเดินเครื่องได้

### ทางแก้มาตรฐานอุตสาหกรรม: ระบบท่อชักตัวอย่างแบบบายพาส (Extractive Side-Stream Bypass Sampling Loop)

วิธีที่ใช้ในเครื่องมือวัดปล่องอุตสาหกรรมคือ **ติดตั้งกล่องเซนเซอร์ไว้นอกท่อปล่อง** ในระดับสายตาที่ปลอดภัย แล้วเจาะท่อชักตัวอย่างขนาดเล็ก ($\varnothing\,10\text{–}16\text{ mm}$ แบบ PTFE หรือสแตนเลสป้องกันไฟฟ้าสถิต) ดึงอากาศส่วนหนึ่งผ่านกล่องเซนเซอร์ด้วยพัดลมดูดความเร็วคงที่ แล้วส่งไหลกลับเข้าท่อปล่องด้านท้ายน้ำ:

```mermaid
flowchart LR
    BOOTH["ตู้พ่นสีโรงงาน (จำลองด้วย Chamber A ในแล็บ)"] --> FILTER["แผงกรอง Paint Arrestor"]
    FILTER --> DUCT_UP["ท่อปล่องหลักหลังพัดลมโรงงาน (จุดเจาะ Inlet Tap)"]
    DUCT_UP -->|"ลมส่วนใหญ่ไหลออกปล่องตามปกติ"| STACK["ปล่องระบายออกภายนอก"]

    DUCT_UP -->|"ท่อชักตัวอย่าง (Side-Stream Tap)"| SPLIT{"แยกทางเดินอากาศ 2 สาย"}
    subgraph EXT_BOX["กล่องเซนเซอร์ติดตั้งนอกท่อ (จำลองด้วย Chamber B ในแล็บ)"]
        SPLIT -->|"สายที่ 1: อากาศตรงไม่ผ่านกรองละเอียด"| PM_SEN["เซนเซอร์ฝุ่น (PMS5003 / SPS30)"]
        SPLIT -->|"สายที่ 2: ผ่านแผ่นกรองฝุ่น PTFE/Mesh"| GAS_SEN["ห้องเซนเซอร์ก๊าซ (MQ / MiCS / BME690)"]
        PM_SEN --> PUMP["พัดลมชักตัวอย่างความเร็วคงที่ (IN1/IN2)"]
        GAS_SEN --> PUMP
    end
    PUMP -->|"ท่อส่งกลับท้ายน้ำ (Venturi Return)"| STACK
```

> [!TIP]
> **จุดแข็งสำหรับเขียนบทที่ 3 ของเล่มวิจัย:** สถาปัตยกรรม **Dual-Chamber (2 กล่องเชื่อมท่อ + พัดลมดูดควบคุมรอบ)** ที่คุณสร้างไว้ในห้องแล็บ คือ **แบบจำลองกายภาพย่อส่วน (Scaled Physical Twin)** ของระบบ *Extractive Side-Stream Sampling* ข้างต้นทุกประการ โดย `Chamber A` จำลองตู้พ่นสี/ท่อปล่องต้นทาง และ `Chamber B` จำลองกล่องวัดนอกท่อที่มีอัตราไหลควบคุมคงที่ จึงมีความชอบธรรมทางวิศวกรรมและใช้อ้างอิงตอบกรรมการสอบได้ 100%

---

## 3. กรอบคณิตศาสตร์ ฟิสิกส์วงจร และบัคการคำนวณที่ตรวจพบในซอร์สโค้ด

เพื่อให้ทุกการทดลองมีหลักฐานทางคณิตศาสตร์และวิทยาศาสตร์รองรับ และสามารถ **คำนวณค่าคาดหวังเชิงทฤษฎี (Expected Theoretical Values) เทียบกับค่าที่วัดได้จริง (Measured Values)** ได้อย่างแม่นยำ จากการตรวจซอร์สโค้ดพบจุดที่ต้องแก้ไขและสมการมาตรฐานที่ต้องนำมาใช้ดังนี้

### 3.1 บัคสมการวงจรแบ่งแรงดัน MQ ในซอร์สโค้ด 4 ไฟล์ (Finding M-01 — ระดับวิกฤตต่อผลวิจัย)

ในไฟล์ [ppmConverter.js](file:///Users/urworld/paper_sensor_VOC/vocs-website/frontend/src/utils/ppmConverter.js#L200-L217), [DataCollection.jsx](file:///Users/urworld/paper_sensor_VOC/vocs-website/frontend/src/pages/DataCollection.jsx#L15-L28), [ExperimentPaperTables.jsx](file:///Users/urworld/paper_sensor_VOC/vocs-website/frontend/src/pages/ExperimentPaperTables.jsx#L6-L19) และ [experiment_excel.py](file:///Users/urworld/paper_sensor_VOC/vocs-website/backend/experiment_excel.py#L20-L36) ปัจจุบันเขียนสูตรแปลงค่า ADC เป็นแรงดันและความต้านทานไว้ว่า:

```python
vout = (adc / 4095.0) * 3.3
rs   = 10000.0 * ((5.0 - vout) / vout)   # <-- สมการนี้ลืมคูณอัตราส่วน Voltage Divider 10kΩ / 15kΩ!
```

**บทพิสูจน์ความคลาดเคลื่อนทางฟิสิกส์วงจร:**  
ตามผังวงจรจริงใน [wiring_design.md](file:///Users/urworld/paper_sensor_VOC/hardware/wiring/wiring_design.md#L28-L31) ขา `AOUT` ของโมดูล MQ (ซึ่งจ่ายไฟฮีตเตอร์และวงจรวัดที่ $V_c = 5.0\text{ V}$) ต่อผ่านวงจรแบ่งแรงดัน $R_1 = 10\text{ k}\Omega$ (ด้านบน) และ $R_2 = 15\text{ k}\Omega$ (ลง `GND`) ก่อนเข้าขา `ADC1` ของ ESP32:

1. **อัตราส่วนแบ่งแรงดัน ($k$):**
   $$V_{\text{ADC}} = V_{\text{AOUT}} \cdot \frac{R_2}{R_1 + R_2} = V_{\text{AOUT}} \cdot \frac{15}{10 + 15} = 0.6 \, V_{\text{AOUT}} \implies V_{\text{AOUT}} = \frac{5}{3} V_{\text{ADC}}$$
2. **ความต้านทานโหลดสมมูล ($R_{L,\text{eff}}$):** เมื่อตัวต้านทานโหลดบนบอร์ดโมดูล $R_{L,\text{board}}$ ต่อขนานกับกิ่งแบ่งแรงดัน $(R_1 + R_2 = 25\text{ k}\Omega)$:
   $$R_{L,\text{eff}} = \frac{R_{L,\text{board}} (R_1 + R_2)}{R_{L,\text{board}} + R_1 + R_2}$$
3. **ความต้านทานเซนเซอร์แท้จริง ($R_s$):**
   $$R_s = R_{L,\text{eff}} \left(\frac{V_c - V_{\text{AOUT}}}{V_{\text{AOUT}}}\right) = R_{L,\text{eff}} \left(\frac{5.0 - \frac{5}{3}V_{\text{ADC}}}{\frac{5}{3}V_{\text{ADC}}}\right) = R_{L,\text{eff}} \left(\frac{3.0 - V_{\text{ADC}}}{V_{\text{ADC}}}\right)$$
4. **อัตราส่วนสัมพัทธ์ ($\frac{R_s}{R_{\text{clean}}}$) ที่ตัดค่า $R_{L,\text{eff}}$ ออกโดยสมบูรณ์:**
   $$\left(\frac{R_s}{R_{\text{clean}}}\right)_{\text{exact}} = \frac{3.0 - V_{\text{ADC}}}{3.0 - V_{\text{ADC,clean}}} \cdot \frac{V_{\text{ADC,clean}}}{V_{\text{ADC}}}$$

> [!WARNING]
> **ผลกระทบเชิงตัวเลขหากไม่แก้สมการนี้:** สมมติในอากาศสะอาดวัดได้ $V_{\text{ADC,clean}} = 0.40\text{ V}$ และเมื่อหยดทินเนอร์เข้มข้นวัดพีคได้ $V_{\text{ADC}} = 2.70\text{ V}$ (ซึ่งเท่ากับ $V_{\text{AOUT}} = 4.50\text{ V}$ เกือบอิ่มตัว):  
> - **สมการที่ถูกต้อง** ให้ค่า $\frac{R_s}{R_{\text{clean}}} = \frac{3.0 - 2.70}{3.0 - 0.40} \cdot \frac{0.40}{2.70} = \mathbf{0.0171}$ ($R_s$ ลดลง $58.5$ เท่า)  
> - **สมการเดิมในโค้ด** ใช้ $(5.0 - 2.70)$ แทน $(3.0 - 2.70)$ ให้ค่า $\frac{R_s}{R_{\text{clean}}} = \mathbf{0.0739}$ (**เพี้ยนไปถึง $432\%$ หรือ $4.3$ เท่า!**) และทำให้กราฟความสัมพันธ์ $\ln C$ กับ $\ln(R_s/R_0)$ โค้งผิดรูปทันทีเมื่อความเข้มข้นสูง

---

### 3.2 การพิสูจน์สมการวงจร `MiCS-6814` ต่อเข้า `ADS1115` (รวมผลของ Input Impedance $R_{\text{in}}$ และวิธีวัดจริง — Finding M-02)

จากบันทึกการทดลอง [2026-12-12_mics6814-pullup-root-cause.md](file:///Users/urworld/paper_sensor_VOC/logbook/2026-12-12_mics6814-pullup-root-cause.md) พบว่าบอร์ด CJMCU-6814 มีขดเซนเซอร์ต่อลง `GND` เพียงด้านเดียว เมื่อทดลองต่อ Pull-up $R_p = 10\text{ k}\Omega$ ขึ้น $3.3\text{ V}$ ขณะอุ่นฮีตเตอร์ร้อนแล้ววัดได้:
- อากาศสะอาด: `CO = 3300 mV`, `NH3 = 3300 mV` (ชนเพดาน $V_{\text{DD}}$), และ **`NO2 = 892 mV`**
- เมื่อจ่อแอลกอฮอล์: `CO = 636 mV`, `NH3 = 1976 mV`, `NO2 = 344 mV`

#### ก. สมการแม่นยำที่คำนวณเผื่อความต้านทานขาเข้าของ `ADS1115` ($R_{\text{in}}$)
ในเฟิร์มแวร์ก่อนหน้า (`v1.2.x`) โค้ดเรียก `ads.begin(0x48)` โดยไม่ได้ตั้ง `setGain()` จึงทำงานที่ค่าเริ่มต้น `GAIN_TWOTHIRDS` ($\pm 6.144\text{ V}$, ซึ่งตาม Datasheet ของ TI ADS1115 Table 7-1 มี Common-mode Input Impedance $R_{\text{in}} = \mathbf{10\text{ M}\Omega}$) ปัจจุบันในเฟิร์มแวร์ **`v1.3.0`** ([voc_esp32.ino](file:///Users/urworld/paper_sensor_VOC/hardware/firmware/voc_esp32/voc_esp32.ino)) ได้อัปเกรดเป็น **`ads.setGain(GAIN_ONE)`** ($\pm 4.096\text{ V}$ ความละเอียด $0.125\text{ mV/bit}$) ซึ่งมีค่า $R_{\text{in}} = \mathbf{6.0\text{ M}\Omega}$ และอ่านแรงดันไฟเลี้ยง `3.3V` จริงสดจากขา `A3` (`mics_vdd`) ทุกเฟรม

เมื่อต่อขาสัญญาณเข้า `ADS1115` (โดย **ต้องถอดตัวแบ่งแรงดัน `10kΩ/15kΩ` ลง `GND` ชุดเดิมออกให้หมด**) ความต้านทานฝั่งลงกราวด์จะเป็น $R_s$ ขนานกับ $R_{\text{in}}$ ของ `ADS1115`:
$$R_{\text{eq}} = R_s \parallel R_{\text{in}} = \frac{R_s R_{\text{in}}}{R_s + R_{\text{in}}} = R_p \left(\frac{V_s}{V_{\text{DD}} - V_s}\right)$$

แก้สมการแยกค่าความต้านทานเซนเซอร์แท้จริง $R_s$ ที่ **ชดเชยอิมพีแดนซ์ขาเข้าของ `ADS1115` แล้ว 100%**:
$$R_s = \frac{1}{\dfrac{V_{\text{DD}} - V_s}{R_p \cdot V_s} - \dfrac{1}{R_{\text{in}}}}$$
*(เห็นได้ชัดว่าเมื่อ $R_0$ ของช่อง `CO` หรือ `NH3` ในอากาศสะอาดสูงถึง $0.5\text{–}1.0\text{ M}\Omega$ หากไม่หักพจน์ $\frac{1}{R_{\text{in}}}$ ออก ค่า $R_0$ จะเพี้ยนไปถึง $8\text{–}14\%$! แต่เมื่อใช้สมการข้างต้นและใส่ Capacitor เซรามิก $100\text{ nF}$ คร่อมขา `A0..A2` ลง `GND` เพื่อจ่ายประจุให้วงจร Switched-Capacitor ของ `ADS1115` ค่าที่ได้จะเที่ยงตรงระดับเครื่องมือวัด)*

#### ข. การหาค่า $R_p^*$ ที่เหมาะสมที่สุดจากข้อมูลวัดจริงของบอร์ดคุณ
ความไวเชิงลอการิทึม $S(R_p) = \left|\frac{\partial V_s}{\partial (\ln R_s)}\right| = V_{\text{DD}} \frac{R_p R_s}{(R_p + R_s)^2}$ มีค่าสูงสุดเมื่อ $\frac{\partial S}{\partial R_p} = 0 \implies R_p^* \approx R_{0,\text{heated}}$  
เมื่อคำนวณย้อนกลับจากผลวัดจริงขณะฮีตเตอร์ร้อนเมื่อวันที่ 12 ธ.ค. (ห้ามใช้ค่า $76\text{ k}\Omega / 25\text{ M}\Omega / 30\text{ M}\Omega$ ที่วัดตอนดับไฟเพราะนั่นคือความต้านทานตอนเซนเซอร์เย็น!):
- ช่อง **`NO2`**: ที่ $R_p = 10\text{ k}\Omega$ วัดได้ $V_0 = 892\text{ mV} \implies R_{0,\text{NO2,heated}} = 10\text{ k}\Omega \times \frac{892}{3300 - 892} = \mathbf{3.70\text{ k}\Omega}$ แปลว่า **`R_p = 10 kΩ` สำหรับช่อง `NO2` เหมาะสมอยู่แล้ว!** (ไม่ต้องเพิ่มค่า เพราะมีพื้นที่ด้านบนให้แรงดันพุ่งขึ้นเมื่อเจอ $\text{NO}_2$ กว่า $2,400\text{ mV}$)
- ช่อง **`CO`** และ **`NH3`**: ตอนอากาศสะอาด $R_0$ สูงระดับ $300\text{ k}\Omega\text{–}1.5\text{ M}\Omega$ แต่เมื่อเจอแอลกอฮอล์ลดลงถึง $2.39\text{ k}\Omega$ (`CO`) และ $14.92\text{ k}\Omega$ (`NH3`) จึงควรเลือกค่ากึ่งกลางเชิงเรขาคณิต (Geometric Mean $\sqrt{R_{\min} R_{\max}}$) คือ **`R_p = 100 kΩ` (ชนิด Metal Film 1%)**

| ช่องสัญญาณ MiCS-6814 | ต่อเข้าขา `ADS1115` | ค่า $R_p$ ที่แนะนำ (ต่อขึ้น `3.3V` + คร่อม $C=100\text{ nF}$ ลง `GND`) | แรงดัน $V_0$ คาดหวังในอากาศสะอาด | แรงดัน $V_s$ คาดหวังเมื่อเจอไอแอลกอฮอล์ |
|---|---|---|---|---|
| **RED (`CO`)** | `A0` | **$100\text{ k}\Omega$ (1%)** *(หาก $V_0 > 3150\text{ mV}$ ให้ขยับเป็น $220\text{ k}\Omega$)* | $\sim 2,400\text{ – } 3,050\text{ mV}$ (ไม่ชนเพดาน) | ลดลงเหลือ $\sim 77\text{ mV}$ ($\sim 616\text{ counts}$ ที่ `GAIN_ONE`) |
| **OX (`NO2`)** | `A1` | **$10\text{ k}\Omega$ (1%)** *(ค่าเดิมที่เทสวันที่ 12 ธ.ค. ลงตัวที่สุด)* | $\sim 890\text{ mV}$ | ลดลงเหลือ $\sim 344\text{ mV}$ (หรือพุ่งขึ้น $>1,200\text{ mV}$ เมื่อเจอ $\text{NO}_2$) |
| **NH3 (`Ammonia`)** | `A2` | **$100\text{ k}\Omega$ (1%)** | $\sim 2,300\text{ – } 3,000\text{ mV}$ (ไม่ชนเพดาน) | ลดลงเหลือ $\sim 425\text{ mV}$ |
| **สายอ้างอิง $V_{\text{DD}}$ (`3.3V`)** | **`A3` (ขาว่าง!)** | ต่อตรงเข้าจุดไฟ `3.3V` เดียวกับหัวตัวต้านทาน Pull-up | วัดค่า $V_{\text{DD}}$ จริงแบบสด (เช่น $3,285\text{ mV}$) | **ตัดความเพี้ยนของเรกูเลเตอร์ `3.3V` ออก 100% (Ratiometric)** |

---

### 3.3 สมการคำนวณความเข้มข้นทฤษฎีในห้องทดลอง (Expected Concentration & Kinetic Verification)

เนื่องจากในห้องแล็บไม่มีเครื่อง GC-MS หรือ PID อ้างอิงราคาแพง เราสามารถสร้าง **ค่าความเข้มข้นสมมูลเชิงทฤษฎี (Theoretical Headspace Concentration — Ground Truth $y$)** จากหลักมวลสารสัมพันธ์และกฎของก๊าซอุดมคติ (Ideal Gas Law) พร้อมคำนวณค่าคาดหวังล่วงหน้าเพื่อเทียบกับผลวัดจริงได้ดังนี้:

#### ก. สมการมวลสารสัมพันธ์จากการระเหยในปริมาตรควบคุม
เมื่อหยดสารละลายปริมาตร $V_{\text{liq}}$ (หน่วย $\mu\text{L}$; โดย $1\text{ mL} = 1000\,\mu\text{L}$) ที่มีความหนาแน่น $\rho$ ($\text{g/mL}$), สัดส่วนมวลสารบริสุทธิ์ $w$ ($0 < w \le 1$), และมวลโมเลกุล $M_w$ ($\text{g/mol}$) ลงบนแผ่นสำลีให้ระเหยสมบูรณ์ในระบบปริมาตรสุทธิ $V_{\text{sys}}$ (หน่วยลิตร $\text{L}$ = ปริมาตร `Chamber A` + ท่อ + `Chamber B` ขณะหมุนเวียนปิด หรือปริมาตร `Chamber A` ก่อนเปิดดูด):

$$m_{\text{solute}}\text{ (mg)} = V_{\text{liq}}\,(\mu\text{L}) \times \rho\,(\text{g/mL}) \times w$$

$$C_{\text{expected}}\,(\text{mg/m}^3) = \frac{m_{\text{solute}}\,(\text{mg})}{V_{\text{sys}}\,(\text{L})} \times 1000$$

แปลงเป็นความเข้มข้นเชิงปริมาตร $C_{\text{expected}}\,(\text{ppm}_v)$ ที่อุณหภูมิห้องทดลองจริง $T$ ($\text{K} = T_{^\circ\text{C}} + 273.15$) และความดันบรรยากาศ $P$ ($1\text{ atm}$ โดยใช้ค่าคงที่ก๊าซ $R = 0.082057\text{ L}\cdot\text{atm}\cdot\text{mol}^{-1}\cdot\text{K}^{-1}$):

$$C_{\text{expected}}\,(\text{ppm}_v) = \frac{m_{\text{solute}}\,(\text{mg})}{M_w\,(\text{g/mol}) \cdot V_{\text{sys}}\,(\text{L})} \times R \cdot T \times 1000$$

*(ที่อุณหภูมิมาตรฐาน $25\,^\circ\text{C}$ ($298.15\text{ K}$), ปริมาตรต่อโมล $V_m = R T / P = 24.465\text{ L/mol}$)*

**ตารางตัวอย่างการคำนวณค่าคาดหวังเชิงทฤษฎี (สมมติปริมาตรระบบ $V_{\text{sys}} = 20.0\text{ L}$ ที่ $25\,^\circ\text{C}$ — ปรับตัวหารตามขนาดกล่องจริงของคุณ):**

| สารทดสอบ | สารประกอบอ้างอิงหลัก | $\rho$ ($\text{g/mL}$) | $w$ (ความเข้มข้น) | $M_w$ ($\text{g/mol}$) | โดสระดับต่ำ (`Low`) | โดสระดับกลาง (`Med`) | โดสระดับสูง (`High`) |
|---|---|---|---|---|---|---|---|
| **แอลกอฮอล์ 70%** | Ethanol ($\text{C}_2\text{H}_5\text{OH}$) | $0.885$ | $0.70$ | $46.07$ | $20\,\mu\text{L} \to \mathbf{330\text{ ppm}}$ | $50\,\mu\text{L} \to \mathbf{824\text{ ppm}}$ | $100\,\mu\text{L} \to \mathbf{1,648\text{ ppm}}$ |
| **ทินเนอร์ผสมสี** | Toluene equivalent ($\text{C}_7\text{H}_8$) | $0.867$ | $1.00$ | $92.14$ | $10\,\mu\text{L} \to \mathbf{115\text{ ppm}}$ | $25\,\mu\text{L} \to \mathbf{288\text{ ppm}}$ | $50\,\mu\text{L} \to \mathbf{575\text{ ppm}}$ |
| **แอมโมเนีย 10%** | Ammonia ($\text{NH}_3$) | $0.960$ | $0.10$ | $17.03$ | $10\,\mu\text{L} \to \mathbf{69\text{ ppm}}$ | $25\,\mu\text{L} \to \mathbf{172\text{ ppm}}$ | $50\,\mu\text{L} \to \mathbf{345\text{ ppm}}$ |

> [!IMPORTANT]
> **ข้อสังเกตเชิงวิทยาศาสตร์ที่สำคัญมากจากการคำนวณข้างต้น:**  
> ในใบงานเดิมที่กำหนดแอลกอฮอล์ $0.3\text{ mL}$ ($300\,\mu\text{L}$) หากกล่องมีขนาด $20\text{ L}$ ความเข้มข้นจะสูงถึง $\sim 4,940\text{ ppm}$ ซึ่ง **ทะลุเพดานการวัดของเซนเซอร์ MQ-3 ($25\text{–}500\text{ ppm}$) และ CCS811 ($1,187\text{ ppb}$) ไปไกลมากจนเซนเซอร์อิ่มตัว (Saturated)!** การใช้คณิตศาสตร์คำนวณย้อนกลับก่อนหยดสารจริงด้วยไมโครปิเปตต์ระดับ $5\text{–}100\,\mu\text{L}$ จะช่วยให้ความเข้มข้นตกอยู่ในช่วง Linear Dynamic Range ของเซนเซอร์พอดี!

#### ข. สมการพลศาสตร์การถ่ายเทอากาศและเวลาคืนตัว ($t_{90}, t_{10}$ CSTR Model)
เมื่อเปิดพัดลมระบายอากาศ (Purge Stage) ที่มีอัตราไหลเชิงปริมาตร $Q$ ($\text{L/min}$) ผ่านกล่องเซนเซอร์ปริมาตร $V_B$ ($\text{L}$) โดยสมมติการผสมแบบสม่ำเสมอ (Well-Mixed CSTR) สมการอนุพันธ์มวลสารคือ:
$$V_B \frac{dC(t)}{dt} = -Q \cdot C(t) \implies C(t) = C_{\text{peak}} \, e^{-t / \tau}, \qquad \tau = \frac{V_B}{Q}$$
ดังนั้น เวลาทางทฤษฎีที่ความเข้มข้นจะลดลงเหลือ $10\%$ ($t_{10,\text{gas}}$) และลดลงเข้าเกต $\pm 5\%$ ($t_{05,\text{gas}}$) คือ:
$$t_{10,\text{expected}} = \tau \ln(10) \approx 2.303 \frac{V_B}{Q}, \qquad t_{\text{desorb}} = t_{10,\text{measured}} - t_{10,\text{expected}}$$
ค่าผลต่าง $t_{\text{desorb}}$ ที่วัดได้จริงเทียบกับค่าทฤษฎี $2.303(V_B/Q)$ จะเป็นตัวชี้วัดทางฟิสิกส์ของ **เวลาการคายซับพื้นผิว (Surface Desorption Lag)** ของก๊าซแต่ละชนิดบนขดลวด $\text{SnO}_2$ (เช่น ทินเนอร์มีมวลโมเลกุลสูงกว่าแอลกอฮอล์ จึงมี $t_{\text{desorb}}$ ยาวนานกว่า) ซึ่งสามารถนำไปเขียนอภิปรายผลในบทที่ 4 ได้อย่างทรงพลัง!

---

### 3.4 ปัญหาความแม่นยำ ADC ของ ESP32 และข้อมูลโมเดลเดิม (Findings M-03 & M-04)

- **Finding M-03 (`analogRead` vs eFuse Calibration):** ใน [voc_esp32.ino](file:///Users/urworld/paper_sensor_VOC/hardware/firmware/voc_esp32/voc_esp32.ino#L615-L631) ใช้ `analogRead(pin)` แล้วหาร `4095 * 3.3V` ซึ่งวงจร SAR ADC ของ ESP32 ที่ `ADC_11db` มีความเพี้ยนไม่เป็นเชิงเส้นสูงมากที่ปลายย่าน ($<150\text{ mV}$ และ $>2.45\text{ V}$) ควรเปลี่ยนไปใช้ **`analogReadMilliVolts(pin)`** ของ ESP-IDF ซึ่งดึงค่าสอบเทียบ Two-Point / Curve Fitting จาก eFuse ของชิปแต่ละตัวโดยตรง
- **Finding M-04 (หลักฐานว่าโมเดล `voc_model.pkl` เดิมใช้งานวิจัยต่อไม่ได้):** จากการตรวจ [model_meta.json](file:///Users/urworld/paper_sensor_VOC/vocs-website/backend/model_meta.json#L24-L37) พบว่าค่า Feature Importance ของโมเดลปัจจุบันมาจาก `no2 (19.43%) + mics_co (9.77%) + nh3 (9.46%) = 38.66%` (ซึ่งเป็นสัญญาณลอยก่อนใส่ Pull-up) และมาจาก `rh (18.72%) + temp (17.46%) = 36.18%` รวมกันถึง **`74.84%`** จึงยืนยันการตัดสินใจล้างชุดข้อมูลก่อนวันที่ 12 ธ.ค. 2026 ทิ้งทั้งหมดว่าเป็นสิ่งที่ถูกต้อง 100%

---

## 4. สถาปัตยกรรมการทดลองและโมเดล Multi-Output Regression + TinyML (ตามคำแนะนำอาจารย์)

เพื่อตอบโจทย์ของอาจารย์ที่ปรึกษาที่ต้องการให้ทำ **Regression ที่ระบุได้ทั้งว่ามีสารใดบ้างในอากาศและแต่ละสารมีปริมาณเท่าไร (แม้เป็นอากาศผสม)** พร้อมเปรียบเทียบชุดเซนเซอร์ `PROTO` กับชุดใหม่ `Rev A` (Massmore):

### 4.1 การแปลงฟีเจอร์เชิงฟิสิกส์ (Physics-Informed Log-Ratio Feature Engineering)

ตามสมการ Power-Law ของเซนเซอร์กึ่งตัวนำโลหะออกไซด์ (Clifford-Tuma Model):
$$\frac{R_s}{R_0} = \left(1 + \sum_{k=1}^{K} \alpha_k C_k^{\beta_k}\right)^{-\gamma}$$
สำหรับสารเดี่ยว $\frac{R_s}{R_0} \approx A \cdot C^B \implies \ln\left(\frac{R_s}{R_0}\right) = \ln A + B \ln C$  
ดังนั้น แทนที่จะป้อนค่าดิบ `ADC` หรือ `mV` เข้าโมเดล ให้สร้างเวกเตอร์ฟีเจอร์มาตรฐาน $\mathbf{x} \in \mathbb{R}^d$ ดังนี้:

1. **Log-Normalized Resistance Ratios (ตัดอิทธิพล Baseline Drift รายวัน):**
   $$x_i = -\ln\left(\frac{R_{s,i}}{R_{\text{clean},i}}\right) \quad \text{(มีค่าเป็น } 0 \text{ ในอากาศสะอาด และเป็นบวกเมื่อความต้านทานลดลงจากก๊าซรีดิวซ์)}$$
2. **Kinetic Transient Features (ช่วยแยกสารที่มีค่า Steady-state คล้ายกัน):** อัตราการพุ่งขึ้นช่วงต้น $\left.\frac{\Delta x_i}{\Delta t}\right|_{0\to 15\text{s}}$
3. **Environmental Compensation (ป้องกันโมเดลจำอุณหภูมิห้องแทนกลิ่น):** **ห้าม** ป้อน `temp` และ `rh` ดิบเป็นฟีเจอร์หลักโดยไม่ควบคุม แต่ให้นำ `temp, rh` มาชดเชยค่า Baseline $R_{\text{clean}}(T, RH)$ ตามสัมประสิทธิ์อุณหภูมิ/ความชื้นก่อนเข้าโมเดล

### 4.2 เทคนิคพิเศษสำหรับชุดเซนเซอร์ใหม่ `Rev A` (Massmore BOM)

ชุดอุปกรณ์ใหม่ที่คุณสั่งจาก Massmore ([upgrade_VOC_box.md](file:///Users/urworld/paper_sensor_VOC/docs/product/upgrade_VOC_box.md): `BME690 + SPS30 + SCD41 + SHT41-F + MiCS-6814 + ADS1115 + INA226 + LR7843`) จะถอดเซนเซอร์ตระกูล MQ ทั้ง 4 ตัวออก  
> [!TIP]
> **ข้อเสนอแนะสำคัญทางงานวิจัยสำหรับ `BME690`:** หากอ่านค่า `gas_resistance` ของ `BME690` ที่อุณหภูมิฮีตเตอร์คงที่ค่าเดียว คุณจะได้ข้อมูลก๊าซจาก `BME690` เพียง **1 มิติ** (รวมกับ `MiCS-6814` อีก 3 ช่องเป็น 4 มิติ) ซึ่งอาจแยกสารผสม `Alcohol + Thinner` ได้ยากกว่า MQ 4 ตัว แต่ `BME690` มีความสามารถระดับงานวิจัยคือ **Heater Temperature Modulation (ตั้งโปรไฟล์สแกนอุณหภูมิฮีตเตอร์หลายขั้นใน 1 รอบการวัด เช่น $150\,^\circ\text{C}, 230\,^\circ\text{C}, 310\,^\circ\text{C}, 390\,^\circ\text{C}$)** เนื่องจากสาร VOC แต่ละชนิดมีอุณหภูมิออกซิเดชันสูงสุดต่างกัน การสแกน 4–6 อุณหภูมิจะเปลี่ยน `BME690` ตัวเดียวให้กลายเป็น **Virtual 6-Sensor Array** ที่ทั้งประหยัดไฟ เสถียร และแม่นยำกว่าชุด MQ เดิมอย่างก้าวกระโดด!

### 4.3 โครงสร้างโมเดล Multi-Output Regression และการเปรียบเทียบ 4 โมเดล (Model Matrix)

กำหนดเวกเตอร์ผลลัพธ์เป้าหมาย (Target Vector) สำหรับทุกตัวอย่างข้อมูลเป็นความเข้มข้นสมมูลไม่ติดลบของสารทั้ง 4 ชนิดพร้อมกัน:
$$\mathbf{y} = \begin{bmatrix} y_{\text{Alcohol}} & y_{\text{Thinner}} & y_{\text{Ammonia}} & y_{\text{Powder\_PM}} \end{bmatrix}^T \in \mathbb{R}_{\ge 0}^4$$

- **กรณีอากาศสะอาด (`Ambient`):** $\mathbf{y} = [0,\; 0,\; 0,\; 0]^T$
- **กรณีสารเดี่ยว (เช่น ทินเนอร์ $288\text{ ppm}$):** $\mathbf{y} = [0,\; 288,\; 0,\; 0]^T$
- **กรณีสารผสม (เช่น Mix 2: ทินเนอร์ $115\text{ ppm}$ + แอลกอฮอล์ $330\text{ ppm}$):** $\mathbf{y} = [330,\; 115,\; 0,\; 0]^T$
- **เกณฑ์ตัดสินว่ามีสารชนิดที่ $k$ อยู่หรือไม่ (Presence Detection Gate):** มีสาร $k$ เมื่อ $\hat{y}_k > \tau_{\text{LOD},k}$ (Limit of Detection ที่คำนวณจาก $3\sigma_{\text{blank}}$ ของอากาศสะอาด!)

| โมเดลที่เปรียบเทียบในบทที่ 4 | สถาปัตยกรรม | จุดประสงค์ในการวิจัย | รันบนอุปกรณ์ใด |
|---|---|---|---|
| **M1: Multi-Output Random Forest** | `MultiOutputRegressor(RandomForestRegressor)` | Baseline ฝั่ง Tree Ensemble + วิเคราะห์ความสำคัญของหัววัด | Python / Cloud |
| **M2: PCA + Multi-Output SVR** | `StandardScaler -> PCA -> SVR(kernel='rbf')` | เทียบตามแนวทางเปเปอร์อ้างอิง Xu et al. (*IEEE Sensors J.*, 2022) | Python / Cloud |
| **M3: Multi-Output MLP (Float32)** | `Input(d) -> Dense(32, ReLU) -> Dense(16, ReLU) -> Dense(4, ReLU)` | โมเดลโครงข่ายประสาทเทียมเต็มความละเอียด (ReLU ชั้นท้ายบังคับค่า $\hat{\mathbf{y}} \ge 0$) | Python / Cloud |
| **M4: Quantized TinyML (`int8`)** | แปลง M3 ด้วย Post-Training Full Integer Quantization (`TFLite Micro`) | วัดผลกระทบของ Quantization ($\Delta R^2, \Delta\text{RMSE}$), เวลาประมวลผล ($\mu\text{s}$), และ RAM/Flash บน `ESP32-WROOM-32` เทียบกับ `ESP32-S3` (`ESP-NN` SIMD) | On-Device (`ESP32` / `ESP32-S3`) |

**เมทริกซ์การเก็บข้อมูลขั้นต่ำเพื่อให้พล็อตกราฟ Regression ($R^2$, RMSE, Parity Plot) ได้สมบูรณ์:**
- สารเดี่ยว 4 ชนิด $\times$ **3 ระดับความเข้มข้น (`Low`, `Med`, `High`)** = 12 สภาวะ + อากาศสะอาด (`Zero`) + สารผสม 3 คู่ (`Dust+Thinner`, `Thinner+Alcohol`, `Alcohol+Ammonia`) = รวม 16 สภาวะ
- เก็บซ้ำอย่างน้อย **3 Sessions (ต่างช่วงเวลา/ต่างวัน)** และแบ่งข้อมูลด้วย **`Leave-One-Session-Out Cross-Validation (LOSO-CV)`** (เทรน 2 Sessions ทดสอบบน 1 Session ที่โมเดลไม่เคยเห็นเลย) เพื่อตัดปัญหา Temporal Data Leakage 100%

---

## 5. รายงานตรวจสอบช่องโหว่ระบบ ความปลอดภัย และหนี้ทางเทคนิค (System Vulnerability & Technical Debt Audit)

จากการตรวจสอบซอร์สโค้ดแบบ Source-First ตามขอบเขตที่ตกลงกัน (ระบบ Cloud บน Vercel + Render โดยต้องการล็อกสิทธิ์ข้อมูลวิจัย/Export และเปิด TLS บน ESP32) พบรายการที่ต้องแก้ไขเรียงตามระดับความรุนแรงดังนี้:

### 5.1 ด้านความปลอดภัยและขอบเขตความเชื่อถือ (Security & Trust Boundaries)

| รหัส | ระดับ | จุดที่พบในซอร์สโค้ด | รายละเอียดช่องโหว่และผลกระทบ | แนวทางแก้ไขที่เล็กและตรงจุดที่สุด (Smallest Effective Fix) |
|---|---|---|---|---|
| **SEC-01** | **High** | [main.py](file:///Users/urworld/paper_sensor_VOC/vocs-website/backend/main.py#L2027-L2035), [main.py](file:///Users/urworld/paper_sensor_VOC/vocs-website/backend/main.py#L3288-L3316), [training.py](file:///Users/urworld/paper_sensor_VOC/vocs-website/backend/routers/training.py#L130-L135), [operational.py](file:///Users/urworld/paper_sensor_VOC/vocs-website/backend/routers/operational.py#L49-L115), [ota.py](file:///Users/urworld/paper_sensor_VOC/vocs-website/backend/routers/ota.py#L241-L246) | **Unauthenticated Read & Research Data Exposure บน Cloud สาธารณะ:** แม้ `/api/export/csv` จะล็อก JWT แล้ว แต่ Endpoints ดึงข้อมูลวิจัยและสถานะระบบจำนวนมากยังเปิด Public โดยไม่มี `Depends(get_current_user)` เช่น `/api/experiment/persisted-state`, `/api/experiment/export/xlsx`, `/api/experiment/export/ml-csv`, `/api/training/sessions`, `/api/dashboard/latest`, `/api/dashboard/history`, `/api/alerts`, `/api/devices`, `/api/ota/history`, `/api/metrics`, `/metrics` และ `/api/model/status` (ซึ่งเปิดเผย Path ไฟล์ภายในเซิร์ฟเวอร์ `MODEL_PATH`) รวมถึง `/api/active-session` ที่ไม่ตรวจ `X-Device-Token` | เพิ่ม `Depends(require_roles("admin", "engineer", "operator", "viewer"))` บน Read/Dashboard APIs, จำกัด Export ข้อมูลวิจัยเฉพาะ `("admin", "engineer", "viewer")`, ซ่อน `MODEL_PATH` จาก `/api/model/status`, บังคับ `X-Device-Token` บน `/api/active-session` (หรือยุบรวมเข้าผลตอบกลับของ `/api/ingest` ตาม `CORE_SPEC`), และล็อก `/metrics` ด้วย Bearer/Admin token |
| **SEC-02** | **High** | [voc_esp32.ino](file:///Users/urworld/paper_sensor_VOC/hardware/firmware/voc_esp32/voc_esp32.ino#L541-L552) | **ESP32 ปิดการตรวจใบรับรอง TLS (`client.setInsecure()`) ใน `beginApi()`:** ทุกการส่งข้อมูล `/api/ingest`, การรับคำสั่งพัดลม `fan_control`, และการดึง `/api/device-command` ไม่ตรวจใบรับรองเซิร์ฟเวอร์ ทำให้ผู้โจมตีในเครือข่าย Wi-Fi เดียวกัน (เช่น Wi-Fi มหาวิทยาลัย/โรงงาน) ทำ MITM ดักขโมย `X-Device-Token` และฉีดคำสั่งเปิด-ปิดพัดลมหรือสั่งรีบูตได้ ทั้งที่มี `OTA_ROOT_CA_BUNDLE` ([ota_ca_bundle.h](file:///Users/urworld/paper_sensor_VOC/hardware/firmware/voc_esp32/ota_ca_bundle.h)) อยู่ในโปรเจกต์แล้ว | เปลี่ยน `client.setInsecure()` ใน `beginApi()` เป็น `client.setCACert(OTA_ROOT_CA_BUNDLE)` ภายใต้แฟล็ก `#if API_TLS_VERIFY` (ค่าเริ่มต้น `1`) และซิงก์เวลา NTP ตอนบูตเพื่อให้ตรวจอายุใบรับรอง X.509 ได้ถูกต้อง |
| **SEC-03** | **Medium** | [voc_esp32.ino](file:///Users/urworld/paper_sensor_VOC/hardware/firmware/voc_esp32/voc_esp32.ino#L1417-L1425), [ota.py](file:///Users/urworld/paper_sensor_VOC/vocs-website/backend/routers/ota.py#L148-L160) | **Device Token รั่วใน URL Query String ระหว่าง OTA + ไม่ตรวจ Hash ไบนารีบนบอร์ด:** `performCloudOTA()` ต่อท้าย `?token=<DEVICE_TOKEN>` เข้าไปใน URL ทั้งที่ใช้ `httpUpdate.setAuthorization(...)` อยู่แล้ว ทำให้ความลับถูกบันทึกลง HTTP Access Logs ของ Proxy/Render นอกจากนี้ `ota.py` ตั้งชื่อตัวแปร `signature_ecdsa` แต่ใช้ `HMAC-SHA256` และฝั่ง ESP32 ไม่ได้ตรวจค่า `SHA-256` ของไบนารีเทียบกับ Manifest ก่อนแฟลช | ลบบรรทัดที่ต่อ `?token=` ใน URL ออก (ส่งผ่าน Header `Authorization` หรือ `X-Device-Token` เท่านั้น) และส่งค่า `sha256` ใน `resp_doc["ota"]["sha256"]` ให้ ESP32 ตรวจสอบด้วย `Update.setMD5` / SHA-256 stream check ก่อนคอมมิตพาร์ทิชัน |
| **SEC-04** | **Medium** | [voc_esp32.ino](file:///Users/urworld/paper_sensor_VOC/hardware/firmware/voc_esp32/voc_esp32.ino#L795-L825), [voc_esp32.ino](file:///Users/urworld/paper_sensor_VOC/hardware/firmware/voc_esp32/voc_esp32.ino#L998-L1032) | **ส่งรหัสผ่าน Captive Portal มหาวิทยาลัยผ่าน `http://` เปล่า + เปิด Web OTA Port 80 ตลอดเวลา:** หากมีผู้ตั้ง Evil-Twin Hotspot ชื่อ `@NU-WiFi` บอร์ดจะยิง `NU_USERNAME` และ `NU_PASSWORD` แบบไม่เข้ารหัสไปให้ทันที และหน้า Web OTA บนพอร์ต 80 ใช้ HTTP Basic Auth ซึ่งถอดรหัส Base64 บน LAN ได้ | ใช้บัญชีเครือข่ายเฉพาะอุปกรณ์ IoT (ห้ามใช้รหัสผ่านหลักของนักศึกษา) หรือใช้ HTTPS endpoint ของ Captive Portal พร้อมตรวจใบรับรอง และเปิด Local Web OTA เฉพาะช่วง 5 นาทีแรกหลังกดปุ่ม/รีบูต หรือเมื่อได้รับคำสั่ง `ENABLE_LOCAL_OTA` จากผู้ดูแล |
| **SEC-05** | **Medium** | [line.py](file:///Users/urworld/paper_sensor_VOC/vocs-website/backend/routers/line.py#L101-L130) | **ใครก็ได้ที่แอด LINE OA สามารถพิมพ์ `BIND BOX-001` เพื่อดักรับ Alert ภายในได้:** ไม่มีรหัสยืนยัน (Pairing Code) หรือขั้นตอนให้ Admin กดอนุมัติ Subscriber ใหม่ | เพิ่มสถานะ `is_approved = FALSE` เมื่อผู้ใช้พิมพ์ `BIND` ครั้งแรก แล้วให้ Admin กดอนุมัติในหน้า Settings ของเว็บก่อนเริ่มส่งข้อความแจ้งเตือนจริง (ช่วยป้องกันโควตา LINE 500 ข้อความ/เดือนถูกผลาญด้วย) |

### 5.2 ด้านความถูกต้องของข้อมูลและสถาปัตยกรรม (Data Integrity & Architecture Gaps)

| รหัส | ระดับ | จุดที่พบในซอร์สโค้ด | รายละเอียดปัญหา | แนวทางแก้ไข |
|---|---|---|---|---|
| **ARCH-01** | **High** | [experiment_excel.py](file:///Users/urworld/paper_sensor_VOC/vocs-website/backend/experiment_excel.py#L38-L246), [main.py](file:///Users/urworld/paper_sensor_VOC/vocs-website/backend/main.py#L3288-L3316) | **Backend Excel/CSV Export ยังส่งออกข้อมูลจำลอง (Hardcoded Mock Data):** เมื่อวันที่ 8 ธ.ค. มีการลบค่าจำลองออกจาก `ExperimentPaperTables.jsx` ฝั่งหน้าเว็บแล้ว แต่ API ฝั่ง Backend (`/api/experiment/tables`, `/api/experiment/export/xlsx`, `/api/experiment/export/ml-csv`) ยังเรียก `get_default_experiment_sheets()` ที่ฝังค่าสมมติ (`380, 420`, `ALCOHOL 96.4%`) ไว้ตายตัว ขัดกับกฎ Zero-Hardcode | ปรับ `experiment_excel.py` ให้ดึงข้อมูลจริงจาก `maintenance_state` (`experiment_user_state`) และตาราง `sensor_readings` / `training_sessions` ใน PostgreSQL เท่านั้น หากยังไม่มีข้อมูลให้คืนตารางว่าง |
| **ARCH-02** | **Medium** | [train_model.py](file:///Users/urworld/paper_sensor_VOC/vocs-website/ml/train_model.py#L32-L43), [train_model.py](file:///Users/urworld/paper_sensor_VOC/vocs-website/ml/train_model.py#L248-L256), [ota.py](file:///Users/urworld/paper_sensor_VOC/vocs-website/backend/routers/ota.py#L138-L141) | **Pipeline เทรนโมเดลและที่เก็บไฟล์ OTA บน Render ไม่สอดคล้องกับ Production:** `train_model.py` เรียก `/api/export/csv` และ `/api/model/reload` โดยไม่ส่ง Token จึงถูกปฏิเสธด้วย HTTP `401/403` และไฟล์เฟิร์มแวร์ `.bin` ที่อัปโหลดผ่าน `/api/ota/upload` ถูกเขียนลงดิสก์ชั่วคราวของคอนเทนเนอร์ Render ซึ่งจะหายไปทุกครั้งที่ Render รีสตาร์ตหรือ Deploy ใหม่ | ให้ `train_model.py` อ่าน `ADMIN_API_KEY` / JWT จาก Environment Variable และเก็บไบนารีเฟิร์มแวร์/โมเดล TFLite ขนาดเล็กในตาราง PostgreSQL (`BYTEA`) หรือ Object Storage แทนดิสก์ชั่วคราวบน Render |
| **ARCH-03** | **Medium** | [init.sql](file:///Users/urworld/paper_sensor_VOC/vocs-website/backend/init.sql), [main.py](file:///Users/urworld/paper_sensor_VOC/vocs-website/backend/main.py#L3006), `docs/testing/` | **สคีมาฐานข้อมูลยังไม่รองรับเซนเซอร์ชุดใหม่ `Rev A` + เอกสาร SOP หาย + มีไฟล์ค้างใน Git:** ตาราง `sensor_readings` ยังล็อกคอลัมน์เฉพาะ `PROTO` (`mq2..nh3`) ยังไม่มี `hw_rev` และ `raw_json / cal_json (JSONB)` สำหรับเก็บค่า `BME690` Multi-heater, `SPS30` (`PM1/PM4`), `SCD41` (`true CO2`), `INA226` นอกจากนี้ไฟล์ `EXPERIMENTAL_PLAN.md` และ `DUAL_CHAMBER_EXPERIMENT_GUIDE.md` ที่อ้างถึงใน Logbook ไม่มีอยู่ใน `docs/testing/` และมีไฟล์แก้ค้าง Uncommitted 12 ไฟล์ใน Git | เพิ่ม Migration เพิ่มคอลัมน์ `hw_rev TEXT DEFAULT 'PROTO'`, `raw_payload JSONB`, `cal_payload JSONB`, สร้างเอกสาร SOP การทดลอง Dual-Chamber ฉบับอัปเดตสมการใหม่ไว้ใน `docs/testing/`, และตรวจรับ Commit งานค้าง 12 ไฟล์ให้เรียบร้อย |
| **ARCH-04** | **Low** | [emissions.py](file:///Users/urworld/paper_sensor_VOC/vocs-website/backend/routers/emissions.py#L38-L83), [voc_esp32.ino](file:///Users/urworld/paper_sensor_VOC/hardware/firmware/voc_esp32/voc_esp32.ino) | **ข้อความ CEMS ใน Emissions ขัดกับ Non-claims + ขนาดพาร์ทิชัน ESP32:** ใน `emissions.py` ยังมีข้อความอ้างอิง *"CEMS / Statutory Emission Permits"* ซึ่งขัดกับข้อห้ามกล่าวอ้างใน `CORE_SPEC.md` ข้อ 1.3 และเฟิร์มแวร์ `voc_esp32.ino` ใช้พื้นที่ไป `94.25%` ของพาร์ทิชันมาตรฐาน ไม่พอใส่ `TFLite Micro` | เปลี่ยนคำอธิบายในหน้า Emissions เป็น *"Estimated Emission Index (Internal Reference)"* และแฟลชบอร์ด ESP32 แบบ USB ครั้งเดียวด้วยพาร์ทิชัน `Minimal SPIFFS (1.9MB APP with OTA)` |

---

## 6. แผนการดำเนินงานต่อตามลำดับขั้น (Step-by-Step Execution Roadmap)

แผนนี้จัดลำดับตามสายงานวิกฤต (Critical Path) เพื่อให้คุณใช้เวลาระหว่าง **รอชิ้นส่วนใหม่จาก Massmore และรอคำตอบเรื่อง `ESP32-S3` จากโรงงาน** ได้คุ้มค่าที่สุด โดยไม่ทำงานซ้ำซ้อน:

```mermaid
flowchart LR
    P0["Phase 0 (ทันที): ปิดงานค้าง Git + แก้สมการวงจร 4 ไฟล์ + ปิดช่องโหว่ SEC-01..05"] --> P1["Phase 1 (ฮาร์ดแวร์ PROTO): ใส่ Pull-up MiCS 100k/47k + แยกรางไฟ 5V พัดลม + แฟลช min_spiffs"]
    P1 --> P2["Phase 2 (เก็บข้อมูลวิจัย PROTO): ทดลอง Dual-Chamber 3 ระดับความเข้มข้น + สารผสม (>=3 Sessions)"]
    P2 --> P3["Phase 3 (ML & TinyML): เทรน Multi-Output Regression (RF vs SVR vs MLP) + รัน TFLite int8 บน ESP32"]
    P3 --> P4["Phase 4 (เมื่อของใหม่มาถึง): ประกอบชุด Rev A (BME690 Multi-Heater + SPS30 + ESP32-S3) เก็บข้อมูลเทียบ"]
    P4 --> P5["Phase 5 (สรุปเล่ม & Field Check): วิเคราะห์ผลเทียบ PROTO vs Rev A + ทดสอบภาคสนามข้างท่อปล่อง"]
```

### Phase 0: ชำระหนี้ทางเทคนิค แก้สมการคณิตศาสตร์ และปิดช่องโหว่ระบบ (ทำได้ทันทีบนซอฟต์แวร์)
1. **เคลียร์และ Commit 12 ไฟล์ที่ค้างใน Working Tree** (ระบบตรวจจับ Sensor Rail Fault `0 ADC / 0 mV` และ `ExperimentPaperTables.jsx` Zero-Hardcode) พร้อมบันทึก Logbook
2. **แก้สมการฟิสิกส์วงจรในโค้ดทั้ง 4 จุด** ([ppmConverter.js](file:///Users/urworld/paper_sensor_VOC/vocs-website/frontend/src/utils/ppmConverter.js), [DataCollection.jsx](file:///Users/urworld/paper_sensor_VOC/vocs-website/frontend/src/pages/DataCollection.jsx), [ExperimentPaperTables.jsx](file:///Users/urworld/paper_sensor_VOC/vocs-website/frontend/src/pages/ExperimentPaperTables.jsx), [experiment_excel.py](file:///Users/urworld/paper_sensor_VOC/vocs-website/backend/experiment_excel.py)) ให้คำนึงถึงตัวแบ่งแรงดัน `10kΩ / 15kΩ` ($V_{\text{AOUT}} = \frac{5}{3}V_{\text{ADC}}$), สมการ Pull-up ของ MiCS-6814, การคำนวณ $C_{\text{expected}}\,(\text{ppm}, \text{mg/m}^3)$ จากปริมาตรกล่องจริง และลบข้อมูลจำลองออกจาก `experiment_excel.py`
3. **อัปเกรดความปลอดภัยและความพร้อมของสคีมาฐานข้อมูล:**
   - ล็อก JWT RBAC บน Read/Export APIs ทั้งหมดตามรายการ `SEC-01`, เปิด `setCACert(OTA_ROOT_CA_BUNDLE)` ใน `beginApi()` ของ ESP32 (`SEC-02`), และนำ `?token=` ออกจาก URL ของ OTA (`SEC-03`)
   - เพิ่ม DB Migration รองรับ `hw_rev` (`PROTO_WROOM32`, `REVA_WROOM32`, `REVA_S3`), `raw_payload JSONB`, และเวกเตอร์ความเข้มข้นเป้าหมาย 4 สาร (`target_concentrations JSONB`) สำหรับงาน Multi-Output Regression

### Phase 1: ปรับปรุงฮาร์ดแวร์ `PROTO` ให้สมบูรณ์ทางไฟฟ้า (ระหว่างรอของใหม่)
1. **แก้ไขวงจร `MiCS-6814` บนบอร์ดทดลอง:** ถอดตัวแบ่ง `10k/15k` เดิมของช่อง MiCS ออก แล้วต่อตัวต้านทาน Pull-up ขึ้นไฟเลี้ยงนิ่ง $3.3\text{ V}$ (`CO: 100kΩ–220kΩ`, `NH3: 100kΩ`, `NO2: 22kΩ–47kΩ` พร้อมตัวเก็บประจุ $100\text{ nF}$ กรองสัญญาณรบกวน) เข้าขา `A0, A1, A2` ของ `ADS1115`
2. **แยกรางไฟเลี้ยง 5V DC:** แยกแหล่งจ่ายไฟ `5V` ของพัดลมทั้ง 3 ตัวและบอร์ดรีเลย์ออกจากราง `5V` ที่เลี้ยงฮีตเตอร์เซนเซอร์ `MQ / MiCS / PMS5003` โดยเชื่อม `GND` ร่วมกันจุดเดียว (Star Ground) เพื่อตัดปัญหาแรงดันฮีตเตอร์ตกเมื่อเปิดพัดลม
3. **เปลี่ยน `analogRead` เป็น `analogReadMilliVolts`** ใน `voc_esp32.ino` และแฟลชผ่านสาย USB ครั้งเดียวด้วยพาร์ทิชัน **`Minimal SPIFFS (1.9MB APP with OTA)`** เพื่อเปิดพื้นที่ Flash ว่างกว่า $700\text{ KB}$ รองรับ `TFLite Micro`

### Phase 2: ดำเนินการทดลองเก็บชุดข้อมูลมาตรฐานบน `PROTO` (Dual-Chamber Multi-Dose Protocol)
1. **วัดปริมาตรจริงของ `Chamber A`, `Chamber B` และอัตราไหลพัดลม $Q$** เพื่อล็อกตัวเลขคำนวณ $C_{\text{expected}}\,(\text{ppm})$ และ $t_{10,\text{expected}}$ ล่วงหน้าลงในเอกสาร SOP `docs/testing/DUAL_CHAMBER_REGRESSION_SOP.md`
2. **ล้างข้อมูลเก่าก่อน 12 ธ.ค. ออกจากชุดเทรน** แล้วรันการทดลองเก็บข้อมูลด้วยไมโครปิเปตต์ (3 ระดับความเข้มข้นต่อสาร $\times$ 4 สารเดี่ยว + อากาศสะอาด + 3 สารผสม $\times$ อย่างน้อย 3 Sessions ต่างเวลา/วัน) โดยบังคับผ่านเกต **Dynamic Baseline Gate ($\pm 5\%$)** ก่อนเริ่มรอบใหม่ทุกครั้ง

### Phase 3: พัฒนา Pipeline วิจัย Multi-Output Regression และรัน TinyML บน ESP32
1. **สร้างสคริปต์วิจัยใหม่ `vocs-website/ml/train_regression_benchmark.py`:**
   - คำนวณฟีเจอร์ $-\ln(R_s/R_{\text{clean}})$ + ฟีเจอร์ความชันช่วงต้น ($\Delta x / \Delta t$)
   - รันเปรียบเทียบ 4 โมเดล (`Multi-Output RF`, `PCA + SVR`, `Float32 MLP`, `Quantized int8 TFLite MLP`) ด้วย `Leave-One-Session-Out CV`
   - ส่งออกกราฟสำหรับใส่บทที่ 4 อัตโนมัติ: *Parity Plot (Predicted vs Expected ppm)*, *Residual Error Plot*, *LOD Table*, *Sensor Ablation Study* (พิสูจน์ว่าเซนเซอร์ตัวไหนช่วยแยกสารใดมากที่สุด เพื่อชี้เหตุผลการเปลี่ยนไปใช้ชุด `Rev A`)
2. **ฝัง `TFLite Micro` ลงในเฟิร์มแวร์ ESP32:** โหลดโมเดล `int8` พร้อม `manifest` (`scaler mean/std`, `R_clean`) ลงประมวลผลบนบอร์ดทุก 3 วินาที และทำ **Parity/Replay Test** เทียบผลลัพธ์จากบอร์ดจริงกับ Python ว่าคลาดเคลื่อนตรงกันไม่เกินเกณฑ์ที่กำหนด

### Phase 4: อัปเกรดและทดสอบเปรียบเทียบชุดฮาร์ดแวร์ใหม่ `Rev A` (Massmore + `ESP32-S3`)
1. เมื่อของจาก Massmore มาถึง ให้ประกอบชุด `Rev A` (`BME690` โหมด Multi-Step Heater Temperature Profile + `SPS30` + `SCD41` + `SHT41-F` + `MiCS-6814/ADS1115` ผ่าน `TCA9548A` + มอนิเตอร์ไฟด้วย `INA226` + ขับพัดลม PWM ด้วย `LR7843`)
2. หากทางโรงงานอนุมัติ **`ESP32-S3`** ให้ย้ายโค้ดขึ้น `ESP32-S3` พร้อมเปิดชุดคำสั่งเวกเตอร์ `ESP-NN` เพื่อวัดความเร็ว Inference เทียบกับ `ESP32-WROOM-32` เดิม
3. รันโปรโตคอลทดลอง Dual-Chamber ชุดเดียวกัน (ติดป้าย `hw_rev = REVA`) เพื่อสร้าง **ตารางเปรียบเทียบหัวใจของงานวิจัย: `PROTO` vs `Rev A`** ทั้งด้านเสถียรภาพ Baseline, อัตราการกินพลังงาน (วัดจริงจาก `INA226`!), เวลาคืนตัว $t_{10}$, และค่าความแม่นยำ $R^2 / \text{RMSE}$

### Phase 5: ทดสอบความสอดคล้องภาคสนามและสรุปผลเล่มวิจัย
1. นำกล่องไปทดสอบแบบ *Extractive Side-Stream Sampling* นอกท่อปล่องหน้างานโรงงาน (เพื่อยืนยันความเสถียรของระบบความปลอดภัยแทร็กที่ 1 ในสภาพแวดล้อมจริง)
2. สรุปผลการทดลองครบทั้ง 4 คำถามวิจัย (RQ1–RQ4) ลงในเล่มรายงานและสไลด์ป้องกันโปรเจกต์
