# 🧠 สถาปัตยกรรมระบบ Adaptive E-Nose และการออกแบบโมเดล Machine Learning / TinyML

> **เอกสารฉบับรวม (Consolidated Architecture & ML Guide — อัปเดต 14 ธันวาคม 2569):**
> ยุบรวมเนื้อหาทั้งหมดจาก `docs/architecture/adaptive_enose_analysis.md` และ `docs/ml/ml_model_analysis.md` เข้าไว้ด้วยกัน พร้อมปรับปรุงสมการวิศวกรรมคุณลักษณะ (Feature Engineering), การแก้ปัญหา Data Leakage และการต่อยอดสู่ **Multi-Output Concentration Regression + Zero-Dependency `int8` TinyML** ให้สอดคล้องกับโค้ดจริงใน `vocs-website/ml/`

---

## 1. แนวคิดหลักของ Adaptive E-Nose Platform (Retrain & OTA Architecture)

โรงงานแต่ละแห่งใช้ตัวทำละลาย สีฝุ่น และสภาพแวดล้อม (อุณหภูมิ/ความชื้นพื้นหลัง) แตกต่างกัน อีกทั้งเซนเซอร์ตระกูล MOX มีค่าความต้านทานพื้นฐาน ($R_0$) เฉพาะตัวและเกิดการเสื่อมสภาพตามเวลา (Sensor Drift) โครงการจึงออกแบบเป็น **Adaptive E-Nose Platform** ที่สามารถเก็บข้อมูลหน้างาน ติดป้ายกำกับ/ปริมาตรสาร ฝึกสอนโมเดลใหม่บนเซิร์ฟเวอร์ และอัปเดตกลับลงกล่อง ESP32 ได้:

```text
┌───────────────────────────┐    HTTPS REST API     ┌──────────────────────────────────────┐
│  📦 ESP32 Sensor Box      │ ────────────────────→ │  🌐 FastAPI + PostgreSQL + ML Engine │
│  (Firmware v1.3.0+)       │   POST /api/ingest    │                                      │
│  • อ่านเซนเซอร์ 8 หัววัด   │                       │  • เก็บ Raw + Calibrated Telemetry   │
│  • ตรวจ Fault / Rail Gate │                       │  • UI คุมพัดลม 3 ตัว & ติดป้าย Session│
│  • Hybrid Safety L1/L2/L3 │ ←──────────────────── │  • เทรน RF / SVR / MLP (GroupKFold)  │
│  • รัน TinyML int8 บนชิป  │   TLS Verified OTA    │  • Export int8 C++17 Header / .bin   │
└───────────────────────────┘                       └──────────────────────────────────────┘
```

### 1.1 ความท้าทายทางวิศวกรรม 5 ข้อของระบบ Retrainable E-Nose และวิธีแก้ในระบบจริง

