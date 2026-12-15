# 📚 ดัชนีเอกสารโครงการวิจัยและวิศวกรรม (Master Documentation Index)

เอกสารทั้งหมดในโปรเจกต์ถูกจัดระเบียบและยุบรวมให้เป็น **Single Source of Truth ในแต่ละหมวด** โดยไม่มีข้อมูลซ้ำซ้อนหรือสเปกเก่าขัดแย้งกัน (ดูคู่มือภาพรวมระบบที่ [`../README.md`](../README.md) และสเปกกล่อง IoT หลักที่ [`../CORE_SPEC.md`](../CORE_SPEC.md)):

---

## 1. งานวิจัย ประวัติวิวัฒนาการ และคลังบรรณานุกรม IEEE (`research/`)
- [`research/MASTER_RESEARCH_AUDIT_AND_ROADMAP.md`](research/MASTER_RESEARCH_AUDIT_AND_ROADMAP.md) — **แผนแม่บทงานวิจัย 2 แทร็ก (โรงงาน vs วิจัย)**, ฟิสิกส์ท่อชักตัวอย่างข้างปล่อง, บทพิสูจน์สมการวงจร/ก๊าซอุดมคติ ($PV=nRT$)/CSTR, รายงานการปิดช่องโหว่ระบบ, และ Roadmap 6 เฟส
- [`research/PROJECT_ERROR_AND_EVOLUTION_CHRONICLE.md`](research/PROJECT_ERROR_AND_EVOLUTION_CHRONICLE.md) — **สมุดรวบรวมปัญหา ข้อผิดพลาด สาเหตุรากเหง้า และการแก้ไขทั้งโปรเจกต์** สำหรับใช้อ้างอิงเขียนเล่มรายงาน (บทที่ 3–5)
- [`research/reference/papers/IEEE_LITERATURE_REVIEW_COMPENDIUM.md`](research/reference/papers/IEEE_LITERATURE_REVIEW_COMPENDIUM.md) — **คลังวรรณกรรมวิจัยและบรรณานุกรมมาตรฐาน IEEE ฉบับสมบูรณ์สำหรับเล่มโปรเจกต์จบ** (รวมเปเปอร์วิชาการ 19 ฉบับพร้อมเลข DOI/ลิงก์ออนไลน์/ไฟล์ PDF ในโฟลเดอร์ + Datasheet ผู้ผลิต 10 รายการ)
- [`research/reference/sensor_comparison_and_market_analysis.md`](research/reference/sensor_comparison_and_market_analysis.md) — การเปรียบเทียบเทคโนโลยีเซนเซอร์ก๊าซในเครื่องวัดเชิงพาณิชย์กับเซนเซอร์ตระกูล MOX

---

## 2. คู่มือปฏิบัติการทดลองและการทดสอบระบบ (`testing/`)
- [`testing/DUAL_CHAMBER_REGRESSION_SOP.md`](testing/DUAL_CHAMBER_REGRESSION_SOP.md) — **คู่มือปฏิบัติการทดลองระบบ 2 Chamber แบบหลายระดับความเข้มข้น + Pre-Experiment Checklist ฉบับรวม** สำหรับเก็บข้อมูลเทรน Multi-Output Regression & TinyML `int8`
- [`testing/MANUAL_TESTING_GUIDE.md`](testing/MANUAL_TESTING_GUIDE.md) — คู่มือทดสอบฟังก์ชันระบบเว็บแอปพลิเคชัน 12 หน้า, RBAC, และชุดทดสอบอัตโนมัติ

---

## 3. สถาปัตยกรรมระบบ และ Machine Learning / TinyML (`architecture/` & `ml/`)
- [`ml/ADAPTIVE_ENOSE_AND_ML_ARCHITECTURE.md`](ml/ADAPTIVE_ENOSE_AND_ML_ARCHITECTURE.md) — **สถาปัตยกรรมระบบ Adaptive E-Nose และการออกแบบโมเดล ML / TinyML `int8` ฉบับรวม** (Feature $-\ln(R_s/R_{\text{clean}})$, Hybrid 3-Layer Safety, Multi-Output Concentration Regression, และกฎ `GroupKFold` ป้องกัน Data Leakage)
- [`architecture/web_platform_spec.md`](architecture/web_platform_spec.md) — เอกสารข้อกำหนดโครงสร้างระบบเว็บแพลตฟอร์มและการเชื่อมต่อข้อมูล

---

## 4. สไลด์นำเสนอ การเตรียมสอบ และแผนอัปเกรดฮาร์ดแวร์ `Rev A` (`product/`)
- [`product/PROJECT_DEFENSE_AND_SLIDES_TH.md`](product/PROJECT_DEFENSE_AND_SLIDES_TH.md) — **คู่มือสไลด์นำเสนอสอบวิจัย 20 สไลด์ + Pitch Deck โรงงาน 7 สไลด์ + คลังคำถาม-คำตอบเตรียมสอบครบทุกหมวดฉบับรวม**
- [`product/upgrade_VOC_box.md`](product/upgrade_VOC_box.md) — **รายการอุปกรณ์อัปเกรดฮาร์ดแวร์ชุดใหม่ (`Rev A` ที่สั่งซื้อจริงจาก Massmore):** `BME690, SPS30, SCD41, SHT41-F, INA226, LR7843, TCA9548A, Mini560` (ทำงานคู่กับแบบร่าง Backplane ใน [`../hardware/pcb/V2_PCB_PRELIMINARY_DESIGN_TH.md`](../hardware/pcb/V2_PCB_PRELIMINARY_DESIGN_TH.md))
