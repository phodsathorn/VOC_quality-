# 🌬️ VOC / E-Nose Industrial Telemetry & Research Platform
### ระบบตรวจวัดสารระเหยอินทรีย์ (VOC) และจมูกอิเล็กทรอนิกส์ปัญญาประดิษฐ์สำหรับห้องพ่นสีฝุ่น
*(Dual-Track Industrial Air Safety Monitoring & Multi-Output Concentration Regression Research Platform)*

---

## 🎯 ภาพรวมโครงการแบบ 2 แทร็ก (Dual-Track Project Overview)

โครงการนี้แบ่งขอบเขตการดำเนินงานออกเป็น **2 แทร็กที่เชื่อมโยงกันอย่างเป็นระบบ** (ยุบรวมข้อมูลจากเอกสารภาพรวมเดิมทั้งหมดไว้ที่เดียว):

| แทร็ก | เป้าหมายหลัก | สถาปัตยกรรมและการประมวลผล | เอกสารอ้างอิงหลัก |
|---|---|---|---|
| **Track 1: ระบบความปลอดภัยในโรงงาน (Factory Safety System)** | เฝ้าระวังอากาศหลังแผงกรอง (Post-Filter) แจ้งเตือนความปลอดภัย 3 ระดับ (`SAFE / WARNING / CRITICAL`) และแจ้ง Escalation ผ่าน LINE OA / Email *(**แจ้งเตือนเท่านั้น ไม่ได้ควบคุมพัดลมหรืออุปกรณ์ของโรงงาน** และไม่เคลมเป็นระบบ CEMS ตามกฎหมาย)* | Cloud Dashboard (Vercel) + FastAPI (Render) + PostgreSQL 16 + Hybrid Threshold & AI Screening | [`CORE_SPEC.md`](CORE_SPEC.md) |
| **Track 2: งานวิจัยเชิงวิชาการ (Academic Research Track)** | พิสูจน์ชุดจำลองกายภาพย่อส่วนแบบ **Dual-Chamber 3 พัดลม (Extractive Side-Stream Sampler)** แก้สมการฟิสิกส์วงจร MOX ทำ **Multi-Output Concentration Regression** เทียบค่าคาดหวังตามกฎแก๊สอุดมคติ ($PV=nRT$), เปรียบเทียบฮาร์ดแวร์ `PROTO` vs `Rev A`, และ (เป้าหมาย) รัน **TinyML `int8`** บน ESP32 *(ยังไม่ได้รวมเข้า firmware ดูหัวข้อสถานะจริง)* | Features $-\ln(R_s/R_{\text{clean}})$ + `GroupKFold(session_id)` + Benchmark (`RF` vs `PCA+SVR` vs `Float32 MLP` vs `Int8 TinyML` C++17 Header) | [`docs/research/MASTER_RESEARCH_AUDIT_AND_ROADMAP.md`](docs/research/MASTER_RESEARCH_AUDIT_AND_ROADMAP.md) |

### ⚠️ ขอบเขตการควบคุม (Control Scope)

- ระบบนี้เป็น **ระบบเฝ้าระวังและแจ้งเตือน** (Dashboard, Kiosk, LINE OA, Email) **ไม่ได้ต่อสายหรือสั่งงานพัดลมดูดอากาศ หรืออุปกรณ์ใด ๆ ของตู้พ่นสีโรงงาน**
- พัดลมที่ระบบสั่งได้มีเพียง **พัดลมเล็ก 3 ตัวภายในกล่องตรวจวัด** (`GPIO 25 / 26 / 4`) ใช้ดูดตัวอย่าง ระบายห้องทดลอง และหมุนเวียนอากาศในกล่อง ปุ่ม Boost และ L1 Fail-safe มีผลกับพัดลมชุดนี้เท่านั้น
- เมื่อค่าสูง ผู้ปฏิบัติงานต้องตรวจหรือเปิดพัดลมตู้ และออกจากพื้นที่เอง ตามขั้นตอนของโรงงาน
- การเชื่อมสัญญาณเข้าวงจรพัดลมโรงงาน (เช่น Dry Contact) อยู่ใน Roadmap เท่านั้น และต้องได้รับอนุญาตจากโรงงาน ช่างไฟฟ้า และ จป. ก่อน