| ลำดับ | ปัญหาทางวิศวกรรม | ผลกระทบหากไม่ป้องกัน | วิธีแก้ที่นำมาใช้ในโปรเจกต์ |
|:---:|---|---|---|
| **1** | **วิธีส่งโมเดลกลับลง ESP32** | โมเดลกับโค้ด Preprocessing ไม่ตรงกัน หรือไฟดับระหว่างอัปเดตจนบอร์ดค้าง | ใช้ **Dual-Partition HTTPS Full Firmware OTA** ที่ฝังทั้ง `voc_tinyml_int8_model.h` และพารามิเตอร์ `StandardScaler` ไปพร้อมไบนารีเดียว มีระบบ Rollback อัตโนมัติ และตรวจใบรับรอง TLS Root CA + NTP Clock Sync *(ส่วน SPIFFS Model-as-Data ตามกรอบ OTA-TinyML เก็บเป็นแนวทางขยายผล)* |
| **2** | **Scaler Parameters ไม่ซิงก์กับโมเดล** | ค่า `mean / std` ของชุดข้อมูลรอบใหม่เปลี่ยน หากใช้ Scaler เดิมผลทำนายจะเพี้ยนทั้งหมด | สคริปต์ `train_regression_benchmark.py` พับค่า `FEATURE_MEAN[]`, `FEATURE_SCALE[]` และ `INPUT_QUANT_SCALE` ลงในไฟล์ Header เดียวกับน้ำหนักโมเดลทุกครั้งโดยอัตโนมัติ |
| **3** | **ความต่างระหว่างหัววัดและ Drift ข้ามเวลา** | เซนเซอร์รุ่นเดียวกันคนละตัวมีค่า ADC พื้นฐานต่างกัน โมเดลที่ฝึกจากค่า Raw ADC จะใช้งานข้ามวันไม่ได้ | บังคับคาลิเบรตค่าอากาศสะอาด ($R_{\text{clean}}$) ก่อนเริ่มรอบ และแปลงสัญญาณเป็นคุณลักษณะสัมพัทธ์ $-\ln(R_s / R_{\text{clean}})$ ก่อนเข้าโมเดลเสมอ |
| **4** | **การ Deploy โมเดลที่ฝึกจากข้อมูลผิดพลาด** | ผู้ใช้ติดป้ายผิดหรือข้อมูลมีเซนเซอร์หลุด ทำให้โมเดลความแม่นยำต่ำถูกส่งไปใช้งานจริง | คัดกรองแถวที่มีสถานะ `FAULT` / ADC ชนขอบออกก่อนเทรน ประเมินผลด้วย `GroupKFold(session_id)` และแสดงตารางค่า `MAE, RMSE, R²` (หรือ `Confusion Matrix / Macro-F1`) ให้วิศวกรตรวจสอบก่อนอนุมัติ Deploy |
| **5** | **ข้อจำกัดหน่วยความจำของ ESP32 (4 MB Flash / 520 KB SRAM)** | โมเดล Deep Learning ขนาดใหญ่ (เช่น CNN หลายชั้น) ใช้ RAM เกินพิกัดร่วมกับ Wi-Fi + TLS Stack | ใช้สถาปัตยกรรม **Compact MLP (`Dense 32 → ReLU → Dense 16 → ReLU → Linear/Softmax`)** บีบอัดน้ำหนักเป็น `int8_t` ใช้พื้นที่ Flash น้อยกว่า `10 KB` และ SRAM ระหว่างรันน้อยกว่า `1 KB` |

---

## 2. วิศวกรรมคุณลักษณะจากฟิสิกส์ของเซนเซอร์ก๊าซ MOX (Physics-Informed Feature Engineering)

### 2.1 ทำไมห้ามใช้ค่า Raw ADC สอนโมเดลโดยตรง
เซนเซอร์ก๊าซโลหะออกไซด์ (MOX) เช่น `MQ-2, MQ-3, MQ-8, MQ-135` และ `MiCS-6814` มีความต้านทานพื้นหลัง $R_0$ ต่างกันในแต่ละชิ้นงานและเลื่อนไหลตามอุณหภูมิ/ความชื้น แต่ความสัมพันธ์ระหว่างความต้านทาน $R_s$ กับความเข้มข้นของก๊าซ $C$ เป็นไปตามกฎกำลัง (Power-Law):

$$R_s = R_0 \cdot A \cdot C^{-\beta} \implies -\ln\left(\frac{R_s}{R_{\text{clean}}}\right) \propto \beta \ln(C)$$

ดังนั้น เมื่อคำนวณ $R_s$ ที่แท้จริงหลังชดเชยวงจรไฟฟ้าแล้ว:
1. **วงจร MQ (ชดเชย Voltage Divider `10kΩ/15kΩ`, $k = 0.6$, $R_{L,\text{eff}} = 7,142.86\,\Omega$):**
   $$V_{\text{AOUT}} = \frac{V_{\text{ADC}}}{0.6}, \qquad R_s = R_{L,\text{eff}} \cdot \frac{5.0 - V_{\text{AOUT}}}{V_{\text{AOUT}}}, \qquad \frac{R_s}{R_{\text{clean}}} = \frac{3.0 - V_{\text{ADC}}}{3.0 - V_{\text{ADC,clean}}} \cdot \frac{V_{\text{ADC,clean}}}{V_{\text{ADC}}}$$
