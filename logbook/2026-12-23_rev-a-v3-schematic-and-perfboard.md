# 2026-12-23 — Rev A v3: schematic และแผงไข่ปลา 9×15 cm

## อัปเดตเวลา 02:29 ICT

**ที่มา:** ผู้ใช้สั่งชิ้นส่วน Rev A แล้ว (JC8048W550C, BME690, SPS30, SGP41, SCD41, SHT41-F, TCA9548A, INA226, Mini560 5V/3.3V, PC817 4CH/8CH, LR7843, G3MB-202P 2CH, โมดูลพัดลม 5V, สาย MX1.25 2P/4P, บอร์ดไข่ปลา 9×15 cm, PETG) และขอ schematic กับแบบวางแผงไข่ปลา

**ตรวจแบบเดิม** (`hardware/pcb/rev_a/RevA_Electrical_Schematic.*`, `RevA_Perfboard_9x15cm_Layout.*` ลงวันที่ 22 ธ.ค. ยังไม่ได้ commit และไม่มีสคริปต์ที่ใช้สร้าง) พบปัญหา:
1. ใช้ IO18 เป็นขา Aux/Alarm แต่บน JC8048W550C ขา IO18 คือ GT911 INT (R17 0 Ω) การขับขานี้อาจทำให้ address ของ touch เปลี่ยนหรือขับชนกัน
2. วาง JST MX1.25 บนแผงไข่ปลา ซึ่ง pitch 1.25 mm ลงรู 2.54 mm ไม่ได้
3. INA226 (shunt R100 วัดได้สูงสุด 0.82 A) วางไว้วัดราง 5V ทั้งหมด รวมจอด้วย จึงค่าตันได้
4. ไม่มีวงจรกันต่อขั้วกลับ/TVS และไม่มี pull-down ที่ขา PWM / alarm

**ทำ:** `generate_rev_a_v3.py` สร้าง `RevA_v3_Schematic.svg/.png`, `RevA_v3_Perfboard_9x15cm.svg/.png` และ `README_RevA_v3_TH.md` (แผนที่ขา, I2C, ไฟเลี้ยง, ของที่ต้องซื้อเพิ่ม, ลำดับทดสอบ, สิ่งที่ต้องตรวจเมื่อของมาถึง)
- ขา: IO19/IO20 = I2C (ใช้ร่วม GT911) → TCA9548A 0x70, IO17 = FAN_PWM → LR7843, IO11 = ALARM → PC817 → J30 → กล่อง SSR แยก, ห้ามใช้ IO18
- INA226 วัดเฉพาะสาขา +5V_LOAD (SPS30 + พัดลม)
- ไม่ได้ลบหรือแก้ไฟล์แบบเดิม

**ยังไม่ยืนยัน:** ลำดับขา P1–P4 จาก silkscreen จริง, ขนาดจริงของโมดูล, ชนิดโมดูลพัดลม (มอเตอร์เปล่าหรือมีวงจรขับในตัว)

## อัปเดตเวลา 02:34 ICT — วาด schematic ใหม่แบบสัญลักษณ์อุปกรณ์ และลบไฟล์ของ Gemini

- ผู้ใช้สั่งลบไฟล์ Rev A ชุดเดิมที่ Gemini สร้าง (ผู้ใช้อนุมัติการลบใน chat): `RevA_Electrical_Schematic.png/.svg`, `RevA_Perfboard_9x15cm_Layout.png/.svg` (ไฟล์ untracked ไม่เคย commit)
- ผู้ใช้ส่งตัวอย่าง schematic แบบ Proteus (สัญลักษณ์อุปกรณ์ + สายต่อ) จึงวาด `RevA_v3_Schematic` ใหม่ด้วย `schematic_v3.py` (schemdraw) ใช้สัญลักษณ์ IC, ตัวต้านทาน, ตัวเก็บประจุ, ไดโอด, Zener, ฟิวส์, มอเตอร์, optocoupler, header และ net label
- `generate_rev_a_v3.py` เหลือหน้าที่สร้างแบบวางแผงไข่ปลาอย่างเดียว
- วงจรและการเลือกขาไม่เปลี่ยนจากรอบก่อน

## อัปเดตเวลา 02:43 ICT — เปลี่ยน schematic เป็นไฟล์ KiCad

- ผู้ใช้ส่งตัวอย่าง schematic ที่ทำใน KiCad 9 (แผ่น A3 มีกรอบ, title block, กล่องโมดูลสีเหลือง, สายสีต่อตรงระหว่างโมดูล) จึงเปลี่ยนมาสร้างเป็นไฟล์ KiCad จริง `RevA_v3.kicad_sch` (+ `.kicad_pro`) จาก `kicad_rev_a_v3.py` symbol ทุกตัวฝังอยู่ในไฟล์ จึงไม่ต้องใช้ library ภายนอก
- export ด้วย kicad-cli 7.0.11 เป็น `RevA_v3_Schematic.pdf/.svg/.png`
- ตรวจ netlist (`kicad-cli sch export netlist`): 42 net ถูกต้องตามที่ออกแบบ ขาที่ไม่ได้ต่อ 10 ขาเป็นขาที่ตั้งใจเว้นไว้ (nc) ทั้งหมด ระหว่างทำพบและแก้ 3 จุด คือ T-junction ที่ CLI ไม่นับว่าต่อกัน, สาย SDA/SCL ซ้อนทับกับราง 3V3/GND ของ J10 และ J14 ทับแถวขา SC4 ของ TCA, และสายคร่อม R5 จนลัดวงจร
- ลบ `schematic_v3.py` (เวอร์ชัน schemdraw ที่ทำเมื่อชั่วโมงก่อน) เพราะถูกแทนด้วยไฟล์ KiCad

## อัปเดตเวลา 02:48 ICT — ทำ schematic ให้อ่านง่ายขึ้น

- เปลี่ยนสายยาวที่ลากข้ามแผ่น (I2C ที่แยกจาก TCA9548A ไป 8 ช่อง, SDA/SCL, FAN_PWM, ALARM จากจอ) เป็น global net label ชื่อเดียวกัน = สายเดียวกัน
- จัด block เป็นตาราง มีหมายเลข 1–6 (Power, Controller, I2C, Fan, Alarm) และเพิ่มกรอบ "How to read this sheet" อธิบาย label และสีสาย
- ราง 3V3/5V ที่ต่อเข้าขาด้านซ้ายใช้ label แทนลูกศรแนวนอน, ย้าย C3 ไปเป็นบล็อกแยก
- ตรวจ netlist ซ้ำ: 42 net เหมือนเดิมทุกเส้น (global label ต่อกับ power net ชื่อเดียวกันถูกต้อง)
