# 2026-12-01 — ปรับ Serial Monitor Log ของ ESP32 ให้แสดงเฉพาะเหตุการณ์สำคัญ/ปัญหา และลดกระแสกระชาก Wi-Fi ป้องกัน Brownout

## สรุป
ปรับปรุง [`hardware/firmware/voc_esp32/voc_esp32.ino`](file:///Users/urworld/paper_sensor_VOC/hardware/firmware/voc_esp32/voc_esp32.ino) ให้ข้อความบน Serial Monitor สะอาดและอ่านง่าย โดยพิมพ์สรุปเฉพาะตอนเริ่มต้น, เมื่อมีปัญหา (`[ERR]`), หรือเมื่อมีเหตุการณ์ใหม่ (เช่น สั่งพัดลมใหม่, AI เปลี่ยนคำทำนาย, มี OTA, กู้คืนจาก Error) พร้อมตั้งค่า `WiFi.setTxPower(WIFI_POWER_11dBm)` และตัดขั้นตอน `WiFi.scanNetworks()` ที่กินกระแสกระชากสูงตอนบูตออก เพื่อลดโอกาสเกิด `Brownout detector was triggered`

## สิ่งที่เปลี่ยน
- **[`hardware/firmware/voc_esp32/voc_esp32.ino`](file:///Users/urworld/paper_sensor_VOC/hardware/firmware/voc_esp32/voc_esp32.ino)**:
  - ซ่อน log ย่อยตอนวนสแกนคู่ขา I2C ให้แสดงเฉพาะผลสรุป 2 บรรทัด (`[OK] ADS1115` / `[OK] CCS811` หรือ `[ERR]`)
  - ลบการสแกน `WiFi.scanNetworks()` ตอนบูตและลดกำลังส่งเป็น `WIFI_POWER_11dBm` เพื่อลดกระแสกระชากตอนเปิด Wi-Fi และต่อตรงไปยัง `WIFI_SSID_1` ทันที (พร้อม Fallback `wifiMulti.run()`)
  - ใน `sendData()`: พิมพ์ `[ONLINE] Streaming OK` เฉพาะครั้งแรกที่เชื่อมต่อได้หรือเมื่อเพิ่งกู้คืนจาก Error และพิมพ์ `[AI] Status changed` เฉพาะเมื่อผลทำนายเปลี่ยนไปจากเดิม (ไม่พิมพ์สแปมทุก 3 วินาที)

## เหตุผลและผลกระทบ
- **เหตุผล:** ผู้ใช้ต้องการให้ Serial Monitor สะอาด แสดงเฉพาะสิ่งที่มีปัญหาหรือการกระทำใหม่ และลดกระแสกระชากช่วงเปิด Wi-Fi ที่ทำให้เกิด `E BOD: Brownout detector was triggered`
- **ผลกระทบ:** อ่านสถานะและปัญหาบน Serial Monitor ได้ชัดเจนในหน้าจอเดียว และช่วยให้การเปิด Wi-Fi ใช้กระแสน้อยลงลดอาการรีบูตวน

---

## อัปเดตเวลา 19:42 ICT — ตัดการสแกน I2C ทุกคู่ขาออก ใช้ Direct Pin Init + Auto-Retry ทุก 15 วินาที
- **สิ่งที่เปลี่ยนใน [`hardware/firmware/voc_esp32/voc_esp32.ino`](file:///Users/urworld/paper_sensor_VOC/hardware/firmware/voc_esp32/voc_esp32.ino):**
  - ลบลูปสแกน I2C หลายคู่ขาออกทั้งหมด เปลี่ยนเป็นการเปิดใช้งานตรงขาจริงทันที (`CCS811` ที่ `SDA=21, SCL=22`, `ADS1115` ที่ `SDA=32, SCL=13`, `PMS5003` ที่ `RX=16, TX=17`)
  - หากเซนเซอร์ตัวใดยังไม่พร้อมตอนเปิดเครื่อง บอร์ดจะข้ามไปอ่านและส่งค่าตัวที่พร้อมก่อนทันที ไม่ค้างรอ
  - เพิ่มฟังก์ชัน `retryOfflineSensors()` ใน `loop()` คอยลองเชื่อมต่อเซนเซอร์ที่ยังไม่พร้อมให้อัตโนมัติทุก 15 วินาที และพิมพ์ `[OK] ... กลับมาทำงานแล้ว` เมื่อกู้คืนสำเร็จ
  - ให้ `initAds1115Direct()` ตรวจสอบ `I2C2 (SDA=32, SCL=13)` เป็นลำดับแรก และ fallback ไปยัง `Wire (SDA=21, SCL=22)` หากต่อร่วมบัสเดียวกัน


