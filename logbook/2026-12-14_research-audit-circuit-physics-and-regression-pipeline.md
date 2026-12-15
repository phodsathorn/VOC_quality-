# 2026-12-14 — ตรวจสอบโปรเจกต์เชิงวิจัย แก้สมการฟิสิกส์วงจร MQ/MiCS ปิดช่องโหว่ระบบ และสร้าง Pipeline Multi-Output Regression & TinyML

## สรุป
ดำเนินการตรวจสอบทั้งโปรเจกต์ตามแผนแม่บทงานวิจัยและความปลอดภัยที่ได้รับอนุมัติ โดยแยกขอบเขตงานโรงงาน (Factory Safety Track) ออกจากงานวิจัยเชิงลึก (Academic Research Track), แก้ไขบัคสมการตัวแบ่งแรงดัน `10kΩ/15kΩ` ของเซนเซอร์ MQ และการชดเชยอิมพีแดนซ์ขาเข้า `ADS1115` ($R_{\text{in}} = 6.0\text{ M}\Omega$ + ช่อง `A3` Ratiometric $V_{\text{DD}}$) ของ `MiCS-6814` ให้ตรงกันครบทั้ง 4 โมดูล, ลบข้อมูลจำลองใน `experiment_excel.py` ตามกฎ Zero-Hardcode, ปิดช่องโหว่ JWT RBAC / TLS CA Verification / OTA URL Token Leak, เพิ่ม Migration รองรับ `hw_rev` (`PROTO` vs `REVA`) และเวกเตอร์ความเข้มข้นหลายสาร (`target_concentrations`), พร้อมสร้างสคริปต์วิจัยเปรียบเทียบโมเดล Multi-Output Regression 4 สถาปัตยกรรมและส่งออกไฟล์ C++17 TinyML `int8` สำหรับ `ESP32` / `ESP32-S3`

## สิ่งที่เปลี่ยน
- **เอกสารแม่บทงานวิจัยและคู่มือปฏิบัติการทดลอง:**
  - เพิ่ม `docs/research/MASTER_RESEARCH_AUDIT_AND_ROADMAP.md` สรุปโครงสร้างงาน 2 แทร็ก, เหตุผลทางฟิสิกส์และวิธีติดตั้งแบบ *Extractive Side-Stream Sampling Loop* นอกท่อปล่อง, บทพิสูจน์สมการวงจรและสมการก๊าซอุดมคติ/CSTR, รายงานช่องโหว่ระบบ, และแผนดำเนินงาน 6 เฟส
  - เพิ่ม `docs/testing/DUAL_CHAMBER_REGRESSION_SOP.md` คู่มือการทดลอง 2 Chamber แบบหลายระดับความเข้มข้น (Multi-Dose Protocol) พร้อมขั้นตอนวัดค่า Pull-up `MiCS-6814` (`100 kΩ` สำหรับ `CO/NH3`, `10 kΩ` สำหรับ `NO2`, และสายอ้างอิง `3.3V` เข้า `ADS1115 A3`)
- **สมการฟิสิกส์วงจรและการคำนวณค่าคาดหวัง (Finding M-01, M-02 & ARCH-01):**
  - `vocs-website/frontend/src/utils/ppmConverter.js`: เพิ่มฟังก์ชัน `mqAdcToVadc`, `mqAdcToVaout` (ชดเชยตัวแบ่งแรงดัน `10kΩ/15kΩ`, $k = 0.6$, $R_{L,\text{eff}} = 7,142.86\,\Omega$), `mqVaoutToRs`, `micsMvToRs`, `micsMvToRsR0` (ชดเชย $R_{\text{in}} = 6.0\text{ M}\Omega$ ของ `ADS1115` และแรงดันอ้างอิง `mics_vdd`), และ `computeExpectedHeadspacePpm` (กฎก๊าซอุดมคติ)
  - `vocs-website/frontend/src/pages/DataCollection.jsx` และ `ExperimentPaperTables.jsx`: เปลี่ยนมาเรียกสมการกลางจาก `ppmConverter.js`, แสดงค่าความต้านทาน `kΩ` และ `Rs/R0` ของ `MiCS-6814` สด, และเปลี่ยนการเรียก API ไปใช้ `apiClient` พร้อมแนบ Bearer Token ตอนดาวน์โหลด Excel
  - `vocs-website/backend/experiment_excel.py`: ลบชุดข้อมูลสังเคราะห์จำลองออกทั้งหมด (Zero-Hardcode) สร้างตารางทั้ง 5 ชีตจากข้อมูลจริงที่บันทึกในฐานข้อมูลเท่านั้น พร้อมสมการชดเชย `10kΩ/15kΩ` และ `ADS1115 R_in`
