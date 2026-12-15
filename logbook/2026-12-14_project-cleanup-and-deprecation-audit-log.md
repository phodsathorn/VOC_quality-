# 2026-12-14 — ทำความสะอาดโปรเจกต์ กักกันชุดข้อมูลเก่าก่อนแก้ Pull-up และจัดทำสมุดบันทึกประวัติข้อผิดพลาดสำหรับเขียนเล่มรายงาน

## สรุป
ดำเนินการจัดระเบียบและทำความสะอาดไฟล์ทั่วทั้งโปรเจกต์ (ลดขนาดไฟล์ซ้ำซ้อนและไฟล์เก่าที่เลิกใช้ลง ~20 MB) หลังจากได้รับการยืนยันอนุมัติจากผู้ใช้ครบทั้ง 7 กลุ่ม โดยย้ายไฟล์ข้อมูลจริงรอบแรก (`air_quality_20261004_230013.csv`) เข้าโฟลเดอร์กักกัน `data/deprecated_pre_2026-12-12/` พร้อมบันทึกค่าสถิติและสาเหตุทางไฟฟ้าไว้ใช้ทำกราฟเปรียบเทียบ *Before vs. After* ในเล่มรายงานบทที่ 4, สร้างสมุดลำดับวิวัฒนาการข้อผิดพลาดและการแก้ไขทั้งโปรเจกต์ (`docs/research/PROJECT_ERROR_AND_EVOLUTION_CHRONICLE.md`), อัปเดตกฎถาวรใน `AGENTS.md` และ `logbook/README.md`, และปรับปรุงเอกสาร `hardware/README.md` กับ `hardware/wiring/wiring_design.md` ให้ระบุวงจร Pull-up ของ `MiCS-6814` ตรงกันทั้งระบบ

## สิ่งที่เปลี่ยน

### 1. การย้ายกักกันชุดข้อมูลจริงรอบแรก (Quarantined Empirical Dataset)
- ย้าย `data/runtime-logs/air_quality_20261004_230013.csv` ($132\text{ KB}$, $1,791$ แถว) ไปยัง `data/deprecated_pre_2026-12-12/air_quality_20261004_230013.csv` และลบโฟลเดอร์ว่าง `data/runtime-logs/`
- สร้าง `data/deprecated_pre_2026-12-12/README_DO_NOT_TRAIN.md` บันทึกค่าสถิติจริงก่อนแก้ฮาร์ดแวร์:
  - `MiCS_CO_mV`: $\text{mean} = 370.93\text{ mV}, \text{SD} = 12.20\text{ mV}$ (ช่วง $348\text{–}402\text{ mV}$)
  - `MiCS_NO2_mV`: $\text{mean} = 271.12\text{ mV}, \text{SD} = 8.50\text{ mV}$ (ช่วง $252\text{–}297\text{ mV}$)
  - `MiCS_NH3_mV`: $\text{mean} = 375.72\text{ mV}, \text{SD} = 12.39\text{ mV}$ (ช่วง $354\text{–}414\text{ mV}$)
  - ระบุข้อห้ามนำไฟล์นี้ไปเทรน ML และอธิบายวิธีนำไปพล็อตกราฟเปรียบเทียบสัญญาณก่อน/หลังใส่ Pull-up ในเล่มรายงาน

### 2. รายการไฟล์ซ้ำ ไฟล์ข้อมูลจำลอง และเอกสารล้าสมัยที่ลบออก (หลังได้รับอนุมัติครบ 7 กลุ่ม)
- **กลุ่ม A (ไฟล์ซ้ำ 100%, ไบนารีเก่า, ขยะระบบ ~5.4 MB):**
  - ลบ `docs/research/reference/papers/Low_Cost_Sensor_.pdf` (SHA-256 `54709569...` ซ้ำทุกไบต์กับ `Low_Cost_Sensor_With_IoT_LoRaWAN_Connectivity_and_Machine_Learning-Based_Calibration_for_Air_Pollution_Monitoring.pdf`)
  - ลบ `hardware/firmware/voc_esp32/voc_esp32_v1.2.1.bin` (ไบนารีเก่า `v1.2.1`; เฟิร์มแวร์ปัจจุบันคือ `v1.3.0`)
  - ลบ `.DS_Store`, `hardware/.DS_Store`, `hardware/firmware/.DS_Store`
