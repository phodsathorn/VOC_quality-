# ⚡ VOC / E-Nose Hardware & Embedded Firmware

โฟลเดอร์นี้รวบรวมทรัพยากรทุกอย่างที่เกี่ยวข้องกับ **ฮาร์ดแวร์, แผนผังวงจร (Schematics / PCB), การเดินสายเซนเซอร์ (Wiring), การทดสอบ (Diagnostics), และเฟิร์มแวร์ไมโครคอนโทรลเลอร์ (Firmware)** ของระบบ VOC / E-Nose ทั้งหมดไว้ในที่เดียว

---

## 📁 โครงสร้างโฟลเดอร์ (Directory Layout)

```text
hardware/
├── current_wroom32/                 # แผนผังวงจรระบบ ESP32-WROOM-32 ปัจจุบัน (EasyEDA + IEC SVG)
│   ├── generate_schematic.py        # สคริปต์สร้างแผนผัง EasyEDA + cross-check ขาจากเฟิร์มแวร์
│   ├── generate_iec_circuit_diagram.py # สคริปต์สร้างแผนผังวงจรมาตรฐาน IEC (SVG)
│   └── VOC_WROOM32_*                # ไฟล์ JSON / SVG / connections / verification ที่สร้างจากสคริปต์
│
├── production_modules/              # แบบ carrier บอร์ดโมดูลรุ่นผลิต (Rev A — SHT40/SGP41/SPS30/ZE03)
│   ├── generate_schematic.py        # สคริปต์สร้างแผนผัง EasyEDA Rev A
│   ├── validate_pro_snapshot.py     # สคริปต์ตรวจ snapshot จาก EasyEDA Pro
│   └── README.md                    # เอกสารประกอบ Rev A
│
├── tools/                           # เครื่องมือ Python ใช้ร่วมกัน (EasyEDA primitives, firmware pin parser, --check)
│   ├── easyeda_primitives.py
│   ├── firmware_pins.py
│   └── cli_check.py
│
├── firmware/                        # โค้ดเฟิร์มแวร์หลักที่ใช้งานบนบอร์ดจริง
│   ├── voc_esp32/
│   │   ├── voc_esp32.ino            # ซอร์สโค้ด Arduino/C++ หลัก (ESP32)
│   │   ├── voc_logic.h              # ฟังก์ชัน pure logic (semver, OTA URL guard, ring buffer, URL encode)
│   │   ├── secrets.example.h        # ตัวอย่างการตั้งค่า Wi-Fi, Device Token และ OTA Credentials
│   │   └── secrets.h                # ข้อมูลความลับจริง (Git-ignored)
│   └── tests/
│       └── test_logic.cpp           # Host C++17 unit tests สำหรับ voc_logic.h
│
├── pcb/                             # แผนผังและงานออกแบบแผงวงจรพิมพ์ (EasyEDA / Gerber)
│   ├── V2_PCB_PRELIMINARY_DESIGN_TH.md # เอกสารการออกแบบบอร์ด PCB V2
│   ├── easyeda_v2_update_guide.md   # คู่มือการวาดวงจรและอัปเดต EasyEDA
│   └── assets/
│       └── v2-pcb-preliminary-layout.svg # ภาพเลย์เอาต์การจัดวางตำแหน่งชิ้นส่วนบน PCB
│
├── wiring/                          # แผนผังการต่อสายและ Pinout ระดับฮาร์ดแวร์
│   └── wiring_design.md             # รายละเอียดการต่อขาเซนเซอร์ และวงจรตัวแบ่งแรงดัน
│
├── validation/                      # กระบวนการตรวจสอบและสอบเทียบเซนเซอร์
│   ├── SENSOR_VALIDATION.md         # ขั้นตอนการเบิร์นอิน (Burn-in) และวิเคราะห์ Drift
│   └── experimental_components.md   # รายการชิ้นส่วนและสเปกโมดูลเซนเซอร์
│
└── tests_and_diagnostics/           # เฟิร์มแวร์และสเก็ตช์ทดสอบย่อย
    ├── diagnostics/
    │   └── debug_diagnostic/        # สเก็ตช์ทดสอบ Dual-Bus I2C Scanner, DHT22, PMS5003
    ├── firmware-tests/
    │   ├── test_dht22_only/         # สเก็ตช์ทดสอบอ่านค่า DHT22 แบบเดี่ยว
    │   ├── test_1st_air_quality_box/# โค้ดต้นแบบกล่องวัดชุดแรก
    │   └── i2c_scanner/             # สเก็ตช์สแกน I2C อย่างง่าย
    └── legacy-firmware/
        └── air_quality_monitor/     # เฟิร์มแวร์ทดลองรุ่นเก่า (Legacy archive — ห้ามแฟลชใช้งานจริง)
```