- **ความปลอดภัย สคีมาฐานข้อมูล และเฟิร์มแวร์ (SEC-01..03, M-03, ARCH-02..04):**
  - `vocs-website/backend/main.py`, `routers/training.py`, `routers/emissions.py`: บังคับตรวจ JWT RBAC บน `/api/experiment/*` และ `/api/training/sessions`, ซ่อน Absolute Path บน `/api/model/status`, ตรวจสิทธิ์บน `/api/active-session` ในโหมด Production, ลบการแนบ `?token=` ใน URL ของ OTA ในผลตอบกลับ `/api/ingest`, และปรับถ้อยคำใน `emissions.py` ให้เป็นค่าประมาณการภายใน (Non-CEMS)
  - `vocs-website/backend/migrations/006_hw_rev_and_regression_targets.sql` และ `init.sql`: เพิ่มตาราง `model_registry` และเพิ่มคอลัมน์ `hw_rev`, `pm10`, `mics_vdd`, `raw_payload`, `cal_payload`, `target_concentrations`, `source`, `concentrations`
  - `hardware/firmware/voc_esp32/voc_logic.h`, `voc_esp32.ino`, `hardware/firmware/tests/test_logic.cpp`: เพิ่มการซิงก์เวลา NTP และตรวจใบรับรอง TLS (`OTA_ROOT_CA_BUNDLE`) ใน `beginApi()` (`API_TLS_VERIFY`), ลบ `?token=` ออกจาก URL ใน `performCloudOTA()`, เปลี่ยน `analogRead` เป็น `analogReadMilliVolts` ที่ผ่านค่าสอบเทียบ eFuse, ตั้ง `ads.setGain(GAIN_ONE)` ($\pm 4.096\text{ V}$) พร้อมอ่านช่อง `A3` (`mics_vdd`) และส่ง `hw_rev = "PROTO"`
- **Pipeline วิจัย Multi-Output Regression & TinyML:**
  - เพิ่ม `vocs-website/ml/train_regression_benchmark.py` สกัดฟีเจอร์ $-\ln(R_s/R_{\text{clean}})$, คำนวณความเข้มข้นเป้าหมาย 4 สารพร้อมกัน, เปรียบเทียบ 4 โมเดล (`RandomForest`, `PCA+SVR`, `Float32 MLP`, `Quantized Int8 TinyML MLP`) ด้วย `GroupKFold` ตาม `session_id`, ตรวจสอบความตรงกัน (Parity), และส่งออกไฟล์ C++17 Header `voc_tinyml_int8_model.h`
  - ปรับ `vocs-website/ml/train_model.py` ให้รองรับการแนบ `VOC_AUTH_TOKEN` และ `ADMIN_API_KEY`

