# 2026-12-10 — Isolated Sensor Diagnostic Sketch (`sensor_diag.ino`)

## สรุป
สร้างสเกตช์ `sensor_diag.ino` และคู่มือ `README.md` แยกสำหรับไล่เทสเซนเซอร์และรีเลย์บน ESP32 แบบแยกชิ้นทีละตัว (Isolated) แล้วค่อยๆ ต่อกลับมารวมกัน เพื่อตรวจหาสาเหตุของเซนเซอร์ที่ไม่ออกค่า เป็น `0` หรือ `NaN` โดยไม่มีระบบจำค่าเก่า (fallback cache) หรือ Wi-Fi/OTA มารบกวน

## สิ่งที่เปลี่ยน
- เพิ่ม `hardware/firmware/sensor_diag/sensor_diag.ino`:
  - เมนู Serial Interactive (Baud `115200`):
    - `0`: สแกน I2C ทั้ง Bus #1 (`Wire`: SDA=21, SCL=22) และ Bus #2 (`Wire1`: SDA=32, SCL=13)
    - `1`: เทส DHT22 (`GPIO 27`) แบบอ่านค่าดิบจริง (เช็กขาค้าง LOW และ `NaN`)
    - `2`: เทส MQ-2 (`33`), MQ-3 (`36`), MQ-8 (`34`), MQ-135 (`39`) แสดงค่า median ADC (0–4095), แรงดัน (mV), spread และสถานะเตือนช็อต/ขาลอย
    - `3`: เทส CCS811 (`0x5A` / `0x5B` บน Bus #1) แสดง TVOC / eCO2 ดิบ
    - `4`: เทส ADS1115 + MiCS-6814 (`0x48` บน Bus #2 หรือ Bus #1 fallback) แสดง A0 (CO), A1 (NO2), A2 (NH3), A3 ในหน่วย raw และ mV
    - `5`: เทส PMS5003 (`UART2`: RX=16, TX=17, SET=23) ซิงก์เฟรม `0x42` แสดง PM1.0 / PM2.5 / PM10
    - `6`: เทสรีเลย์พัดลม 3 ตัว (`GPIO 25, 26, 4`, Active-LOW + High-Z OFF) ทีละตัว
    - `a`: โหมด Auto-Monitor รวมทุกตัวที่ต่ออยู่ทุก 2 วินาที (กดคีย์ใดๆ เพื่อหยุด)
    - `r`: Re-init I2C sensors
- เพิ่ม `hardware/firmware/sensor_diag/README.md` อธิบายลำดับการถอด-เสียบเทสทีละตัวและการต่อกลับมารวมกัน

## เหตุผลและผลกระทบ
- ใน `voc_esp32.ino` มี fallback cache สำหรับ DHT22 (`25.0C / 55.0%`), CCS811 (`10 ppb / 400 ppm`) และ PMS5003 (จำค่า 20 วินาที) ทำให้เวลาฮาร์ดแวร์หลุดหรืออ่านไม่ได้อาจสังเกตยาก
- การแยกสเกตช์ `sensor_diag.ino` ช่วยให้ `voc_esp32.ino` ไม่ถูกแก้ไขหรือเสี่ยงพัง และใช้ไลบรารี/ขา Pinout เดียวกัน 100%

## การตรวจสอบ
- ตรวจสอบ Pinout, I2C buses (`Wire` / `Wire1`), UART2, และ Relay High-Z logic ให้ตรงกับ `hardware/firmware/voc_esp32/voc_esp32.ino`
- ยังไม่ได้คอมไพล์ในเครื่องนี้เนื่องจากไม่มี `arduino-cli` ติดตั้งอยู่ (ต้อง Upload และทดสอบบนบอร์ดจริงผ่าน Arduino IDE)

## การตัดสินใจ/ข้อสมมติ
- ใช้ Interactive Serial Menu แทน `#define` เพื่อไม่ต้องแก้โค้ดและ Upload ใหม่ทุกครั้งที่เสียบเซนเซอร์เพิ่มทีละตัว

## งานค้างและขั้นตอนถัดไป
- แฟลช `hardware/firmware/sensor_diag/sensor_diag.ino` ลง ESP32 แล้วไล่เทสตามลำดับ `0`–`6` และ `a` ใน `hardware/firmware/sensor_diag/README.md`
- เมื่อฮาร์ดแวร์ผ่านครบทุกตัวแล้ว จึงแฟลช `hardware/firmware/voc_esp32/voc_esp32.ino` กลับเพื่อทดสอบการส่งค่าขึ้นเว็บ

## อัปเดตเวลา 21:37 ICT
- ปรับ `hardware/firmware/sensor_diag/sensor_diag.ino` และ `hardware/firmware/sensor_diag/README.md` ให้ต่อ **MiCS-6814 ตรงเข้า ESP32 ADC** โดยไม่ผ่าน ADS1115 (ตัด `Adafruit_ADS1X15` และ `Wire1` ออกจาก `sensor_diag.ino`)
- กำหนดขาสำหรับ `sensor_diag.ino`: `CO = GPIO 32` (ADC1), `NO2 = GPIO 35` (ADC1), `NH3 = GPIO 13` (ADC2 — ใช้งานได้ใน `sensor_diag.ino` ที่ปิด Wi-Fi แต่หากนำไปใช้กับ `voc_esp32.ino` ที่มี Wi-Fi จะต้องจัดสรรขา ADC1 แทน)
- เมนู `4` และโหมด `a` (Auto-Monitor) อ่านค่า median ADC และแปลงเป็น mV โดยตรงพร้อมแจ้งเตือนหากค่าชิด `0V` หรือ `3.3V`