### 📌 สถานะจริงของงาน (ตรวจกับโค้ด 2026-12-20)

| ส่วน | สถานะ |
|---|---|
| Firmware อ่านเซนเซอร์ 8 ตัว, OTA + Rollback, Offline Buffer, L1 Fail-safe (พัดลมกล่อง) | ✅ ทำแล้ว |
| Web Platform (Dashboard, Kiosk, Alerts, LINE OA, Email, Data Collection, Export) | ✅ ทำแล้ว |
| ML บนเซิร์ฟเวอร์ (RandomForest 2 คลาส) | ⚠️ มีแล้ว แต่ข้อมูลน้อยและยังไม่ได้ตรวจความน่าเชื่อถือ |
| ตัว export `int8` C++ header | ✅ รันกับข้อมูล Pilot แล้ว (`ml/train_edge_pilot.py`) — เป็นการทดสอบ pipeline เท่านั้น |
| **โมเดล ML รันบน ESP32 (Edge ML)** | 🧪 ใส่ในเฟิร์มแวร์ `v1.4.0` แล้ว แบบ passive (รายงานค่าอย่างเดียว ไม่สั่งงานอะไร) ผ่าน host test 113 checks / ⏳ ยังไม่ได้ compile และ OTA ขึ้นบอร์ด / โมเดลยังใช้งานจริงไม่ได้ (ข้อมูล Pilot 4 รอบ, R² ติดลบ) |
| ชุดข้อมูล Regression จริง | ⏳ มี Pilot 4 รอบ (2026-12-18) รอเก็บชุดหลัก |
| LCD / บัซเซอร์บนกล่อง | ⏳ ยังไม่มีใน firmware |
| ฮาร์ดแวร์ Rev A | 📝 ออกแบบเท่านั้น |

---

## 🧰 เทคโนโลยีที่ใช้ทั้งระบบ (Technology Stack)

| ชั้นระบบ (Layer) | เทคโนโลยีและไลบรารีหลัก | รายละเอียดการใช้งานในโปรเจกต์ |
|---|---|---|
| **Hardware (`PROTO` ปัจจุบัน)** | `ESP32-WROOM-32U` + เซนเซอร์ 8 ตัว + รีเลย์ 3 พัดลม | `MQ-2` (`GPIO 33`), `MQ-3` (`GPIO 36`), `MQ-8` (`GPIO 34`), `MQ-135` (`GPIO 39`) ผ่าน Divider `10kΩ/15kΩ`; `CCS811` (`I2C1: 21/22`); `MiCS-6814` ผ่าน `ADS1115` (`I2C2: 32/13`, Pull-up `100kΩ/10kΩ/100kΩ` + `A3=VDD`); `PMS5003` (`UART2: 16/17, SET=23`); `DHT22` (`GPIO 27`); พัดลม 3 ตัว (`GPIO 25, 26, 4`) |
| **Hardware (`Rev A` อัปเกรด)** | `ESP32-S3` (หรือ `WROOM-32U`) + ดิจิทัลโมดูลเกรดอุตสาหกรรม | `BME690` + `SPS30` + `SCD41` (NDIR CO₂) + `SHT41-F` + `MiCS-6814/ADS1115` + `TCA9548A` (I2C Mux) + `INA226` + `MOSFET LR7843` + `Mini560 5V/3.3V` (ดู [`docs/product/upgrade_VOC_box.md`](docs/product/upgrade_VOC_box.md)) |
| **Firmware & Edge AI** | C++17 (Arduino / ESP-IDF APIs) | `voc_esp32.ino` (`v1.3.0`): `analogReadMilliVolts()` ชดเชย eFuse, `ADS1115 GAIN_ONE`, Staggered Soft-Start พัดลม, TLS Root CA Verification สำหรับ Cloud OTA + Rollback, Offline Ring Buffer และ L1 Fail-safe *(ยังไม่มีโมเดล ML รันบนชิป)* |
| **Backend & Database** | Python 3.9+, FastAPI, Uvicorn, PostgreSQL 16 (`asyncpg`), Pydantic v2 | RESTful Telemetry Ingestion (`/api/ingest`), JWT RBAC 4 บทบาท, Auto SQL Migrator (`migrations/`), SLA Alert Watchdog, LINE Messaging API Webhook, Excel (`openpyxl`) & ML CSV Exporter แบบ Zero-Hardcode |
| **Machine Learning** | `scikit-learn`, `numpy`, `pandas`, `joblib` | Track 1: Multiclass Screening (`train_model.py`); Track 2: Multi-Output Concentration Regression & `int8` Quantized TinyML C++17 Exporter (`train_regression_benchmark.py` — ยังไม่ได้รันกับข้อมูลจริง) |
| **Frontend Web App** | React 19, Vite, Tailwind CSS v4, `react-router-dom`, `lucide-react`, `oxlint` | แดชบอร์ดเรียลไทม์ 2 ภาษา (TH/EN แยกสะอาด 100%), Kiosk หน้าห้องพ่นสี, แผงควบคุมพัดลมและตารางบันทึกผลการทดลอง 12 หน้า (5 ชีต Excel) |
| **Infra & Deployment** | Vercel (Frontend), Render (Backend), Neon (PostgreSQL), Docker Compose, GitLab CI | Production Cloud + รองรับ Local LAN Deployment |

