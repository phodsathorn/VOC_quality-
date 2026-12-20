# 2026-12-20 — แก้บั๊ก Sample ID ถูกเขียนทับ, ระบุขอบเขต "แจ้งเตือนได้แต่ไม่คุมพัดลมโรงงาน" และแก้เอกสารให้ตรงกับโค้ด

## สรุป
ตรวจโปรเจคทั้งหมดเทียบสิ่งที่เอกสารเคลมกับโค้ดจริง แล้วแก้ 3 เรื่อง: (1) บั๊ก Sample ID ที่ผู้ใช้ตั้งเป็น `pilot` ถูกเปลี่ยนเป็น `SMP-<id>` ทันทีที่กดเริ่มทดสอบ ทำให้รอบ Pilot `#5–#7` (2026-12-18) ไม่มีป้ายชื่อ (2) ข้อความใน README / CORE_SPEC / UI ที่อ่านแล้วเหมือนระบบสั่งพัดลมตู้พ่นสีโรงงานได้ ทั้งที่จริงสั่งได้แค่พัดลมเล็ก 3 ตัวในกล่องตรวจวัด (3) README เคลมว่ามี int8 TinyML รันบน ESP32 และตัวเลขชุดทดสอบไม่ตรงกับของจริง

## สิ่งที่เปลี่ยน
### 1. Sample tag (บั๊กข้อมูลการทดลอง)
- `vocs-website/backend/migrations/008_training_sample_tag.sql` (ใหม่): เพิ่มคอลัมน์ `training_sessions.sample_tag VARCHAR(100)` และ backfill จาก `note` แบบเดิมที่ขึ้นต้นด้วย `[tag] ` (ข้าม `[AUTO-...]`)
- `vocs-website/backend/routers/training.py`: `SessionCreate` / `SessionUpdate` รับ `sample_tag` (ตัดช่องว่าง, ว่างเป็น `NULL`, ยาวสุด 100), INSERT เป็นพารามิเตอร์ `$9`, คืนค่าใน POST / GET list / PATCH
- `vocs-website/backend/main.py`: `GET /api/active-session` คืน `sample_tag` ด้วย
- `vocs-website/frontend/src/utils/sampleTag.js` (ใหม่): `normalizeSampleTag`, `legacyTagFromNote`, `resolveSessionTag`
- `vocs-website/frontend/src/pages/DataCollection.jsx`: ส่ง `sample_tag` แยกจาก `note`, **เลิก `setSampleId('SMP-<id>')` หลังสร้าง session** (ทั้ง Auto-Test และ Manual), แสดงเลข session ใน DB เป็นป้ายเล็ก `รอบใน DB #<id>` แทน, ตาราง Past sessions แสดง tag ใต้รหัส, CSV export เพิ่มคอลัมน์ `Sample_Tag`, ค่าเริ่มต้นช่องเป็นว่าง (placeholder `เช่น pilot-run1`)

### 2. ขอบเขตการควบคุมพัดลม
- `CORE_SPEC.md` หัวข้อ 1.3 เพิ่ม Non-claim **[ล็อก]**: ระบบแจ้งเตือนได้แต่ไม่ได้ควบคุมพัดลม/อุปกรณ์โรงงาน และหัวข้อ 8 แถว L1 ระบุ "พัดลมกล่องตรวจวัด"
- `README.md` เพิ่มหัวข้อ "ขอบเขตการควบคุม" และแก้ Track 1, บทบาท Operator, หน้า Kiosk
- `frontend/src/locales/th.js`, `en.js`: `fanBooster`, `demoBooster`, `kioskBoosterBtn`, `timelineFanBoosted` เป็น "พัดลมกล่องตรวจวัด"
- `frontend/src/pages/Kiosk.jsx`: ปุ่มเปลี่ยนเป็น "เร่งพัดลมกล่องตรวจวัด 100%" + บรรทัด "ไม่ได้ควบคุมพัดลมตู้พ่นสี" และหน้าจอขณะทำงานเพิ่มกล่องเตือนให้ผู้ปฏิบัติงานตรวจพัดลมตู้เองหรือออกจากพื้นที่
- `frontend/src/pages/AirflowDiagram.jsx`: ป้าย "Exhaust Fans Active" / "Exhaust Blower" เปลี่ยนเป็น "พัดลมกล่องตรวจวัด"
- `backend/main.py` docstring ของ `/api/devices/{box_id}/fan-boost`

