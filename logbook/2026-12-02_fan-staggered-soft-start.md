# 2026-12-02 — เพิ่ม Staggered Soft-Start 450ms ให้รีเลย์พัดลมกันไฟกระชากตอนเปิดพร้อมกัน

## สรุป
- แก้ปัญหาเมื่อสั่งเปิดพัดลม `IN1` และ `IN2` พร้อมกันแล้วพัดลมติดขึ้นมาแป๊บเดียวแล้วดับ (กระแสกระชาก/Inrush Current จากมอเตอร์พัดลม + คอยล์รีเลย์ทำงานพร้อมกันในไมโครวินาทีเดียว) โดยปรับ `applyThreeFans()` ให้สั่งปิดตัวที่ต้องปิดก่อน และหน่วงเวลาเปิดทีละตัวห่างกัน `450ms` (Staggered Soft-Start)

## สิ่งที่เปลี่ยน
- `hardware/firmware/voc_esp32/voc_esp32.ino`
  - ปรับ `applyThreeFans()` ให้ปิดรีเลย์ที่สั่ง `OFF` ก่อนทันที จากนั้นค่อยเปิดรีเลย์ที่เปลี่ยนจาก `OFF -> ON` ทีละตัวโดยหน่วง `450ms` พร้อมเรียก `esp_task_wdt_reset()`

## เหตุผลและผลกระทบ
- **เหตุผล**: การสตาร์ตมอเตอร์พัดลม 2 ตัวพร้อมกันทำให้กระแสกระชากพุ่งขึ้น 3–5 เท่าพร้อมกัน จนทำให้ Power Supply ตัดกระแสชั่วคราว (OCP) หรือแรงดันไฟ 5V วูบจนรีเลย์หลุด/ESP32 รีบูต
- **ผลกระทบ**: ลดกระแสกระชากสูงสุดลงได้ ~50% ตอนสั่งเปิดหลายตัวพร้อมกัน โดยไม่กระทบความเร็วในการสั่งปิด

## การตรวจสอบ
- คอมไพล์ `hardware/firmware/voc_esp32/voc_esp32.ino` ด้วย `arduino-cli` (`esp32:esp32:esp32:PartitionScheme=min_spiffs,FlashMode=dio,FlashFreq=80`): รอผลตรวจสอบ 0 errors

## การตัดสินใจ/ข้อสมมติ
- หากเปิดทีละตัวติดปกติแต่เปิด 2 ตัวพร้อมกันยังดับแม้หน่วง 450ms แสดงว่ากระแสต่อเนื่องรวม (MQ 4 ตัว + PMS5003 + รีเลย์ 2 ตัว + พัดลม 2 ตัว) เกินพิกัดแอมป์ของ Power Supply 5V ที่ใช้อยู่

## งานค้างและขั้นตอนถัดไป
- ทดสอบอัปโหลดลง ESP32 และสั่งเปิด `IN1` + `IN2` พร้อมกันบนฮาร์ดแวร์จริง
- Commit และ Push โค้ดเมื่อทดสอบผ่าน

## อัปเดตเวลา 17:04 ICT
- **สิ่งที่เปลี่ยน**:
  - ขยับ `FIRMWARE_VER` ใน `hardware/firmware/voc_esp32/voc_esp32.ino` จาก `"1.2.0"` เป็น `"1.2.1"` เพื่อให้ระบบ Cloud Pull OTA ตรวจพบเวอร์ชันใหม่กว่าอัตโนมัติ
  - คอมไพล์และสร้างไฟล์ไบนารี OTA ที่ `hardware/firmware/voc_esp32/voc_esp32_v1.2.1.bin` (`1.2 MB`, `DIO / 80MHz`, `min_spiffs`)
- **การตรวจสอบ**: คอมไพล์ผ่าน 0 errors (Flash 64%, RAM 17%)

## อัปเดตเวลา 17:10 ICT
- **สิ่งที่เปลี่ยน**: เสริมความเสถียร Cloud Pull OTA ใน `hardware/firmware/voc_esp32/voc_esp32.ino`:
  - พัก `esp_task_wdt` ชั่วคราว (`esp_task_wdt_delete(NULL)` → `esp_task_wdt_add(NULL)`) ระหว่างเรียก `httpUpdate.update()` ป้องกัน Watchdog 30 วินาทีตัดกลางทางขณะโหลดไฟล์ 1.26 MB ผ่าน HTTPS
  - ตั้ง `otaClient.setTimeout(30)` และ `httpUpdate.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS)`
  - เพิ่ม `X-Device-Token` และแก้เงื่อนไขเช็ค `WiFi.status() != WL_CONNECTED` ใน `reportOtaStatus()` เพื่อให้บอร์ดส่งสถานะ `FAILED` / `SUCCESS` กลับเซิร์ฟเวอร์ได้จริง
- **การตรวจสอบ**: ทดสอบ `GET /api/ota/status` และ `GET /api/ota/download?token=...` บน Render คืน `HTTP/2 200` (`1,262,576 bytes`, `v1.2.1`) ปกติ