---

## 🔗 ลิงก์ระบบจริง (Production Links)

| บริการ (Service) | ลิงก์ (URL) | รายละเอียด |
|---|---|---|
| 🌐 **Web Dashboard (Vercel)** | https://voc-quality.vercel.app | หน้าเว็บหลัก ระบบติดตามเรียลไทม์, แดชบอร์ด, Data Collection และ Kiosk |
| ⚙️ **Backend API (Render)** | https://voc-backend-api.onrender.com | FastAPI RESTful API Server |
| 📖 **API Interactive Docs** | https://voc-backend-api.onrender.com/docs | Swagger UI ทดสอบ API ทุก Endpoint |
| 🤖 **LINE OA Webhook Endpoint** | `https://voc-backend-api.onrender.com/api/line/webhook` | URL สำหรับตั้งค่าใน LINE Developers Console |
| 💻 **Git Repositories** | GitLab: `phodsathorn2004/voc_quality`<br>GitHub: `phodsathorn/VOC_quality-` | ซอร์สโค้ด Full-stack, ML Pipeline & Firmware |

---

## 🔐 บัญชีผู้ใช้งานและสิทธิ์การเข้าถึง (RBAC)

ระบบบังคับใช้ **Role-Based Access Control (RBAC)** ด้วย JWT Token ทั้งฝั่ง Frontend (`RoleProtectedRoute`) และ Backend (`Depends(require_roles(...))`) โดยกำหนดรหัสผ่านผ่าน Environment Variables เท่านั้น (ไม่เก็บรหัสผ่านจริงในเอกสารหรือซอร์สโค้ด):

| บทบาท (Role) | Username มาตรฐาน | หน้าเริ่มต้น (Landing) | สิทธิ์การเข้าถึง (Permissions) |
|---|---|---|---|
| 👑 **Administrator** | `admin` | `/` (Dashboard) | สิทธิ์เต็มระบบ: ตั้งค่า Threshold รายโซน, จัดการผู้ใช้/อุปกรณ์, อัปโหลด OTA, ตั้งค่า LINE OA |
| 🛠️ **Engineer** | `engineer` | `/` (Dashboard) | จัดการอุปกรณ์, บันทึก Maintenance, สอบเทียบ Baseline $R_0$, คุมพัดลมทดลอง & Data Collection, เทรนโมเดล AI |
| 👷 **Operator** | `operator` | `/kiosk` (Kiosk Mode) | ตรวจสอบค่าหน้าห้องพ่นสี, กดรับทราบ/ปิดงาน Alert (Acknowledge/Resolve), เร่งพัดลมกล่องตรวจวัด |
| 👁️ **Viewer / Auditor** | `viewer` | `/emissions` (Emissions) | ดูแดชบอร์ด, ประวัติย้อนหลัง, ตารางผลการทดลอง และดาวน์โหลดรายงานแบบอ่านอย่างเดียว (Read-only) |

