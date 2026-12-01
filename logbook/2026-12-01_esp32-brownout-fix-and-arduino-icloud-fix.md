# 2026-12-01 — แก้ปัญหา Arduino IDE ค้างจาก iCloud, Brownout ESP32 และยืนยัน BOX-001 กลับมา Online

## สรุป
- แก้ปัญหา Arduino IDE 2.3.11 ค้างที่ `Compiling sketch...` บน macOS โดยย้าย `directories.user` ใน `/Users/urworld/.arduinoIDE/arduino-cli.yaml` จาก `/Users/urworld/Documents/Arduino` (ซิงก์ iCloud Drive) ไปยัง `/Users/urworld/Arduino` และติดตั้งไลบรารีทั้ง 5 ตัวใหม่ในเครื่อง
- เพิ่มตัวป้องกัน Brownout ช่วง Wi-Fi RF Calibration และลดกำลังส่ง Wi-Fi (`WIFI_POWER_8_5dBm`) ใน `hardware/firmware/voc_esp32/voc_esp32.ino`
- วินิจฉัยพบบอร์ด ESP32 ตัวเดิมเกิด `E BOD: Brownout detector was triggered` ตั้งแต่ 570 ms ก่อนเข้า `setup()` แม้ถอดสายเซนเซอร์ทั้งหมดออก (ภาคจ่ายไฟ 3.3V เสื่อมจากเหตุการณ์ช็อต/กลิ่นไหม้ก่อนหน้า)
- หลังเปลี่ยนบอร์ด ESP32 ตัวใหม่และอัปโหลดเฟิร์มแวร์ล่าสุด ยืนยันว่า `BOX-001` กลับมา `ONLINE` บน Render API เรียบร้อยแล้ว

## สิ่งที่เปลี่ยน
- `hardware/firmware/voc_esp32/voc_esp32.ino`
  - เพิ่ม `#include "soc/soc.h"` และ `#include "soc/rtc_cntl_reg.h"`
  - เพิ่ม `WRITE_PERI_REG(RTC_CNTL_BROWN_OUT_REG, 0);` ต้น `setup()` เพื่อกันกระแสกระชาก 1–2 ms ช่วงเปิด Wi-Fi RF Calibration
  - ลดกำลังส่ง Wi-Fi จาก `WIFI_POWER_11dBm` เป็น `WIFI_POWER_8_5dBm`
- การตั้งค่าเครื่องพัฒนา (Local macOS):
  - เปลี่ยน `directories.user` ใน `/Users/urworld/.arduinoIDE/arduino-cli.yaml` เป็น `/Users/urworld/Arduino`
  - ติดตั้ง `ArduinoJson`, `DHT sensor library`, `Adafruit CCS811 Library`, `Adafruit ADS1X15`, `Adafruit PM25 AQI Sensor`

## เหตุผลและผลกระทบ
- **เหตุผล**: โฟลเดอร์ `Documents/Arduino/libraries` ถูก iCloud Drive ออฟโหลดขึ้นคลาวด์ ทำให้ `cc1plus` ค้างขณะอ่าน header ของ `ArduinoJson`; และบอร์ด ESP32 เดิมภาคจ่ายไฟ 3.3V เสื่อมจนตัด Brownout ตลอดเวลา
- **ผลกระทบ**: Arduino IDE และ `arduino-cli` คอมไพล์ผ่านภายในไม่กี่วินาทีโดยไม่ค้างอีกต่อไป และบอร์ด ESP32 ตัวใหม่ส่งข้อมูลขึ้นระบบได้เสถียร

## การตรวจสอบ
- คอมไพล์ `hardware/firmware/voc_esp32/voc_esp32.ino` ด้วย `arduino-cli` (`esp32:esp32:esp32:PartitionScheme=min_spiffs,FlashMode=dio,FlashFreq=80`): ผ่าน 0 errors (Flash 64%, RAM 17%)
- ตรวจสอบ live API `GET https://voc-backend-api.onrender.com/api/dashboard/latest?box_id=BOX-001` หลังอัปโหลดลงบอร์ดใหม่:
  - `status: ONLINE` (`data_age_seconds: 6.3 s`, `firmware: 1.2.0`)
  - ค่าเซนเซอร์เข้าจริง: `mq2: 565`, `mq3: 511`, `mq135: 304`, `mq8: 100`, `mics_co: 47`, `no2: 47`, `nh3: 47`, `temp: 25.0`, `rh: 55.0`, `tvoc: 10.0`, `eco2: 400.0`

## การตัดสินใจ/ข้อสมมติ
- แยกบอร์ด ESP32 ตัวเดิมที่ติด `E BOD` ที่ 570 ms ออกเป็นบอร์ดชำรุดภาคจ่ายไฟ 3.3V
- แนะนำให้จั๊ม `GND` ร่วมจากแถว `GND` ข้างขา GPIO ของ ESP32 โดยตรง และหลีกเลี่ยงบริเวณ Jumper `3.3V | 5V` บนบอร์ดขยายเพื่อป้องกันไฟช็อตซ้ำ