2. **วงจร `MiCS-6814` + `ADS1115` (Pull-up แยกช่อง $R_p \in \{100\text{k}, 10\text{k}, 100\text{k}\}\,\Omega$, $R_{\text{in}} = 6.0\text{ M}\Omega$, Ratiometric $V_{\text{DD}}$ จากช่อง `A3`):**
   $$R_s = \left[\frac{V_{\text{DD}} - V_s}{R_p \cdot V_s} - \frac{1}{R_{\text{in}}}\right]^{-1}$$

### 2.2 ชุดคุณลักษณะมาตรฐานที่ใช้ในไปป์ไลน์วิจัย (`train_regression_benchmark.py`)
- **Log-Resistance Ratio Features (7 ช่องก๊าซหลัก):** $-\ln(R_s / R_{\text{clean}})$ ของ `MQ-2, MQ-3, MQ-8, MQ-135, MiCS-CO, MiCS-NO2, MiCS-NH3` (สำหรับช่อง Oxidizing เช่น `NO2` ที่ความต้านทานเพิ่มขึ้นเมื่อเจอก๊าซ ค่าเครื่องหมายติดลบจะสะท้อนทิศทางเคมีอย่างถูกต้องโดยไม่เสียข้อมูล)
- **Digital VOC & Particulate Features:** $\ln(1 + \text{TVOC})$, $\ln(1 + \text{PM}_{2.5})$, $\ln(1 + \text{PM}_{10})$ (หรือ `SPS30 / SCD41 / BME690` ในชุด `Rev A`)
- **Environmental Compensation Features:** อุณหภูมิ (`temp` °C) และความชื้นสัมพัทธ์ (`rh` %RH) เพื่อให้โมเดลชดเชยผลกระทบของไอน้ำและอุณหภูมิต่อพื้นผิว $\text{SnO}_2$
- **Temporal Dynamics (ตัวเลือกเสริมเมื่อใช้หน้าต่างเวลา):** ค่าความชัน $\Delta x / \Delta t$ และค่าเฉลี่ยเคลื่อนที่สำหรับแยกช่วงก๊าซกำลังพุ่งขึ้น (Transient Rise) ออกจากช่วงสมดุล (Steady-State)

---

## 3. การเปรียบเทียบแนวทางโมเดลและการตัดสินใจเลือกสถาปัตยกรรม Dual-Track

จากการวิเคราะห์เปรียบเทียบทั้ง 5 แนวทาง (Threshold Rules, Hybrid 3-Layer Safety, Multi-Output Concentration Regression, 1D-CNN, และ Autoencoder):

| แนวทาง | จุดแข็ง | ข้อจำกัด | บทบาทในโปรเจกต์ปัจจุบัน |
|---|---|---|---|
| **A. Hard Threshold Rules** | เร็ว ปลอดภัย 100% ที่ค่าวิกฤต ใช้ RAM `< 1 KB` | แยกก๊าซผสมไม่ได้ ไม่ปรับตัวตามบริบท | ใช้เป็น **Layer 1 Safety Gate** บนบอร์ดและเซิร์ฟเวอร์เสมอ |
| **B. Hybrid 3-Layer (Threshold + Classification + Confidence Filter)** | ปลอดภัยสูงสุด ลด False Alarm เมื่อความเชื่อมั่น `< 70–80%` | บังคับเลือก 1 คลาสเมื่อเกิดสารผสม | ใช้งานจริงใน **Track 1 (ระบบความปลอดภัยโรงงาน)** |
| **C. Multi-Output Concentration Regression** | ทำนายความเข้มข้นหลายสารพร้อมกันได้ ($\mathbf{y} \in \mathbb{R}^4_+$) รองรับสารผสม (Mixtures) โดยธรรมชาติ | ต้องมีค่าความเข้มข้นเป้าหมายในการฝึกสอน | ใช้งานหลักใน **Track 2 (งานวิจัยวิชาการ)** โดยแก้ข้อจำกัดเรื่องเครื่องมืออ้างอิงด้วยการตวงไมโครปิเปตต์หลายระดับปริมาตรและคำนวณค่าคาดหวังตามกฎแก๊สอุดมคติ ($PV=nRT$) ในกล่องปิด Dual-Chamber |
| **D. 1D-CNN บนหน้าต่างเวลา** | จับรูปทรงความชันของสัญญาณได้ดี | โมเดลใหญ่และซับซ้อนเกินความจำเป็นสำหรับข้อมูล Steady-State/Hold | เก็บเป็นงานวิจัยต่อยอด (Future Work) |
| **E. Autoencoder Anomaly Score** | ฝึกจากอากาศสะอาดอย่างเดียวได้เพื่อจับกลิ่นแปลกปลอม (OOD) | ไม่ระบุชนิดหรือความเข้มข้นของสาร | ใช้แนวคิดระยะห่างจาก Baseline เป็น **Out-of-Distribution / Fault Gate** |