---

## 📱 การใช้งาน LINE Bot แจ้งเตือนฉุกเฉิน (LINE OA Integration)

ระบบส่งแจ้งเตือนอัตโนมัติผ่าน **LINE Official Account** เมื่อเกิดเหตุการณ์ **SLA Escalation** (เกิด Alert ระดับ Warning เกิน 10 นาที หรือ Critical เกิน 5 นาที โดยไม่มีผู้กดรับทราบหน้างาน) พร้อมตรวจสอบลายเซ็น `X-Line-Signature` ทุก Request:

| คำสั่งในแชท LINE | ตัวอย่าง | คำอธิบายผลลัพธ์ |
|---|---|---|
| `BIND <BOX_ID>` | `BIND BOX-001` | ผูกบัญชี LINE เพื่อรับ Push Alert เมื่อกล่องที่ระบุเกิดเหตุเกินเวลา SLA |
| `UNBIND <BOX_ID>` | `UNBIND BOX-001` | ยกเลิกการรับแจ้งเตือนจากกล่องที่ระบุ |
| `STATUS` | `STATUS` | แสดงรายชื่อกล่องเซนเซอร์ทั้งหมดที่บัญชีนี้กำลังผูกรับแจ้งเตือนอยู่ |
| `HELP` | `HELP` | แสดงคำสั่งและคู่มือการใช้งานบอททั้งหมด |

**Environment Variables สำหรับ LINE Webhook ใน Backend:**
- `LINE_CHANNEL_ACCESS_TOKEN`: Long-lived Channel Access Token
- `LINE_CHANNEL_SECRET`: Channel Secret สำหรับตรวจ HMAC-SHA256 Signature
- `LINE_TARGET_GROUP_ID`: Group ID กลางสำหรับแจ้งเตือนเข้ากลุ่มปฏิบัติการ (ทางเลือก)

---

## 🖥️ แผนผังหน้าเว็บแอปพลิเคชันทั้งระบบ (Web Application Routes)

| หน้าเว็บ | Route | สิทธิ์ที่เข้าได้ | ฟังก์ชันหลัก |
|---|---|---|---|
| **Dashboard** | `/` | ทุกบทบาท | แดชบอร์ดสรุปสถานะความปลอดภัย 4 บล็อก, กราฟแนวโน้ม 24 ชม., ถาดสไลด์ดูค่าดิบ 8 หัววัดสด (`TelemetryDrawer`), เรดาร์เปรียบเทียบลายพิมพ์ก๊าซ |
| **Kiosk Mode** | `/kiosk` | Operator, Engineer, Admin | หน้าจอสัมผัสตัวเลขใหญ่ประจำหน้าห้องพ่นสี, ปุ่มเร่ง **พัดลมกล่องตรวจวัด 100%** (ไม่ใช่พัดลมตู้พ่นสี), นับถอยหลัง SLA |
| **Alerts & Incidents** | `/alerts` | Operator, Engineer, Admin | ตารางจัดการเหตุผิดปกติ 5 สถานะ, นับถอยหลัง SLA 5/10 นาที, ถาดบันทึกวิธีแก้ไขปัญหา (Resolution Drawer) |
| **Airflow Diagram** | `/airflow` | ทุกบทบาท | แผนภาพเวกเตอร์ SVG จำลองทิศทางลมห้องพ่นสี แผงกรอง และปล่องระบาย *(แสดงป้ายข้อมูลจำลองชัดเจนเมื่อไม่มีเซนเซอร์วัดความเร็วลมจริง)* |
| **Emissions Report** | `/emissions` | ทุกบทบาท | รายงานประมาณการมวลสารรายปีเพื่อการติดตามภายใน *(ติดป้าย Non-CEMS / Internal Estimate ชัดเจน)* พร้อมฟอร์มบันทึกผลตรวจแล็บออฟไลน์ |
| **Safety Reference** | `/air-quality-guide` | ทุกบทบาท | ตารางอ้างอิงเกณฑ์ความปลอดภัยสารเคมีอุตสาหกรรม (OSHA / NIOSH / ACGIH / ISO 16000) และคำแนะนำอุปกรณ์ PPE |
| **History & Export** | `/history` | ทุกบทบาท | ค้นหาข้อมูลย้อนหลังรายชั่วโมง/รายวันตามกล่องและช่วงวันที่ พร้อมปุ่ม Export CSV |
| **Maintenance** | `/maintenance` | Engineer, Admin | คำนวณดัชนีสุขภาพเซนเซอร์ (Health Index 0–100%), อายุฟิลเตอร์สะสม (Virtual PM Proxy), สั่งสอบเทียบ Zero-Air Baseline และบันทึกงานซ่อมบำรุง |
| **Devices & OTA** | `/devices` | Engineer, Admin | ทะเบียนกล่องตรวจวัด, สถานะ Online/Offline, ชั่วโมงทำงานรายหัววัด (`sensor_runtime`), และจัดการอัปเดตเฟิร์มแวร์ Cloud TLS OTA |
| **Data Collection** | `/data-collection` | Engineer, Admin | แผงควบคุมพัดลม 3 ตัว (4 สเตจตามใบงาน 25 นาที), แสดงค่าความต้านทานจริง $R_s$ (`kΩ`) และ $R_s/R_0$ สด, สร้าง Session เก็บข้อมูลพร้อมปริมาตรสาร |
| **Experiment Tables** | `/experiment-tables` | ทุกบทบาท (แก้ไขได้เฉพาะ Eng/Admin) | สมุดตารางบันทึกผลการทดลอง 12 หน้า (5 ชีตมาตรฐาน) คำนวณจากข้อมูลจริง 100% (Zero-Hardcode) พร้อมปุ่มส่งออก `.xlsx` และ ML CSV |
| **Settings** | `/settings` | Admin เท่านั้น | ตั้งค่าเกณฑ์ Warning/Critical รายโซน, จัดการบัญชีผู้ใช้ RBAC, และตั้งค่าช่องทางแจ้งเตือน (พร้อม Mask ค่า Secret อัตโนมัติ) |

