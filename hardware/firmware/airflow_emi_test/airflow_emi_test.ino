/**
 * VOC / E-Nose — Dedicated Airflow vs. Motor EMI Diagnostic Sketch (4 Hz CSV)
 * ============================================================================
 * สร้างเฉพาะกิจสำหรับการทดลองพิสูจน์ผลของแรงลม (ไดร์เป่าผมลมเย็น) vs สนามแม่เหล็ก
 * ต่อค่าเซนเซอร์ MQ-2, MQ-3, MQ-8, MQ-135, MiCS-6814 (ADS1115), DHT22, CCS811, PMS5003
 * - ตัด Wi-Fi / OTA / Relay / Fallback Cache ออก 100%
 * - ส่งข้อมูล CSV ความถี่ 4 Hz (ทุก 250 ms) เพื่อจับอาการค่าสวิง (spread) หรือตกเป็น 0 ทันที
 */

#include <Wire.h>
#include <DHT.h>
#include <Adafruit_CCS811.h>
#include <Adafruit_ADS1X15.h>
#include <Adafruit_PM25AQI.h>
#include "../voc_esp32/voc_logic.h"

#define CCS_SDA_PIN   21
#define CCS_SCL_PIN   22
#define ADS_SDA_PIN   32
#define ADS_SCL_PIN   13

#define DHT_PIN       27
#define DHT_TYPE      DHT22

#define PMS_RX        16
#define PMS_TX        17
#define PMS_SET_PIN   23

#define MQ2_PIN       33
#define MQ3_PIN       36
#define MQ8_PIN       34
#define MQ135_PIN     39

DHT dht(DHT_PIN, DHT_TYPE);
Adafruit_CCS811 ccs;
Adafruit_ADS1115 ads;
Adafruit_PM25AQI aqi = Adafruit_PM25AQI();

bool isCcsReady = false;
bool isAdsReady = false;
TwoWire* adsBus = nullptr;

float lastTemp = NAN;
float lastRh   = NAN;
unsigned long lastDhtMs = 0;

int lastTvoc = -1;
int lastEco2 = -1;
int lastPm25 = -1;

bool i2cProbe(TwoWire& bus, uint8_t addr) {
  bus.beginTransmission(addr);
  if (bus.endTransmission() != 0) return false;
  delay(2);
  bus.beginTransmission(addr);
  return (bus.endTransmission() == 0);
}

int readFastMedianAdc(uint8_t pin, int* spreadOut) {
  const uint8_t N = 5;
  int v[N];
  for (uint8_t i = 0; i < N; ++i) {
    v[i] = voc_logic::milliVoltsToAdc12Bit(analogReadMilliVolts(pin));
    delayMicroseconds(400);
  }
  for (uint8_t i = 0; i < N - 1; ++i) {
    for (uint8_t j = i + 1; j < N; ++j) {
      if (v[j] < v[i]) { int t = v[i]; v[i] = v[j]; v[j] = t; }
    }
  }
  if (spreadOut) *spreadOut = v[N - 1] - v[0];
  return v[N / 2];
}

void scanI2cBusLine(TwoWire& bus, const char* label) {
  Serial.printf("# SCAN_%s:", label);
  int cnt = 0;
  for (uint8_t a = 1; a < 127; ++a) {
    bus.beginTransmission(a);
    if (bus.endTransmission() == 0) {
      Serial.printf(" 0x%02X", a);
      cnt++;
    }
  }
  if (cnt == 0) Serial.print(" NONE");
  Serial.println();
}

void tryInitI2cDevices() {
  if (!isAdsReady) {
    if (i2cProbe(Wire1, 0x48) && ads.begin(0x48, &Wire1)) {
      ads.setGain(GAIN_ONE);
      isAdsReady = true;
      adsBus = &Wire1;
      Serial.println("# INIT_OK ADS1115 on Wire1 (32/13) 0x48");
    } else if (i2cProbe(Wire, 0x48) && ads.begin(0x48, &Wire)) {
      ads.setGain(GAIN_ONE);
      isAdsReady = true;
      adsBus = &Wire;
      Serial.println("# INIT_OK ADS1115 on Wire (21/22) 0x48");
    }
  }
  if (!isCcsReady) {
    if (i2cProbe(Wire, 0x5B) && ccs.begin(0x5B, &Wire)) {
      isCcsReady = true;
      Serial.println("# INIT_OK CCS811 on Wire (21/22) 0x5B");
    } else if (i2cProbe(Wire, 0x5A) && ccs.begin(0x5A, &Wire)) {
      isCcsReady = true;
      Serial.println("# INIT_OK CCS811 on Wire (21/22) 0x5A");
    }
  }
}