- **กลุ่ม B (ไฟล์ข้อมูลสังเคราะห์จำลองรุ่นเก่า):**
  - ลบ `docs/testing/VOC_Experiment_And_ML_Dataset.xlsx` และ `docs/testing/VOC_ML_Training_Ready_Dataset.csv` ($250$ แถวสังเคราะห์ 5 คลาส คลาสละ 50 แถว ที่เคยสร้างจากตัวเลข Hardcode เมื่อ 23 พ.ย. ด้วยสมการเก่าที่ยังไม่ชดเชยตัวแบ่งแรงดัน `10kΩ/15kΩ`)
- **กลุ่ม C & D (โฟลเดอร์ร่างเก่าและภาพ Mockup ต้นแบบ UI ~14.6 MB):**
  - ลบ `archive/` (`old_designs/` และ `old_references/` ยุคต้น ก.ย. 2026)
  - ลบ `stitch_air_quality_minimal_dashboard/` (ไฟล์ HTML/PNG ต้นแบบ UI 35 หน้าย่อย ซึ่งแปลงเป็น React ใน `vocs-website/frontend/src/pages/` ครบสมบูรณ์แล้ว)
- **กลุ่ม E (สคริปต์ Migration เดี่ยวยุคแรกและโฟลเดอร์ซ้ำซ้อน):**
  - ลบ `vocs-website/backend/migrate_add_mq2.py` และ `vocs-website/backend/migrate_add_training.sql` (แทนที่ด้วยระบบ `migrator.py` และ `migrations/001..006.sql` อัตโนมัติแล้ว)
  - ลบ `vocs-website/firmware/` (โฟลเดอร์ที่มีเฉพาะ `README.md` ชี้ไปที่ `hardware/firmware/`)
- **กลุ่ม F & G (เอกสารรีวิวเก่า สเปกชุด `ZE03` ที่ไม่ได้สั่งซื้อ และเฟิร์มแวร์ `DO NOT FLASH`):**
  - ลบ `docs/reviews/`, `docs/website_review_and_requirements.md`, `docs/product/project_execution_plan.html`, `docs/product/project_execution_plan.pdf`, `docs/architecture/tech_stack.html`
  - ลบ `docs/product/PRODUCTION_SENSOR_SPEC.md` และ `hardware/production_modules/` (แบบร่างชุดเซนเซอร์ `ZE03-O3 / ZE03-CO / SGP41 / MQ-131` เมื่อ 13 ต.ค. ที่ขัดแย้งกับรายการอุปกรณ์จริงที่สั่งซื้อจาก Massmore ใน `docs/product/upgrade_VOC_box.md`)
  - ลบ `hardware/tests_and_diagnostics/legacy-firmware/` และโฟลเดอร์ค้าง `hardware/tests_and_diagnostics/firmware-tests/first-air-quality-box/`

### 3. เอกสารสรุปประวัติข้อผิดพลาด กฎการบันทึกงานถาวร และการซิงก์เอกสารฮาร์ดแวร์
- สร้าง `docs/research/PROJECT_ERROR_AND_EVOLUTION_CHRONICLE.md` รวบรวมข้อผิดพลาดสำคัญทั้งโปรเจกต์ (`ERR-HW-01` ถึง `ERR-SEC-01`) พร้อมสาเหตุรากเหง้าและวิธีแก้สำหรับใช้อ้างอิงเขียนเล่มรายงาน
- อัปเดต `AGENTS.md` และ `logbook/README.md` บังคับกฎถามก่อนลบไฟล์ทุกครั้ง และบังคับบันทึกรายละเอียดข้อผิดพลาด สาเหตุ สมการ หลักฐาน และผลกระทบต่อข้อมูลวิจัยทุกครั้งทั้งในปัจจุบันและอนาคต
- อัปเดต `docs/README.md`, `hardware/README.md`, และ `hardware/wiring/wiring_design.md` ให้สะท้อนโครงสร้างไฟล์ปัจจุบันและแก้คำอธิบายช่อง `MiCS-6814` จากตัวแบ่ง `10k/15k` เดิมเป็นวงจร Pull-up `100kΩ / 10kΩ / 100kΩ` + ช่อง `A3` Ratiometric `3.3V`