### 3. ความถูกต้องของเอกสาร
- `README.md`: เพิ่มตาราง "สถานะจริงของงาน", แก้แถว Firmware (ไม่มีโมเดลบนชิป), Track 2 (TinyML เป็นเป้าหมาย), ตัวเลขชุดทดสอบ (Backend 69, Frontend 38, Firmware 128), Migrations 001–008
- `backend/tests/test_migrator.py`: กฎเดิมบังคับให้ทุกไฟล์ migration มี `CREATE TABLE` ปรับให้ยอมรับ `ALTER TABLE` ด้วย เพราะ migration ที่เพิ่มคอลัมน์อย่างเดียวถูกต้อง
- `backend/tests/test_consolidated_features_and_roles.py`: เพิ่มการตรวจว่า `sample_tag` ถูกตัดช่องว่าง เก็บเป็นพารามิเตอร์ INSERT และคืนในผลลัพธ์
- `frontend/tests/sampleTag.test.js` (ใหม่): 7 เคส

## ข้อผิดพลาดและสาเหตุรากเหง้า
- **Sample ID ถูกเขียนทับ:** `DataCollection.jsx` ใช้ state `sampleId` ตัวเดียวทำสองหน้าที่ คือป้ายชื่อของผู้ใช้ และรหัส session ใน DB หลัง `POST /api/training/sessions` โค้ดเรียก `setSampleId('SMP-' + createdId)` ทับค่าที่ผู้ใช้พิมพ์ ส่วนป้ายชื่อถูกเก็บได้เพียงทางเดียวคือแปะหน้า `note` เป็น `[pilot] ` ผ่าน regex `!/^SMP-(\d+|2026-0842)$/` ผลคือ **รอบแรก** ของชุดยังเก็บ `[pilot]` ไว้ใน note ได้ แต่ตั้งแต่ **รอบที่ 2** ช่องกลายเป็น `SMP-4` ซึ่งตรง regex จึงไม่มีป้ายชื่ออีกเลย อีกทั้ง `/api/active-session` ตอนโหลดหน้าก็เขียนทับเป็น `SMP-<id>` อีกครั้ง
- **ข้อความพัดลม:** คำว่า "พัดลมดูดอากาศ" / "Exhaust Fan" ถูกใช้กับพัดลมกล่อง ทั้งที่ในบริบทหน้าตู้พ่นสี คนงานจะเข้าใจว่าเป็นพัดลมตู้ ระบบไม่มีสายหรือรีเลย์ต่อไปยังพัดลมโรงงาน (firmware `FAN_INTAKE 25`, `FAN_EXHAUST 26`, `FAN_AUX 4` เป็นรีเลย์บนบอร์ดกล่องเท่านั้น)
- **README เคลม TinyML:** `voc_esp32.ino` ไม่มีการ include header โมเดลหรือโค้ด inference, `voc_edge_model.h` มีอยู่แค่ใน `data/sandbox_sim_8classes/` (ข้อมูลจำลอง) ขณะที่ `CORE_SPEC.md` หัวข้อ 16 ระบุถูกต้องว่า "Not started"

## ผลกระทบต่อชุดข้อมูลวิจัย
- Session Pilot `#4–#7` (2026-12-18): ค่าเซนเซอร์ใช้ได้ตามเดิม ปัญหาอยู่ที่ป้ายชื่อเท่านั้น หลัง deploy migration 008 แล้ว `#4` จะได้ tag จาก note อัตโนมัติ (ถ้า note ขึ้นต้นด้วย `[pilot]`) ส่วน `#5–#7` ต้องตั้ง tag ย้อนหลังด้วย `PATCH /api/training/sessions/{id}` body `{"sample_tag": "pilot"}` (ผู้ใช้ทำเองผ่าน Swagger หลังตรวจว่าเลข session ถูกต้อง)
- ข้อมูลที่เก็บหลัง deploy ครั้งนี้มีป้ายชื่อครบทุกรอบ