void setup() {
  Serial.begin(115200);
  delay(500);

  // Init Bus #2 (ADS1115: 32/13) FIRST, then Bus #1 (CCS811: 21/22) per wiring_design.md
  Wire1.begin(ADS_SDA_PIN, ADS_SCL_PIN, 100000);
  Wire1.setTimeOut(50);
  delay(100);

  Wire.begin(CCS_SDA_PIN, CCS_SCL_PIN, 100000);
  Wire.setTimeOut(50);
  delay(200);

  Serial2.setRxBufferSize(512);
  Serial2.begin(9600, SERIAL_8N1, PMS_RX, PMS_TX);
  pinMode(PMS_SET_PIN, OUTPUT);
  digitalWrite(PMS_SET_PIN, HIGH);
  aqi.begin_UART(&Serial2);

  analogReadResolution(12);
  analogSetAttenuation(ADC_11db);

  dht.begin();

  scanI2cBusLine(Wire1, "BUS2_32_13");
  scanI2cBusLine(Wire,  "BUS1_21_22");
  tryInitI2cDevices();

  Serial.printf("# BOOT_OK CCS=%d ADS=%d\n", isCcsReady ? 1 : 0, isAdsReady ? 1 : 0);
  Serial.println("CSV_HEADER:ms,mq2,mq2_sp,mq3,mq3_sp,mq8,mq8_sp,mq135,mq135_sp,mics_co,mics_no2,mics_nh3,mics_vdd,temp,rh,tvoc,eco2,pm25");
}

void loop() {
  static unsigned long lastTickMs = 0;
  static unsigned long lastRetryMs = 0;
  unsigned long now = millis();
  if ((!isAdsReady || !isCcsReady) && (now - lastRetryMs >= 5000)) {
    lastRetryMs = now;
    tryInitI2cDevices();
  }
  if (now - lastTickMs < 250) return;
  lastTickMs = now;

  // 1. MQ x4 (fast median + spread)
  int sp2 = 0, sp3 = 0, sp8 = 0, sp135 = 0;
  int mq2   = readFastMedianAdc(MQ2_PIN, &sp2);
  int mq3   = readFastMedianAdc(MQ3_PIN, &sp3);
  int mq8   = readFastMedianAdc(MQ8_PIN, &sp8);
  int mq135 = readFastMedianAdc(MQ135_PIN, &sp135);

  // 2. MiCS-6814 via ADS1115 (mV)
  int co = -1, no2 = -1, nh3 = -1, vdd = -1;
  if (isAdsReady && adsBus != nullptr && i2cProbe(*adsBus, 0x48)) {
    co  = max(0, (int)(ads.computeVolts(ads.readADC_SingleEnded(0)) * 1000.0f));
    no2 = max(0, (int)(ads.computeVolts(ads.readADC_SingleEnded(1)) * 1000.0f));
    nh3 = max(0, (int)(ads.computeVolts(ads.readADC_SingleEnded(2)) * 1000.0f));
    vdd = max(0, (int)(ads.computeVolts(ads.readADC_SingleEnded(3)) * 1000.0f));
  }

  // 3. DHT22 (every 2.5s)
  if (now - lastDhtMs >= 2500 || lastDhtMs == 0) {
    lastDhtMs = now;
    pinMode(DHT_PIN, INPUT_PULLUP);
    delayMicroseconds(30);
    if (digitalRead(DHT_PIN) == HIGH) {
      float t = dht.readTemperature();
      float h = dht.readHumidity();
      if (!isnan(t) && !isnan(h)) { lastTemp = t; lastRh = h; }
    }
  }

  // 4. CCS811
  if (isCcsReady && ccs.available() && !ccs.checkError() && !ccs.readData()) {
    uint16_t tv = ccs.getTVOC();
    uint16_t ec = ccs.geteCO2();
    if (tv <= 2000 && ec >= 400 && ec <= 8192) {
      lastTvoc = (int)tv;
      lastEco2 = (int)ec;
    }
  }

  // 5. PMS5003 (non-blocking)
  PM25_AQI_Data pmData;
  int guard = 0;
  while (Serial2.available() >= 32 && guard++ < 6) {
    while (Serial2.available() > 0 && Serial2.peek() != 0x42) Serial2.read();
    if (Serial2.available() >= 32 && aqi.read(&pmData)) lastPm25 = (int)pmData.pm25_env;
    else if (Serial2.available() > 0) Serial2.read();
  }

  char tBuf[12], hBuf[12];
  if (isnan(lastTemp)) strcpy(tBuf, "NaN"); else snprintf(tBuf, sizeof(tBuf), "%.1f", lastTemp);
  if (isnan(lastRh))   strcpy(hBuf, "NaN"); else snprintf(hBuf, sizeof(hBuf), "%.1f", lastRh);

  Serial.printf("DATA:%lu,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%s,%s,%d,%d,%d\n",
                now, mq2, sp2, mq3, sp3, mq8, sp8, mq135, sp135,
                co, no2, nh3, vdd, tBuf, hBuf, lastTvoc, lastEco2, lastPm25);
}