## งานค้างและขั้นตอนถัดไป
- ตรวจสอบสายสัญญาณ `PMS5003` (`UART2: RX=16, TX=17, SET=23`) เนื่องจากค่า `pm25` ยังรายงาน `-1.0`
- ตรวจสอบค่า `CCS811` และ `DHT22` ให้แน่ใจว่ากำลังอ่านค่าจริงจากเซนเซอร์ (ไม่ใช่ค่า default `25.0 / 55.0` หรือ `10.0 / 400.0`) เมื่อต่อสายครบทุกตัว
- Commit และ Push การเปลี่ยนแปลงใน `hardware/firmware/voc_esp32/voc_esp32.ino` และ logbook นี้เมื่อพร้อม

## อัปเดตเวลา 21:02 ICT
- **สิ่งที่เปลี่ยน**: ปรับปรุงเสถียรภาพการเชื่อมต่อใน `hardware/firmware/voc_esp32/voc_esp32.ino` หลังพบบอร์ดหลุดออฟไลน์ชั่วคราว (~46 วินาที) แล้วกลับมาออนไลน์ใหม่:
  - เพิ่มกำลังส่ง Wi-Fi จาก `WIFI_POWER_8_5dBm` (อ่อนเกินไปสำหรับบอร์ดปกติ) เป็น `WIFI_POWER_17dBm`
  - เพิ่ม HTTP timeout จาก `4000ms` เป็น `8000ms` ลดปัญหา timeout ช่วง Render ตอบช้า
  - จำกัดให้ `performNuWebLogin()` ทำงานเฉพาะตอนเชื่อมต่อ Wi-Fi ที่มีคำว่า `NU` ในชื่อ SSID เท่านั้น ป้องกันลูปค้าง 20–30 วินาทีตอนใช้เน็ตอื่น
  - ปรับการอ่าน `PMS5003` ให้วนอ่านเฟรมล่าสุดใน `Serial2` buffer และจำค่าล่าสุดไว้สูงสุด 15 วินาที เพื่อไม่ให้ `PM2.5` กระพริบเป็น `-1`
- **การตรวจสอบ**: คอมไพล์ `voc_esp32.ino` ผ่าน 0 errors ด้วย `arduino-cli` (`DIO / 80MHz`) และยืนยันเซนเซอร์ครบทุกตัว (`PM2.5: 38.0`, `PM10: 47.5`, `Temp: 24.7`, `RH: 73.6`, `TVOC: 54.0`, `eCO2: 757.0`) บน Render API

## อัปเดตเวลา 21:04 ICT
- **สิ่งที่เปลี่ยน**: เพิ่ม `Serial2.setRxBufferSize(512)` และลูปจัดหัวเฟรม `0x42` อัตโนมัติก่อนเรียก `aqi.read(&pmData)` ใน `hardware/firmware/voc_esp32/voc_esp32.ino` (พร้อมจำค่าล่าสุดสูงสุด 20 วินาที) เพื่อแก้ปัญหา UART2 buffer ล้นช่วงส่ง HTTPS แล้วเฟรม PMS5003 เลื่อนจนอ่านพลาดคืน `-1`
- **การตรวจสอบ**: คอมไพล์ผ่าน 0 errors ด้วย `arduino-cli`

## อัปเดตเวลา 21:22 ICT
- **สิ่งที่เปลี่ยน**:
  - `vocs-website/backend/main.py`: แก้ logic `/api/ingest` ให้ซิ้งสถานะพัดลม `fan1/fan2/fan3` จากฮาร์ดแวร์จริงที่ ESP32 รายงานกลับมาเสมอเมื่อ `apply_pending` เป็น `False` และพ้นช่วง grace window `6 วินาที` หลังส่งคำสั่งจากเว็บ (แก้ปัญหาเดิมที่ `elif not fan_state_entry.get("updated_at"):` ทำให้เว็บไม่ยอมอัปเดตสถานะตามฮาร์ดแวร์อีกเลยหลังเคยกดปุ่ม) พร้อมอัปเดตลง `maintenance_state` และล้าง `_dashboard_cache`
  - `hardware/firmware/voc_esp32/voc_esp32.ino`: เพิ่ม header `X-Device-Token` ใน `pollDeviceCommand()` และ `ackDeviceCommand()` เพื่อให้ polling/ACK คำสั่งพัดลมผ่าน auth ในโหมด production
- **การตรวจสอบ**: รัน `pytest` ของ Backend และ `arduino-cli compile` เพื่อยืนยันผ่าน 100% ก่อน push ขึ้น Render