## เหตุผลและผลกระทบ
- กำจัดความสับสนระหว่าง BOM ฮาร์ดแวร์ชุดใหม่ที่สั่งจริง (`BME690, SPS30, SCD41, SHT41-F`) กับแบบร่างเก่า (`ZE03, SGP41`) และป้องกันการเผลอนำชุดข้อมูลจำลองหรือชุดข้อมูลก่อนใส่ Pull-up ไปเทรนโมเดลวิจัย
- รักษาหลักฐานทางวิทยาศาสตร์และสถิติของความผิดพลาดและการปรับปรุงทั้งหมดไว้อย่างเป็นระบบสำหรับเขียนอภิปรายผลในเล่มรายงานโปรเจกต์จบ

## การตรวจสอบ
- ตรวจสอบชุดทดสอบอัตโนมัติทั้งระบบหลังลบไฟล์: Firmware C++17 (`112/112` assertions), Hardware Pin Sync (`generate_schematic.py --check`), Backend (`55/55` tests), และ Frontend (`27/27` tests, `oxlint 0 errors`, `vite build` ผ่านสมบูรณ์)

## การตัดสินใจ/ข้อสมมติ
- คงชุดข้อมูลจริงรอบแรก `air_quality_20261004_230013.csv` ไว้ในโฟลเดอร์กักกัน `data/deprecated_pre_2026-12-12/` แทนการลบทิ้ง เพื่อให้ผู้วิจัยมีข้อมูลดิบสำหรับพล็อตกราฟเปรียบเทียบผลสัญญาณก่อนและหลังแก้ไขวงจรในบทที่ 4

## งานค้างและขั้นตอนถัดไป
- Commit การเปลี่ยนแปลงชุดทำความสะอาดโปรเจกต์และการอัปเกรดระบบทั้งหมดขึ้น Git Repository
- ดำเนินการปรับปรุงวงจรบนบอร์ดจริงและเริ่มเก็บข้อมูล Multi-Dose ตาม `docs/testing/DUAL_CHAMBER_REGRESSION_SOP.md`


---

## อัปเดตเวลา 20:52 ICT — การยุบรวมเอกสารที่ซ้ำซ้อนทั้งโปรเจกต์ 7 กลุ่ม และการสร้างคลังบรรณานุกรม IEEE ฉบับสมบูรณ์สำหรับเล่มจบ

### 1. สิ่งที่ดำเนินการ (หลังได้รับอนุมัติจากผู้ใช้ครบทั้ง 7 กลุ่ม)
1. **กลุ่มที่ 1 & 2 (คู่มือหลัก ภาพรวมระบบ และ Tech Stack):**
   - ผสานข้อมูลทั้งหมดจาก `vocs-website/README.md`, `vocs-website/frontend/README.md`, `docs/product/PROJECT_INFO.md`, `docs/architecture/tech_stack.md`, และ `docs/research/reference/note.md` เข้าสู่ `README.md` รากโปรเจกต์ และอัปเดต `CORE_SPEC.md` เป็นเวอร์ชัน `0.3` (ตัดรหัสผ่านตัวอย่างและ Pinout ยุคเก่าที่ยังไม่แยก Dual I2C ออก)
2. **กลุ่มที่ 3 (สไลด์นำเสนอ การ Pitch โรงงาน และคำถาม-คำตอบเตรียมสอบ):**
   - รวม `docs/SENIOR_PROJECT_SLIDE_CONTENT_TH.md`, `docs/product/RESEARCH_PROJECT_PRESENTATION_BRIEF_TH.md`, `docs/product/PROJECT_DEFENSE_QA_TH.md`, และ `docs/product/PITCH_DECK_POWDER_COATING.md` เข้าเป็น `docs/product/PROJECT_DEFENSE_AND_SLIDES_TH.md` (แก้ไขสเปก `ZE03/SGP41` เก่าในสไลด์ให้เป็นชุด `Rev A` จริง และเพิ่มคำถาม-คำตอบเรื่องสมการ `10k/15k`, Pull-up `100k/10k/100k`, Ideal Gas Law Multi-Output Regression, และ TinyML `int8`)