## เหตุผลและผลกระทบ
- แก้ไขความคลาดเคลื่อนทางคณิตศาสตร์ที่เดิมลืมคิดอัตราส่วนแบ่งแรงดัน `0.6` (ซึ่งทำให้ค่า $R_s/R_{\text{clean}}$ เพี้ยนกว่า 4 เท่าเมื่อสัญญาณสูง) และตัดความเพี้ยน $8\text{–}14\%$ จากอิมพีแดนซ์ขาเข้าของ `ADS1115` บนช่องความต้านทานสูงของ `MiCS-6814`
- ป้องกันข้อมูลวิจัยรั่วไหลบน Public Cloud และป้องกันการดักขโมย `X-Device-Token` ผ่าน Wi-Fi
- รองรับการทดลองเปรียบเทียบชุดเซนเซอร์ `PROTO` กับชุดใหม่ `Rev A` (`BME690`, `SPS30`, `SCD41`, `SHT41-F` และ `ESP32-S3`) ตามโจทย์ Multi-Output Regression ของอาจารย์ที่ปรึกษาได้ทันที

## การตรวจสอบ
- **Firmware C++17 Host Unit Tests:** `clang++ -std=c++17 -Wall -Wextra hardware/firmware/tests/test_logic.cpp` ผ่านครบ `112/112` assertions (`0 warnings`)
- **Hardware Pin Sync Check:** `python3 hardware/current_wroom32/generate_schematic.py --check` ผ่านครบ 15 ขา
- **Backend Automated Tests:** `unittest discover -s vocs-website/backend/tests` ผ่านครบ `55/55` tests
- **ML & C++17 TinyML Parity Verification:** ทดสอบรัน `train_regression_benchmark.py` และคอมไพล์ไฟล์ `voc_tinyml_int8_model.h` ที่สร้างขึ้นด้วย `clang++ -std=c++17 -Wall -Wextra` ทำงานถูกต้อง 0 warnings
- **Frontend Unit Tests, Linter & Build:** `npm test` ผ่านครบ `27/27` tests, `npm run lint` (`oxlint`) `0 errors`, `npm run build` (`vite build`) ผ่านสมบูรณ์
- **Live Browser E2E Verification (`127.0.0.1:5173` + `127.0.0.1:8000`):** ล็อกอิน `admin`, ทดสอบ Telemetry Drawer, สลับภาษา `TH <-> EN`, ทดสอบปุ่มควบคุมพัดลม 3 ตัว, ตรวจสอบการแสดงผลความต้านทาน `MiCS-6814` (`kΩ` และ `Rs/R0` ที่ชดเชย `R_in`) และค่า `RL_eff = 7,143 Ω`, สลับชีตตารางการทดลองทั้ง 5 ตาราง และกดดาวน์โหลดไฟล์ `VOC_Experiment_And_ML_Dataset.xlsx` สำเร็จด้วย Bearer Auth (`0` console errors, `0` HTTP 4xx/5xx)

## การตัดสินใจ/ข้อสมมติ
- เลือกค่า Pull-up มาตรฐานของ `MiCS-6814` เป็น `CO = 100 kΩ`, `NO2 = 10 kΩ`, `NH3 = 100 kΩ` จากผลวัดจริงขณะฮีตเตอร์ร้อนเมื่อวันที่ 12 ธ.ค. (`NO2` ที่ `10 kΩ` ให้ $V_0 = 892\text{ mV} \implies R_0 \approx 3.7\text{ k}\Omega$ อยู่แล้ว) และรองรับการอ่านแรงดันไฟเลี้ยงจริงจากช่อง `A3` ของ `ADS1115` (หากยังไม่ต่อสาย `A3` ระบบจะใช้ค่าเริ่มต้น `3300 mV` อัตโนมัติ)
- คงรูปแบบค่า `mq2..mq135` ใน API เป็นสเกล 12-bit (`0–4095`) ที่แปลงมาจาก `analogReadMilliVolts()` เพื่อไม่ให้กระทบเกณฑ์แจ้งเตือนเดิม แต่ได้ความแม่นยำเชิงเส้นจาก eFuse ของชิป ESP32