---

## 📡 รูปแบบข้อมูลจากฮาร์ดแวร์ (`POST /api/ingest` — Firmware `v1.3.0+`)

กล่อง ESP32 ส่งข้อมูล Telemetry พร้อม Device Token (`X-Device-Token` หรือ `Authorization: Bearer`) ทุก 2.5–3 วินาที:

```json
{
  "box_id": "BOX-001",
  "hw_rev": "PROTO",
  "session_id": null,
  "device_uptime_sec": 7420,
  "temp": 28.5,
  "rh": 55.2,
  "pm25": 12.0,
  "pm10": 16.0,
  "tvoc": 64.0,
  "eco2": 450.0,
  "mq2": 410,
  "mq3": 385,
  "mq8": 340,
  "mq135": 420,
  "mics_co": 2980.0,
  "no2": 892.0,
  "nh3": 2740.0,
  "mics_vdd": 3298.0
}
```

---

## 🗂️ โครงสร้างโฟลเดอร์ทั้งโปรเจกต์ (Repository Structure)

```text
paper_sensor_VOC/
├── AGENTS.md                        # กฎเหล็กการถามก่อนลบไฟล์และการบันทึก Logbook สำหรับเขียนเล่มรายงาน
├── CORE_SPEC.md                     # สเปกหลัก (Single Source of Truth) ของระบบกล่อง IoT และแพลตฟอร์มโรงงาน
├── README.md                        # คู่มือหลักฉบับรวมทั้งโปรเจกต์ (ไฟล์นี้)
├── data/
│   └── deprecated_pre_2026-12-12/   # ชุดข้อมูลกักกันก่อนแก้ R Pull-up (ห้ามเทรน ML — ใช้พล็อตเทียบ Before/After ในบทที่ 4)
├── docs/                            # ศูนย์รวมเอกสารวิจัย สถาปัตยกรรม สไลด์เตรียมสอบ และคู่มือแล็บ (ดู docs/README.md)
├── hardware/
│   ├── current_wroom32/             # สคริปต์สร้างและตรวจผังวงจร EasyEDA / IEC ของชุด PROTO
│   ├── firmware/
│   │   ├── voc_esp32/               # เฟิร์มแวร์หลัก v1.3.0 (voc_esp32.ino + voc_logic.h)
│   │   ├── sensor_diag/             # สเก็ตช์วินิจฉัยฮาร์ดแวร์แยกทีละตัว (Serial Command)
│   │   └── tests/                   # ชุดทดสอบเฟิร์มแวร์ C++17 บนคอมพิวเตอร์ (logic 128 + edge model 113 checks)
│   ├── pcb/                         # แบบร่างสถาปัตยกรรม PCB Backplane รุ่น 2 (Rev A JST-XH)
│   ├── validation/                  # ข้อมูลจำเพาะเซนเซอร์ Datasheet และกฎตรวจจับความผิดปกติของสัญญาณ
│   └── wiring/                      # ผังการต่อสายวงจร Dual I2C, พัดลม 3 ตัว และตัวต้านทาน Pull-up
├── logbook/                         # บันทึกประวัติการพัฒนา ข้อผิดพลาด และการแก้ไขตามลำดับเวลา
└── vocs-website/
    ├── backend/                     # FastAPI Server, core/ services/ routers/ (แยกจาก main.py), SQL Migrations (001–009, schema อยู่ที่นี่ที่เดียว) & Unit Tests (69 tests)
    ├── frontend/                    # React + Vite Dashboard, 2-Language Locales, Physics Converter & Unit Tests (38 tests)
    └── ml/                          # สคริปต์เทรน Classification (train_model.py) & Multi-Output Regression + ตัว export TinyML int8 (train_regression_benchmark.py)
```