3. **กลุ่มที่ 4 (สถาปัตยกรรม Adaptive E-Nose และโมเดล ML):**
   - รวม `docs/architecture/adaptive_enose_analysis.md` และ `docs/ml/ml_model_analysis.md` เข้าเป็น `docs/ml/ADAPTIVE_ENOSE_AND_ML_ARCHITECTURE.md`
4. **กลุ่มที่ 5 (คู่มือแล็บ Dual-Chamber SOP และ Checklist ก่อนเริ่มทดลอง):**
   - ผสานรายการตรวจความพร้อมจาก `docs/testing/PRE_EXPERIMENT_HANDOVER_CHECKLIST.md` เข้าเป็นหัวข้อที่ `0` ใน `docs/testing/DUAL_CHAMBER_REGRESSION_SOP.md` (ปรับเวอร์ชันเฟิร์มแวร์เป็น `v1.3.0` และค่าปกติของ `MiCS-6814 + ADS1115` หลังติด R Pull-up)
5. **กลุ่มที่ 6 (ข้อมูลจำเพาะเซนเซอร์ ทฤษฎี `Rs/R0` และกฎตรวจจับ Fault):**
   - รวม `hardware/validation/SENSOR_VALIDATION.md`, `hardware/validation/experimental_components.md`, และ `docs/research/reference/MQ-2.md` เข้าเป็น `hardware/validation/SENSOR_SPECS_AND_VALIDATION.md` (เติมข้อมูล `MQ-8` ให้ครบ 8 หัววัด) และลบ `hardware/pcb/easyeda_v2_update_guide.md` ที่ยังมีข้อมูลพัดลม 2 ตัว `2N7000` และพิน I2C เก่า
6. **กลุ่มที่ 7 (คลังวรรณกรรมวิจัยและบรรณานุกรมมาตรฐาน IEEE สำหรับเล่มจบ):**
   - รวม `docs/research/reference/papers/paper_references.md` และ `docs/research/reference/papers/IEEE_papers_predictive_maintenance_filter_quality.md` เข้ากับเปเปอร์ทั้งหมดที่ใช้อ้างอิงตลอดโปรเจกต์เป็น `docs/research/reference/papers/IEEE_LITERATURE_REVIEW_COMPENDIUM.md` ประกอบด้วย **บทความวิจัยวิชาการ 19 ฉบับ (ตรวจสอบชื่อผู้แต่ง ชื่อบทความ วารสาร ปี เลขหน้า และเลข DOI จริงทุกฉบับ พร้อมลิงก์ `https://doi.org/...` และลิงก์ PDF 4 ฉบับในโฟลเดอร์)** ร่วมกับ **Datasheet ผู้ผลิตหลัก 10 รายการ (`[20]`–`[29]`)** ในรูปแบบ IEEE Citation Style พร้อมคัดลอกวางท้ายเล่มรายงาน

### 2. การตรวจสอบหลังยุบรวมเอกสาร
- ตรวจสอบลิงก์อ้างอิงข้ามไฟล์ทั่วทั้ง `README.md`, `CORE_SPEC.md`, `docs/`, และ `hardware/` ไม่พบลิงก์ชี้ไปยังไฟล์เดิมที่ถูกยุบรวมแล้ว
- รันชุดทดสอบอัตโนมัติยืนยันความสมบูรณ์ของซอฟต์แวร์และเฟิร์มแวร์ครบ 100%


---

## อัปเดตเวลา 21:05 ICT — ปรับปรุงคู่มือต่อวงจรชุดทดลอง (`wiring_design.md`) และผังวงจร EasyEDA / IEC ให้ตรงกับวงจร Pull-up `100kΩ/10kΩ/100kΩ` 100%