## งานค้างและขั้นตอนถัดไป
- ดำเนินการต่อวงจร Pull-up `100 kΩ / 10 kΩ / 100 kΩ` + `C = 100 nF` + สาย `A3 -> 3.3V` บนบอร์ดจริง และแยกรางไฟ `5V` ของพัดลมออกจากรางเซนเซอร์ตาม `docs/testing/DUAL_CHAMBER_REGRESSION_SOP.md`
- แฟลชเฟิร์มแวร์ `v1.3.0` ด้วยพาร์ทิชัน `Minimal SPIFFS (1.9MB APP with OTA)` และเริ่มเก็บชุดข้อมูลวิจัยชุดใหม่หลายระดับความเข้มข้น ($\ge 3$ Sessions)
- เมื่อชิ้นส่วนชุดใหม่จาก Massmore (`BME690`, `SPS30`, `SCD41`, `SHT41-F`) และ `ESP32-S3` มาถึง ให้ประกอบชุด `REVA` และรัน `train_regression_benchmark.py --hw-rev REVA` เพื่อทำตารางเปรียบเทียบบทที่ 4

---

## อัปเดตเวลา 20:25 ICT — บันทึกผังการต่อตัวต้านทานรายแชนแนลของ `MiCS-6814` เข้า `ADS1115` กฎการวัด และเอกสารอ้างอิง IEEE Xplore 6 ฉบับ

### 1. ผังการต่อตัวต้านทาน Pull-up รายแชนแนลและข้อห้ามการวัด `ADS1115`
- **ข้อห้ามทางเครื่องมือวัด:** ไม่ต้องวัดความต้านทานขาเข้าของ `ADS1115` แยก และ **ห้ามใช้มัลติมิเตอร์โหมด $\Omega$ จิ้มขา `A0–A3` ของ `ADS1115` หรือขา `MiCS-6814` ขณะจ่ายไฟ** เนื่องจากขาเข้าของ `ADS1115` เป็นวงจร Switched-Capacitor ซึ่งใช้ค่าสมมูลขณะสุ่มสัญญาณตาม Datasheet ของ Texas Instruments (Table 7-1: $R_{\text{in}} = 6.0\text{ M}\Omega$ ที่ `GAIN_ONE` $\pm 4.096\text{ V}$) ที่ฝังชดเชยในโค้ดแล้ว ให้ใช้โหมด $\Omega$ วัดเฉพาะตัวต้านทาน Pull-up เปล่า ๆ 3 ตัวนอกวงจรก่อนเสียบสายเท่านั้น
- **ตารางค่าตัวต้านทานและตำแหน่งขา (ถอดตัวแบ่ง `10kΩ/15kΩ` เดิมของช่อง MiCS ออกทั้งหมด):**
  - `CO` (`RED`) $\rightarrow$ `ADS1115 A0`: ตัวต้านทาน Pull-up **`100 kΩ`** (1 ตัว) ต่อขึ้นไฟ `3.3V` + ตัวเก็บประจุเซรามิก `100 nF` (`104`) ลง `GND` *(สำรอง `220 kΩ` หากหลังอุ่น 30 นาทีแล้ว $V_0 > 3,150\text{ mV}$)*
  - `NO2` (`OX`) $\rightarrow$ `ADS1115 A1`: ตัวต้านทาน Pull-up **`10 kΩ`** (1 ตัว) ต่อขึ้นไฟ `3.3V` + ตัวเก็บประจุเซรามิก `100 nF` (`104`) ลง `GND`
  - `NH3` $\rightarrow$ `ADS1115 A2`: ตัวต้านทาน Pull-up **`100 kΩ`** (1 ตัว) ต่อขึ้นไฟ `3.3V` + ตัวเก็บประจุเซรามิก `100 nF` (`104`) ลง `GND`
  - สายไฟอ้างอิง `3.3V` $\rightarrow$ `ADS1115 A3` โดยตรง (ไม่ผ่านตัวต้านทาน เพื่อวัด $V_{\text{DD}}$ แบบ Ratiometric สดทุกรอบ)