---

## 💻 การติดตั้ง รันระบบ และชุดทดสอบทั้งหมด (Local Setup & Verification Suite)

### 1. รันระบบในเครื่อง (Local Development)
```bash
# 1) รัน Backend API (พอร์ต 8000)
cd vocs-website/backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000 --reload

# 2) รัน Frontend Web App (พอร์ต 5173)
cd vocs-website/frontend
npm install
npm run dev
```

### 2. รันชุดทดสอบอัตโนมัติครบทุกส่วน (Mandatory QA Gate)
```bash
# ทดสอบ Backend API, RBAC, Security & Circuit Math (69 tests)
vocs-website/backend/venv/bin/python -m unittest discover -s vocs-website/backend/tests -p "test_*.py" -v

# ทดสอบ Frontend Unit Tests (38 tests), Linter (0 errors) และ Production Build
npm --prefix vocs-website/frontend test
npm --prefix vocs-website/frontend run lint
npm --prefix vocs-website/frontend run build

# ทดสอบตรรกะ Firmware C++17 บนเครื่องโฮสต์ (128 assertions) และตรวจความตรงกันของ Pinout ใน Schematic
c++ -std=c++17 -Wall -Wextra hardware/firmware/tests/test_logic.cpp -o /tmp/test_voc_logic && /tmp/test_voc_logic
# Edge ML: ฟีเจอร์ + int8 MLP บนเฟิร์มแวร์ต้องตรงกับ Python (113 checks)
c++ -std=c++17 -Wall -Wextra -Ihardware/firmware/voc_esp32 hardware/firmware/tests/test_edge_model.cpp -o /tmp/test_edge && /tmp/test_edge
python3 hardware/current_wroom32/generate_schematic.py --check
```

---

## 📋 กติกาการทำงานและธรรมาภิบาลข้อมูลวิจัย
- ปฏิบัติตามข้อกำหนดใน [`AGENTS.md`](AGENTS.md) อย่างเคร่งครัด: **ต้องถามยืนยันก่อนลบไฟล์ทุกครั้ง** และต้องบันทึกทุกการแก้ไข/ข้อผิดพลาดลงใน [`logbook/`](logbook/README.md) ควบคู่กับ [`docs/research/PROJECT_ERROR_AND_EVOLUTION_CHRONICLE.md`](docs/research/PROJECT_ERROR_AND_EVOLUTION_CHRONICLE.md) เพื่อใช้อ้างอิงเขียนเล่มรายงานวิจัย
- ห้ามบันทึกรหัสผ่าน API Key Token หรือ Database URL จริงลงในเอกสารหรือซอร์สโค้ดเด็ดขาด