### สถาปัตยกรรม 3 ชั้นบนกล่อง Edge (Hybrid Safety + Embedded Regression/Classification)
1. **Layer 1 — Hardware Fault & Critical Safety Threshold:** ตรวจจับเซนเซอร์หลุด/ชนขอบ ADC ก่อน หากค่า `PM2.5` หรือสัญญาณก๊าซเกินขีดอันตรายวิกฤต สั่งแจ้งเตือนและเปิดพัดลมระบายทันทีโดยไม่รอ AI
2. **Layer 2 — Embedded TinyML `int8` Inference:** คำนวณ $-\ln(R_s/R_{\text{clean}})$ → Normalize ด้วย `StandardScaler` → รัน `int8` MLP ทำนายเวกเตอร์ความเข้มข้น $\hat{\mathbf{y}} = [\hat{C}_{\text{Alcohol}}, \hat{C}_{\text{Thinner}}, \hat{C}_{\text{Ammonia}}, \hat{C}_{\text{PM2.5}}]^T$ (พร้อม ReLU บังคับค่าไม่ติดลบ $\ge 0$)
3. **Layer 3 — Confidence / Persistence Gate:** ต้องพบค่าเกินเกณฑ์ต่อเนื่องครบจำนวนเฟรมที่กำหนดและผ่านเงื่อนไข Warm-up ก่อนยกระดับเป็น Alert แจ้งเตือนสู่ผู้ใช้และ LINE OA

---

## 4. กฎเหล็กการแบ่งชุดข้อมูลและเกณฑ์วัดผล (Anti-Leakage Evaluation Protocol)

- **ห้ามใช้ `train_test_split` แบบสุ่มรายแถว (Row-wise Random Split) เด็ดขาด:** ข้อมูลที่อ่านทุก 2.5–3 วินาทีในรอบทดลองเดียวกันมีความสัมพันธ์เชิงเวลา (Autocorrelation) สูงมาก การสุ่มแบ่งรายแถวจะทำให้ค่าความแม่นยำสูงเกินจริง (Data Leakage)
- **บังคับใช้ `GroupKFold` หรือ `Leave-One-Group-Out` โดยกำหนด `group = session_id`:**
  - ต้องเก็บข้อมูลสารแต่ละชนิดและสารผสมอย่างน้อย **$\ge 3$ รอบทดลองอิสระ (Independent Sessions)** ต่างเวลากัน
  - การคำนวณ `StandardScaler` และการคัดเลือกพารามิเตอร์ต้องทำภายใน **Training Folds เท่านั้น** ห้ามแตะ Validation/Holdout Session
- **ตัวชี้วัดที่ต้องรายงานครบในบทที่ 4:**
  - **สำหรับ Multi-Output Regression:** ค่า `MAE`, `RMSE`, `R²` แยกรายสาร และกราฟ Parity Plot ($C_{\text{predicted}}$ เทียบกับ $C_{\text{expected}}$) เปรียบเทียบครบทั้ง 4 โมเดล (`Random Forest`, `PCA + SVR`, `Float32 MLP`, `Int8 TinyML MLP`)
  - **สำหรับ Edge TinyML Deployment:** ขนาดหน่วยความจำ Flash/RAM (Bytes), เวลาประมวลผลต่อเฟรม ($\mu\text{s}$), และค่าความต่างการบีบอัด (`Quantization Error: Float32 vs Int8`)