## การตรวจสอบ (QA Gate)
- Backend: `69/69` ผ่าน (รันด้วย venv Linux แยก)
- Frontend: `38/38` ผ่าน, `oxlint` 0 errors (32 warnings เดิม, `DataCollection.jsx` ลดจาก 3 เหลือ 2), `vite build` ผ่าน
- Firmware logic: `128/128` assertions ผ่าน (ไม่ได้แก้ firmware)

## การตัดสินใจ/ข้อสมมติ
- เก็บป้ายชื่อเป็นคอลัมน์แยกแทนการแปะใน `note` เพื่อให้ export / query / group ได้ตรง ๆ
- ลำดับ deploy: backend (Render, รัน migration 008 ตอนสตาร์ต) ก่อน frontend ถ้า frontend ขึ้นก่อน backend รุ่นเก่าจะทิ้งฟิลด์ `sample_tag` เงียบ ๆ
- ยังไม่แตะเรื่องเชื่อมพัดลมโรงงาน ใส่ไว้เป็น Roadmap ที่ต้องได้รับอนุญาตจากโรงงานและ จป.

## งานค้างและขั้นตอนถัดไป
1. Commit + deploy (ผู้ใช้เป็นคนสั่ง)
2. ตั้ง `sample_tag` ย้อนหลังให้ session `#5–#7`
3. ไฟล์ `frontend/src/utils/__tests__/purgeReadiness.test.js` (untracked) เนื้อหาต่างจาก `tests/purgeReadiness.test.js` และ `npm test` ไม่ได้รัน รอผู้ใช้ตัดสินใจว่าจะรวมหรือลบ
4. ปรับโครงสร้าง `main.py` / `DataCollection.jsx` ตามแผนในรายงานตรวจสอบ

## อัปเดตเวลา 15:58 ICT — ตรวจ note ของ session จริงบน production
อ่าน `GET /api/training/sessions` จาก production แล้ว พบว่า **ป้ายชื่อของรอบ Pilot ไม่ได้หาย** เพราะผู้ใช้พิมพ์รหัสใหม่ทุกรอบก่อนกดเริ่ม (ค่าในช่องจึงไม่ตรง regex `SMP-\d+`) ป้ายจึงถูกเก็บไว้หน้า `note` ครบทั้ง 4 รอบ:

| Session | label | target_ppm | note | เฟรม |
|---|---|---:|---|---:|
| #4 | AMBIENT | 0 | `[PILOT-AIR-01] [AUTO-4STAGE] PILOT 0 ml clean air baseline` | 32 |
| #5 | ALCOHOL | 2,700 | `[PILOT-ALC-02ML] [AUTO-4STAGE] PILOT Alcohol 70% 0.2 ml (1 tick 10ml syringe)` | 31 |
| #6 | ALCOHOL | 5,400 | `[PILOT-ALC-04ML] [AUTO-4STAGE] PILOT Alcohol 70% 0.4 ml (2 ticks 10ml syringe)` | 32 |
| #7 | ALCOHOL | 8,100 | `[PILOT-ALC-06ML] [AUTO-4STAGE] PILOT Alcohol 70% 0.6 ml (3 ticks 10ml syringe)` | 32 |

- แก้ข้อสรุปก่อนหน้า: **ไม่ต้อง PATCH #5–#7 ย้อนหลัง** migration 008 จะ backfill `sample_tag` จาก note ให้ทั้ง 4 รอบเอง บั๊กเดิมยังมีอยู่จริง แต่จะเกิดเฉพาะตอนที่ไม่ได้พิมพ์รหัสใหม่ระหว่างรอบ
- ข้อสังเกตเพิ่ม: session #1 (126,906 เฟรม, 2026-12-03 ถึง 12-16) และ #2 (5,052 เฟรม, 12-08 ถึง 12-15) เปิดค้างหลายวัน ถูกติดป้าย AMBIENT และมี `target_ppm = 50` ซึ่งเป็นค่าเริ่มต้นของฟอร์ม ไม่ใช่ค่าที่วัดจริง ไม่ควรใช้เป็นข้อมูลอากาศสะอาดตอนเทรน ควร flag เป็น SUSPECT