### 2. เหตุผลทางฟิสิกส์และคณิตศาสตร์ที่แต่ละแชนแนลใช้ค่าตัวต้านทานไม่เท่ากัน (Impedance Matching)
- ชั้นฟิล์มสารกึ่งตัวนำทั้ง 3 ช่องใน `MiCS-6814` เป็นคนละวัสดุและมีค่าความต้านทานพื้นฐานขณะร้อนในอากาศสะอาด ($R_0$) ต่างกันกว่า 100 เท่า: ช่อง `NO2` มี $R_0$ ต่ำ ($\sim 3.7\text{ k}\Omega$ จากผลวัดจริงวันที่ 12 ธ.ค.) ส่วนช่อง `CO` และ `NH3` มี $R_0$ สูงระดับ $100\text{–}1,500\text{ k}\Omega$ และลดลงเหลือ $2\text{–}15\text{ k}\Omega$ เมื่อได้รับก๊าซรีดิวซ์
- จากสมการความไว $S = \left|\frac{dV_s}{d(\ln R_s)}\right| = V_{\text{DD}} \frac{R_p R_s}{(R_p + R_s)^2}$ ความไวและช่วงการวัด (Dynamic Range) จะสูงสุดเมื่อเลือก $R_p \approx \sqrt{R_{s,\min} \cdot R_{s,\max}}$ ของแต่ละช่อง หากใช้ `10 kΩ` เท่ากันหมด ช่อง `CO/NH3` จะอิ่มตัวชนเพดาน `3.3V` และหากใช้ `100 kΩ` เท่ากันหมด ช่อง `NO2` จะจมติดพื้น ($\sim 45\text{–}118\text{ mV}$) สูญเสียความละเอียดของ ADC

### 3. รายการเอกสารอ้างอิงจากฐานข้อมูล IEEE Xplore ที่ตรวจสอบ DOI แล้ว (สำหรับอ้างอิงในเล่มวิจัยบทที่ 2 และบทที่ 3)
1. **M. Grassi, P. Malcovati, and A. Baschirotto**, "A 160 dB Equivalent Dynamic Range Auto-Scaling Interface for Resistive Gas Sensors Arrays," *IEEE Journal of Solid-State Circuits*, vol. 42, no. 3, pp. 518–528, Mar. 2007, doi: `10.1109/JSSC.2006.891008`.
2. **M. Grassi, P. Malcovati, and A. Baschirotto**, "A 141-dB Dynamic Range CMOS Gas-Sensor Interface Circuit Without Calibration With 16-Bit Digital Output Word," *IEEE Journal of Solid-State Circuits*, vol. 42, no. 7, pp. 1543–1554, Jul. 2007, doi: `10.1109/JSSC.2007.899101`.
3. **X. Zhou, Y. Wang, J. Wang, Z. Xie, X. Wu, N. Han, and Y. Chen**, "Amplifying the Signal of Metal Oxide Gas Sensors for Low Concentration Gas Detection," *IEEE Sensors Journal*, vol. 17, no. 9, pp. 2841–2847, May 2017, doi: `10.1109/JSEN.2017.2678985`.
4. **A. Depari, A. Flammini, and E. Sisinni**, "Measurement of Resistance and Capacitance of MOX Sensors With High Sampling Rate," *IEEE Transactions on Instrumentation and Measurement*, vol. 61, no. 9, pp. 2483–2491, Sep. 2012, doi: `10.1109/TIM.2012.2192335`.
5. **J. Wang, L. Parra, R. Lacuesta, J. Lloret, and P. Lorenz**, "Wearable Low-Cost and Low-Energy Consumption Gas Sensor With Machine Learning to Recognize Outdoor Areas," *IEEE Sensors Journal*, vol. 24, no. 19, Oct. 2024, doi: `10.1109/JSEN.2024.3442874`.
6. **R. Purbakawaca, H. Alatas, A. S. Yuwono, and I. D. M. Subrata**, "Ambient Air Monitoring System With Adaptive Performance Stability," *IEEE Access*, vol. 10, pp. 120086–120105, 2022, doi: `10.1109/ACCESS.2022.3222329`.