---

## 🔌 สรุปการเชื่อมต่อฮาร์ดแวร์ (Hardware Pin Mapping - Current ESP32-WROOM-32)

อ้างอิงตาม `hardware/firmware/voc_esp32/voc_esp32.ino` และ [`CORE_SPEC.md`](../CORE_SPEC.md) ข้อ 4.1:

| เซนเซอร์ | เทคโนโลยี | สารเป้าหมาย | ช่องสัญญาณ ESP32 / IC | แรงดัน / หมายเหตุ |
|---|---|---|---|---|
| **MQ-2** | MOS Semiconductor | ก๊าซไวไฟ, LPG, โพรเพน, มีเทน | **ADC1 CH5 (GPIO 33)** | ผ่านตัวแบ่งแรงดัน 10k/15k (5V ➔ ≤3.18V) |
| **MQ-3** | MOS Semiconductor | แอลกอฮอล์, ทินเนอร์, ไอระเหยตัวทำละลาย | **ADC1 CH0 (GPIO 36 / VP)** | ผ่านตัวแบ่งแรงดัน 10k/15k (5V ➔ ≤3.18V) |
| **MQ-8** | MOS Semiconductor | ก๊าซไฮโดรเจน (H₂) | **ADC1 CH6 (GPIO 34)** | ผ่านตัวแบ่งแรงดัน 10k/15k (5V ➔ ≤3.18V) |
| **MQ-135** | MOS Semiconductor | เบนซีน, ควัน, แอมโมเนีย, คุณภาพอากาศ | **ADC1 CH3 (GPIO 39 / VN)** | ผ่านตัวแบ่งแรงดัน 10k/15k (5V ➔ ≤3.18V) |
| **MiCS-6814** | Triple MEMS | CO, NO₂, NH₃ | **ADS1115 (I2C Bus #2 `TwoWire(1)`: SDA 32 / SCL 13, Addr `0x48`)**<br>• Ch 0: CO<br>• Ch 1: NO₂<br>• Ch 2: NH₃ | ใช้ Hardware I2C Controller ตัวที่ 2 แยกบัส (เฟิร์มแวร์มี fallback บน Bus #1 GPIO 21/22); สัญญาณเข้าผ่านตัวแบ่งแรงดัน 10k/15k |
| **CCS811** | MOX MEMS + MCU | TVOC, eCO₂ | **I2C Bus #1 (`Wire`: SDA 21 / SCL 22)**<br>Addr `0x5B` (probed first) / `0x5A` (fallback) | WAKE ต่อลง GND, pull-up 4.7 kΩ ที่ 3.3V |
| **PMS5003** | Laser Scattering | ฝุ่นละเอียด PM1.0, PM2.5, PM10 | **UART2** (RX 16 / TX 17 / SET 23) | สื่อสาร Serial 9600 bps (3.3V TTL) |
| **DHT22** | Capacitive / RTD | อุณหภูมิ และความชื้นสัมพัทธ์ | **Digital GPIO 27** | สื่อสารแบบ 1-Wire ดิจิทัล + pull-up 4.7 kΩ |
| **พัดลมดูด/เป่า (3 ตัว)** | 5V DC Fan + Opto Relay | ระบายอากาศ, ฟลัชสารเคมี และดูดสารจากกล่องใส่สารเข้าท่อ Intake | **GPIO 25 (`FAN_INTAKE`) / GPIO 26 (`FAN_EXHAUST`) / GPIO 4 (`FAN_AUX`)** | ควบคุมแบบ **Active-LOW + High-Z OFF** (`OUTPUT LOW`=ON, `INPUT`=OFF) วัดแรงดันขา IN ลอยให้ ≤3.6V หรือจ่าย opto VCC จาก 3.3V (JD-VCC) |

> ⚠️ **กฎสำคัญ:** ใช้เฉพาะขาของ **ADC1** เท่านั้นสำหรับ Analog Read (ห้ามใช้ ADC2 เนื่องจากพินจะชนกับโมดูล Wi-Fi ของ ESP32 ขณะทำงาน)

---

## 🚀 ขั้นตอนการแฟลชเฟิร์มแวร์ (Flashing Firmware)

1. เปิดโปรแกรม **Arduino IDE** หรือใช้ `arduino-cli`
2. เปิดไฟล์: `hardware/firmware/voc_esp32/voc_esp32.ino`
3. คัดลอก `secrets.example.h` เป็น `secrets.h` แล้วกรอกค่าจริง (อย่าประกาศ `#define API_SERVER` หรือ `#define BOX_ID` เพราะจะชนกับตัวแปรในเฟิร์มแวร์ — ใช้ `DEVICE_BOX_ID` แทน):
   ```c
   #define WIFI_SSID_1 "YOUR_FACTORY_WIFI"
   #define WIFI_PASS_1 "CHANGE_ME"
   #define WIFI_SSID_2 "OPTIONAL_BACKUP_WIFI"
   #define WIFI_PASS_2 "CHANGE_ME"

   #define DEVICE_TOKEN "CHANGE_TO_UNIQUE_DEVICE_TOKEN"

   #define OTA_USERNAME "admin"
   #define OTA_PASSWORD "CHANGE_TO_STRONG_PASSWORD"

   // Optional: override per-unit box ID (defaults to "BOX-001")
   // #define DEVICE_BOX_ID "BOX-001"
   ```
   > 🔒 **ความปลอดภัย OTA:** หากไม่ได้เปลี่ยน `OTA_PASSWORD` จากค่าตัวอย่าง `"CHANGE_TO_STRONG_PASSWORD"` เฟิร์มแวร์จะปฏิเสธการเปิด Web OTA และ ArduinoOTA โดยอัตโนมัติ
4. เลือกบอร์ด: **ESP32 Dev Module**
   - Flash Size: `4MB`
   - Partition Scheme: **`Minimal SPIFFS (1.9MB APP with OTA/190KB SPIFFS)`** (`PartitionScheme=min_spiffs`)
   - Flash Mode: `DIO`, Flash Frequency: `80MHz`
   - Upload Speed: `921600`
   > ⚠️ **ข้อควรรู้เรื่องขนาดพาร์ติชัน OTA (สำคัญมาก):** เฟิร์มแวร์รุ่น `v1.2.1` มีขนาด ~1.23–1.26 MB (~94–96% ของพาร์ติชัน `Default 4MB with spiffs` ขนาด 1,310,720 ไบต์) ทำให้พื้นที่สำรองเหลือน้อยมาก การอัปเดตผ่าน OTA **ไม่สามารถเปลี่ยน Partition Table ได้** ดังนั้นอุปกรณ์ที่เคยแฟลชด้วย Default Partition ควร **แฟลชผ่านสาย USB หนึ่งครั้ง** ด้วย `Minimal SPIFFS (1.9MB APP with OTA)` เพื่อขยายช่อง App เป็น 1,966,080 ไบต์ (~62% utilization)
5. เสียบสาย USB และกดปุ่ม **Upload**