### 1. ข้อผิดพลาดตกค้างที่ตรวจพบและแก้ไข
- ตรวจพบว่าในส่วนท้ายของไฟล์ `hardware/wiring/wiring_design.md` (บรรทัด 148–221 และตารางนับอุปกรณ์บรรทัด 495–496) รวมถึงสคริปต์สร้างผังวงจรอัตโนมัติ `hardware/current_wroom32/generate_schematic.py` และ `generate_iec_circuit_diagram.py` ยังคงวาดรูปวงจรแบ่งแรงดัน `10kΩ / 15kΩ` ลง `GND` แบบเก่าบนช่อง `MiCS-6814` (`CO, NO2, NH3`) และต่อขา `ADS1115 A3` ลง `GND` ซึ่งหากผู้ทดลองเปิดดูแผนผังจุดดังกล่าวไปต่อสายจริงจะเกิดอาการอ่านค่าได้ `0 mV` ซ้ำ (`ERR-HW-04`)

### 2. สิ่งที่ดำเนินการแก้ไข
- เขียนปรับปรุง [`hardware/wiring/wiring_design.md`](../hardware/wiring/wiring_design.md) ใหม่ทั้งฉบับให้เป็นคู่มือปฏิบัติการต่อสายชุดทดลองฉบับสมบูรณ์:
  - แสดงตาราง Pinout ครบทั้ง 15 ขาของ `ESP32-WROOM-32U` ตรงกับ `voc_esp32.ino` (`v1.3.0`) พร้อมคำเตือนการตั้ง Jumper `VCC = 3.3V` บน IO Expansion Board
  - แสดงตารางจำนวนตัวต้านทาน/ตัวเก็บประจุที่ต้องใช้จริง พร้อม **รหัสแถบสี (ทั้ง 5 แถบ `1% Metal Film` และ 4 แถบ `5%`)** และช่วงค่า $\Omega$ ที่ต้องวัดเช็กด้วยมัลติมิเตอร์นอกวงจรก่อนเสียบสาย (`100 kΩ` 2 ตัว, `10 kΩ` 5 ตัว, `15 kΩ` 4 ตัว, `4.7 kΩ` 1 ตัว, `100 nF (104)` 10 ตัว, `100 µF` 1–2 ตัว)
  - วาดผังการต่อสายทีละเส้นแยกชัดเจนสำหรับ: (1) `CJMCU-6814` → Pull-up `100kΩ / 10kΩ / 100kΩ` ขึ้น `+3.3V` + `C=100nF` ลง `GND` + สายพ่วง `+3.3V` เข้า `ADS1115 A3`, (2) `MQ-2/3/8/135` → Voltage Divider `10kΩ / 15kΩ` เข้า `GPIO 33, 36, 34, 39`, (3) `CCS811` (`nWAKE→GND`), `PMS5003` (ต่อไขว้ `TX↔RX`), `DHT22`, (4) บอร์ดรีเลย์ 3 พัดลม (`Active-LOW + High-Z OFF`), และ (5) การแยกรางไฟ `+5.0V` ชุดเซนเซอร์ออกจากชุดพัดลม/รีเลย์ (ห้ามผ่าน `LM2596` เมื่อไฟต้นทางเป็น `5V`)
- อัปเดตสคริปต์ `hardware/current_wroom32/generate_schematic.py` และ `generate_iec_circuit_diagram.py` แล้วรันสร้างไฟล์ผังวงจร EasyEDA (`VOC_WROOM32_Current_2026-11-02.json`, `.svg`, `connections.json`, `verification.json`) และผังวงจรมาตรฐาน IEC (`VOC_WROOM32_IEC_Circuit_Diagram.svg`) ใหม่ทั้งหมดให้ตรงกับวงจร Pull-up `100kΩ/10kΩ/100kΩ` + `A3 VDD_REF` 100%

### 3. การตรวจสอบ
- `python3 hardware/current_wroom32/generate_schematic.py --check` → `Verified VOC_WROOM32_Current_2026-11-02: 50 parts, 31 nets; 15 firmware pin definitions verified`
- `python3 hardware/current_wroom32/generate_iec_circuit_diagram.py --check` → `Verified VOC_WROOM32_IEC_Circuit_Diagram.svg (15 firmware pins verified)`
