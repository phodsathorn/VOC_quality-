/**
 * VOC / E-Nose — Interactive Sensor Diagnostic Sketch (Firmware v1.3.0 Aligned)
 * ==============================================================================
 * ใช้สำหรับไล่เช็กและเทส Sensor แยกทีละตัว (Isolated) แล้วค่อยๆ ต่อกลับมารวมกัน
 * โดยตัด Wi-Fi / OTA / Watchdog / Fallback Cache ออกทั้งหมด เพื่อดูค่าดิบจริงและค่าความต้านทาน Rs (kOhm) สดจากฮาร์ดแวร์
 *
 * Pinout & Circuit ตรงกับ voc_esp32.ino (v1.3.0) และ wiring_design.md 100%:
 * - CCS811    : Bus #1 Hardware I2C (Wire)  -> SDA=21, SCL=22, Addr=0x5B หรือ 0x5A (WAKE -> GND)
 * - ADS1115   : Bus #2 Hardware I2C (Wire1) -> SDA=32, SCL=13, Addr=0x48, GAIN_ONE (±4.096V, R_in=6.0 MOhm)
 * - MiCS-6814 : ต่อเข้า ADS1115 พร้อม Pull-up ขึ้น 3.3V รายแชนแนล:
 *               A0 = CO  (Pull-up 100 kOhm), A1 = NO2 (Pull-up 10 kOhm),
 *               A2 = NH3 (Pull-up 100 kOhm), A3 = สายพ่วง 3.3V วัด VDD จริงแบบ Ratiometric
 * - PMS5003   : UART2 -> RX=16 (ต่อ PMS TX), TX=17 (ต่อ PMS RX), SET=23
 * - DHT22     : GPIO 27 (Pull-up 4.7 kOhm -> 3.3V)
 * - MQ-2/3/8/135 : ผ่าน Divider 10k/15k เข้า ADC1 (MQ2=33 [RL=0.99k], MQ3=36 [RL=8.00k], MQ8=34 [RL=0.98k], MQ135=39 [RL=0.98k])
 * - Fans x2   : Active-LOW + High-Z OFF -> IN2/Chamber 2 Exhaust=26, IN3/Chamber 2 Intake=4
 *               (IN1=25 พัดลมห้องวางสารถอดออกแล้ว: ไม่สั่งเปิด)
 */

#include <Wire.h>
#include <DHT.h>
#include <Adafruit_CCS811.h>
#include <Adafruit_ADS1X15.h>
#include <Adafruit_PM25AQI.h>
#include "../voc_esp32/voc_logic.h"

// ─── Pin Definitions ─────────────────────────────────────────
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

#define FAN_EXHAUST   26   // Chamber 2 เป่าออก
#define FAN_AUX       4    // Chamber 2 ดูดเข้า

// ─── Objects & State ─────────────────────────────────────────
DHT dht(DHT_PIN, DHT_TYPE);
Adafruit_CCS811 ccs;
Adafruit_ADS1115 ads;
Adafruit_PM25AQI aqi = Adafruit_PM25AQI();

bool isCcsReady = false;
uint8_t ccsAddr = 0;

bool isAdsReady = false;
TwoWire* adsBus = nullptr;
int adsSda = ADS_SDA_PIN;
int adsScl = ADS_SCL_PIN;

bool isPmsBound = false;
bool continuousMode = false;
unsigned long lastContinuousMs = 0;

// ─── Helpers ─────────────────────────────────────────────────
void writeRelayHiZ(uint8_t pin, bool turnOn) {
  if (turnOn) {
    pinMode(pin, OUTPUT);
    digitalWrite(pin, LOW);
  } else {
    pinMode(pin, INPUT); // High-Z OFF: ตัดกระแสรั่วจากบอร์ดรีเลย์ 5V
  }
}

void allFansOff() {
  writeRelayHiZ(FAN_EXHAUST, false);
  writeRelayHiZ(FAN_AUX, false);
}

bool i2cProbe(TwoWire& bus, uint8_t addr) {
  bus.beginTransmission(addr);
  if (bus.endTransmission() != 0) return false;
  delay(5);
  bus.beginTransmission(addr);
  return (bus.endTransmission() == 0);
}

int readMedianAdcCalibrated(uint8_t pin, int* spreadOut = nullptr, int* mvOut = nullptr) {
  const uint8_t N = 9;
  int v[N];
  int mvArr[N];
  for (uint8_t i = 0; i < N; ++i) {
    int mv = analogReadMilliVolts(pin);
    mvArr[i] = mv;
    v[i] = voc_logic::milliVoltsToAdc12Bit(mv);
    delay(2);
  }
  for (uint8_t i = 0; i < N - 1; ++i) {
    for (uint8_t j = i + 1; j < N; ++j) {
      if (v[j] < v[i]) {
        int t = v[i]; v[i] = v[j]; v[j] = t;
        int tm = mvArr[i]; mvArr[i] = mvArr[j]; mvArr[j] = tm;
      }
    }
  }
  if (spreadOut) *spreadOut = v[N - 1] - v[0];
  if (mvOut) *mvOut = mvArr[N / 2];
  return v[N / 2];
}

void initI2cSensors() {
  isCcsReady = false;
  ccsAddr = 0;
  if (i2cProbe(Wire, 0x5B) && ccs.begin(0x5B, &Wire)) {
    isCcsReady = true; ccsAddr = 0x5B;
  } else if (i2cProbe(Wire, 0x5A) && ccs.begin(0x5A, &Wire)) {
    isCcsReady = true; ccsAddr = 0x5A;
  }

  isAdsReady = false;
  adsBus = nullptr;
  if (i2cProbe(Wire1, 0x48) && ads.begin(0x48, &Wire1)) {
    ads.setGain(GAIN_ONE);
    isAdsReady = true; adsBus = &Wire1; adsSda = ADS_SDA_PIN; adsScl = ADS_SCL_PIN;
  } else if (i2cProbe(Wire, 0x48) && ads.begin(0x48, &Wire)) {
    ads.setGain(GAIN_ONE);
    isAdsReady = true; adsBus = &Wire; adsSda = CCS_SDA_PIN; adsScl = CCS_SCL_PIN;
  }
}

void printMenu() {
  Serial.println("\n============================================================");
  Serial.println("  VOC ESP32 — Sensor & Resistance Diagnostic Menu (v1.3.0)");
  Serial.println("============================================================");
  Serial.println("  [0] I2C Dual-Bus Scanner (Bus #1: 21/22, Bus #2: 32/13)");
  Serial.println("  [1] Test DHT22           (GPIO 27 -> Temp / RH)");
  Serial.println("  [2] Test MQ Sensors x4   (ADC1 + Calibrated Rs kOhm)");
  Serial.println("  [3] Test CCS811          (I2C1 21/22 -> TVOC / eCO2)");
  Serial.println("  [4] Test MiCS-6814+ADS   (I2C2 32/13 -> A0..A3 mV & Rs kOhm)");
  Serial.println("  [5] Test PMS5003         (UART2 RX=16, TX=17, SET=23)");
  Serial.println("  [6] Test Relays/Fans x2  (GPIO 26, 4 - Active LOW)");
  Serial.println("  [a] Auto-Monitor ALL connected sensors (every 2s)");
  Serial.println("  [r] Re-init I2C sensors (CCS811 & ADS1115)");
  Serial.println("  [m] Show this menu");
  Serial.println("------------------------------------------------------------");
  Serial.print("Select command > ");
}

// ─── Individual Tests ────────────────────────────────────────
void scanBus(TwoWire& bus, const char* name, int sda, int scl) {
  Serial.printf("\n[I2C Scan] %s (SDA=%d, SCL=%d):\n", name, sda, scl);
  int found = 0;
  for (uint8_t addr = 1; addr < 127; addr++) {
    bus.beginTransmission(addr);
    uint8_t err = bus.endTransmission();
    if (err == 0) {
      Serial.printf("  -> Found device at 0x%02X", addr);
      if (addr == 0x5A || addr == 0x5B) Serial.print(" (CCS811)");
      else if (addr == 0x48)            Serial.print(" (ADS1115)");
      Serial.println();
      found++;
    } else if (err == 4) {
      Serial.printf("  -> Unknown error at 0x%02X (check pull-up / wiring)\n", addr);
    }
  }
  if (found == 0) {
    Serial.println("  -> No I2C devices found on this bus.");
  }
}

void testI2cScan() {
  scanBus(Wire,  "Bus #1 (Wire - CCS811)",   CCS_SDA_PIN, CCS_SCL_PIN);
  scanBus(Wire1, "Bus #2 (Wire1 - ADS1115)", ADS_SDA_PIN, ADS_SCL_PIN);
}

void testDht22() {
  Serial.println("\n[DHT22] Testing GPIO 27 (No Cache)...");
  pinMode(DHT_PIN, INPUT_PULLUP);
  delayMicroseconds(50);
  if (digitalRead(DHT_PIN) == LOW) {
    Serial.println("  [FAIL] GPIO 27 stuck LOW! (สาย DATA ช็อตลง GND, ยังไม่ต่อ Pull-up 4.7k, หรือไม่มีไฟเลี้ยง)");
    return;
  }
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (isnan(t) || isnan(h)) {
    Serial.println("  [FAIL] Read returned NaN! (เช็กสาย VCC 3.3V, GND, DATA GPIO 27 และ R Pull-up 4.7k)");
  } else {
    Serial.printf("  [OK] Temp = %.2f C | Humidity = %.2f %%RH\n", t, h);
  }
}

void printMqLine(const char* name, uint8_t pin, double boardRlOhm) {
  int spread = 0;
  int mvAdc = 0;
  int raw = readMedianAdcCalibrated(pin, &spread, &mvAdc);
  double rlEff = voc_logic::computeMqEffectiveRl(boardRlOhm);
  double vAout = voc_logic::mqAdcToVaout(raw);
  double rsKohm = voc_logic::mqAdcToRs(raw, rlEff) / 1000.0;
  const char* status = "OK";
  if (raw <= 15)        status = "FAULT: near 0V (unpowered / shorted to GND)";
  else if (raw >= 4080) status = "FAULT: near 3.3V (saturated / divider missing!)";
  Serial.printf("  %-6s (GPIO %2d, RL=%.2fk): ADC=%4d (%4dmV -> AOUT=%.2fV) | Rs=%7.2f kOhm | spread=%3d | %s\n",
                name, pin, boardRlOhm / 1000.0, raw, mvAdc, vAout, rsKohm, spread, status);
}

void testMqSensors() {
  Serial.println("\n[MQ Sensors] Reading eFuse-calibrated ADC1 (10k/15k divider + measured RL_board)...");
  printMqLine("MQ-2",   MQ2_PIN,   voc_logic::MQ2_BOARD_RL_OHMS);
  printMqLine("MQ-3",   MQ3_PIN,   voc_logic::MQ3_BOARD_RL_OHMS);
  printMqLine("MQ-8",   MQ8_PIN,   voc_logic::MQ8_BOARD_RL_OHMS);
  printMqLine("MQ-135", MQ135_PIN, voc_logic::MQ135_BOARD_RL_OHMS);
}

void testCcs811() {
  Serial.printf("\n[CCS811] Testing Bus #1 (SDA=%d, SCL=%d, No Cache)...\n", CCS_SDA_PIN, CCS_SCL_PIN);
  if (!isCcsReady) initI2cSensors();
  if (!isCcsReady) {
    Serial.println("  [FAIL] CCS811 not detected at 0x5A or 0x5B (เช็ก VCC=3.3V, GND, SDA=21, SCL=22, และขา WAKE ต้องลง GND!)");
    return;
  }
  Serial.printf("  Detected at 0x%02X. Waiting for data ready...\n", ccsAddr);
  unsigned long start = millis();
  while (!ccs.available() && millis() - start < 1500) delay(50);
  if (!ccs.available()) {
    Serial.println("  [WARN] ccs.available() == false (เพิ่งจ่ายไฟอาจกำลังอุ่นชิป ลองกด 3 อีกครั้งใน 2-3 วิ)");
    return;
  }
  if (ccs.checkError() || ccs.readData() != 0) {
    Serial.println("  [FAIL] CCS811 readData/checkError failed");
    return;
  }
  Serial.printf("  [OK] TVOC = %u ppb | eCO2 = %u ppm\n", ccs.getTVOC(), ccs.geteCO2());
}

void printMicsAdsChannel(const char* label, int ch, int mv, int vddMv, double rpOhm) {
  double rsKohm = voc_logic::micsMvToRs(mv, rpOhm, vddMv, 6000000.0) / 1000.0;
  const char* status = "OK";
  if (mv <= 15)              status = "FAULT: ~0 mV (สายหลุด / ช็อต GND / ยังไม่ได้ต่อ R Pull-up)";
  else if (mv >= vddMv - 30) status = "WARN: ชิด VDD (Rs สูงมากหรือยังอุ่นฮีตเตอร์ 5V ไม่ร้อน)";
  Serial.printf("  A%d %-9s (Rp=%3.0fk): %4d mV (VDD=%4d mV) | Rs = %8.2f kOhm | %s\n",
                ch, label, rpOhm / 1000.0, mv, vddMv, rsKohm, status);
}

void testMicsAds1115() {
  Serial.println("\n[MiCS-6814 via ADS1115] Testing 16-bit ADC @ GAIN_ONE (+/-4.096V, R_in=6.0 MOhm)...");
  if (!isAdsReady || adsBus == nullptr || !i2cProbe(*adsBus, 0x48)) {
    initI2cSensors();
  }
  if (!isAdsReady) {
    Serial.println("  [FAIL] ADS1115 (0x48) not detected on Bus #2 (32/13) or Bus #1 (21/22)! เช็ก VDD=3.3V, GND, ADDR=GND, SDA=32, SCL=13");
    return;
  }
  Serial.printf("  ADS1115 active on SDA=%d, SCL=%d (0x48).\n", adsSda, adsScl);
  int v0 = max(0, (int)(ads.computeVolts(ads.readADC_SingleEnded(0)) * 1000.0f));
  int v1 = max(0, (int)(ads.computeVolts(ads.readADC_SingleEnded(1)) * 1000.0f));
  int v2 = max(0, (int)(ads.computeVolts(ads.readADC_SingleEnded(2)) * 1000.0f));
  int v3 = max(0, (int)(ads.computeVolts(ads.readADC_SingleEnded(3)) * 1000.0f));
  bool hasA3Ref = (v3 >= 2500 && v3 <= 3600);
  int effVdd = hasA3Ref ? v3 : 3300;
  Serial.printf("  A3 VDD_REF          : %4d mV (%s)\n",
                v3, hasA3Ref ? "OK - Ratiometric 3.3V active" : "A3 not wired to 3.3V; assuming 3300 mV");
  printMicsAdsChannel("CO  (RED)", 0, v0, effVdd, 100000.0);
  printMicsAdsChannel("NO2 (OX )", 1, v1, effVdd, 10000.0);
  printMicsAdsChannel("NH3      ", 2, v2, effVdd, 100000.0);
}

void testPms5003() {
  Serial.printf("\n[PMS5003] Testing UART2 (RX=%d, TX=%d, SET=%d)...\n", PMS_RX, PMS_TX, PMS_SET_PIN);
  digitalWrite(PMS_SET_PIN, HIGH);
  while (Serial2.available() > 0) Serial2.read();

  PM25_AQI_Data pmData;
  bool gotFrame = false;
  unsigned long start = millis();
  while (millis() - start < 2500) {
    if (Serial2.available() >= 32) {
      while (Serial2.available() > 0 && Serial2.peek() != 0x42) Serial2.read();
      if (Serial2.available() >= 32 && aqi.read(&pmData)) {
        gotFrame = true;
        break;
      } else if (Serial2.available() > 0) {
        Serial2.read();
      }
    }
    delay(20);
  }

  if (gotFrame) {
    Serial.printf("  [OK] PM1.0=%u | PM2.5=%u | PM10=%u ug/m3 (env)  [CF=1 std: PM2.5=%u]\n",
                  pmData.pm10_env, pmData.pm25_env, pmData.pm100_env, pmData.pm25_standard);
  } else {
    Serial.printf("  [FAIL] No valid 32-byte frame in 2.5s (RX bytes=%d). เช็กไฟ 5V พัดลมหมุนไหม, สลับสาย TX/RX, ขา SET=23\n",
                  Serial2.available());
  }
}

void testRelays() {
  Serial.println("\n[Relays / Fans] Testing Active-LOW + High-Z OFF one by one...");
  const uint8_t pins[2] = {FAN_EXHAUST, FAN_AUX};
  const char* names[2]  = {"Fan 2 Chamber 2 Exhaust (GPIO 26 / IN2)", "Fan 3 Chamber 2 Intake (GPIO 4 / IN3)"};

  allFansOff();
  delay(300);
  for (int i = 0; i < 2; ++i) {
    Serial.printf("  -> Turning ON  %s for 1.5s...\n", names[i]);
    writeRelayHiZ(pins[i], true);
    delay(1500);
    Serial.printf("  -> Turning OFF %s\n", names[i]);
    writeRelayHiZ(pins[i], false);
    delay(500);
  }
  Serial.println("  [DONE] All relays returned to OFF (High-Z).");
}

void runContinuousTick() {
  Serial.println("\n--- [ALL SENSORS LIVE SNAPSHOT] (press any key to stop) ---");
  pinMode(DHT_PIN, INPUT_PULLUP);
  delayMicroseconds(30);
  if (digitalRead(DHT_PIN) == HIGH) {
    float t = dht.readTemperature();
    float h = dht.readHumidity();
    if (!isnan(t) && !isnan(h)) Serial.printf("DHT22   : T=%.1fC RH=%.1f%%\n", t, h);
    else                        Serial.println("DHT22   : FAULT (NaN - check wiring)");
  } else {
    Serial.println("DHT22   : FAULT (GPIO 27 stuck LOW)");
  }

  if (isCcsReady) {
    if (ccs.available() && !ccs.checkError() && !ccs.readData()) {
      Serial.printf("CCS811  : TVOC=%u ppb eCO2=%u ppm\n", ccs.getTVOC(), ccs.geteCO2());
    } else {
      Serial.println("CCS811  : waiting for sample");
    }
  } else {
    Serial.println("CCS811  : NOT DETECTED");
  }

  if (isAdsReady && adsBus != nullptr && i2cProbe(*adsBus, 0x48)) {
    int v0 = max(0, (int)(ads.computeVolts(ads.readADC_SingleEnded(0)) * 1000.0f));
    int v1 = max(0, (int)(ads.computeVolts(ads.readADC_SingleEnded(1)) * 1000.0f));
    int v2 = max(0, (int)(ads.computeVolts(ads.readADC_SingleEnded(2)) * 1000.0f));
    int v3 = max(0, (int)(ads.computeVolts(ads.readADC_SingleEnded(3)) * 1000.0f));
    int vdd = (v3 >= 2500 && v3 <= 3600) ? v3 : 3300;
    Serial.printf("MiCS/ADS: CO=%dmV(%.1fk) NO2=%dmV(%.2fk) NH3=%dmV(%.1fk) VDD=%dmV\n",
                  v0, voc_logic::micsMvToRs(v0, 100000.0, vdd) / 1000.0,
                  v1, voc_logic::micsMvToRs(v1, 10000.0, vdd) / 1000.0,
                  v2, voc_logic::micsMvToRs(v2, 100000.0, vdd) / 1000.0,
                  vdd);
  } else {
    Serial.println("MiCS/ADS: ADS1115 NOT DETECTED (0x48)");
  }

  PM25_AQI_Data pmData;
  bool pmOk = false;
  int guard = 0;
  while (Serial2.available() >= 32 && guard++ < 8) {
    while (Serial2.available() > 0 && Serial2.peek() != 0x42) Serial2.read();
    if (Serial2.available() >= 32 && aqi.read(&pmData)) pmOk = true;
    else if (Serial2.available() > 0) Serial2.read();
  }
  if (pmOk) Serial.printf("PMS5003 : PM1=%u PM2.5=%u PM10=%u ug/m3\n", pmData.pm10_env, pmData.pm25_env, pmData.pm100_env);
  else      Serial.println("PMS5003 : no frame");

  int r2 = readMedianAdcCalibrated(MQ2_PIN);
  int r3 = readMedianAdcCalibrated(MQ3_PIN);
  int r8 = readMedianAdcCalibrated(MQ8_PIN);
  int r135 = readMedianAdcCalibrated(MQ135_PIN);
  Serial.printf("MQs ADC : MQ2=%d(%.2fk) MQ3=%d(%.2fk) MQ8=%d(%.2fk) MQ135=%d(%.2fk)\n",
                r2, voc_logic::mqAdcToRs(r2, voc_logic::computeMqEffectiveRl(voc_logic::MQ2_BOARD_RL_OHMS)) / 1000.0,
                r3, voc_logic::mqAdcToRs(r3, voc_logic::computeMqEffectiveRl(voc_logic::MQ3_BOARD_RL_OHMS)) / 1000.0,
                r8, voc_logic::mqAdcToRs(r8, voc_logic::computeMqEffectiveRl(voc_logic::MQ8_BOARD_RL_OHMS)) / 1000.0,
                r135, voc_logic::mqAdcToRs(r135, voc_logic::computeMqEffectiveRl(voc_logic::MQ135_BOARD_RL_OHMS)) / 1000.0);
}

// ─── Setup & Loop ────────────────────────────────────────────
void setup() {
  allFansOff();
  Serial.begin(115200);
  delay(500);

  Wire.begin(CCS_SDA_PIN, CCS_SCL_PIN, 100000);
  Wire.setTimeOut(50);
  Wire1.begin(ADS_SDA_PIN, ADS_SCL_PIN, 100000);
  Wire1.setTimeOut(50);

  Serial2.setRxBufferSize(512);
  Serial2.begin(9600, SERIAL_8N1, PMS_RX, PMS_TX);
  pinMode(PMS_SET_PIN, OUTPUT);
  digitalWrite(PMS_SET_PIN, HIGH);

  analogReadResolution(12);
  analogSetAttenuation(ADC_11db);

  dht.begin();
  isPmsBound = aqi.begin_UART(&Serial2);
  initI2cSensors();

  Serial.println("\n[Boot] Diagnostic firmware ready (v1.3.0 Circuit Aligned / No Wi-Fi / No Fake Cache).");
  Serial.printf("  CCS811  init: %s (0x%02X on Bus #1 21/22)\n", isCcsReady ? "OK" : "NOT FOUND", ccsAddr);
  Serial.printf("  ADS1115 init: %s (0x48 on SDA=%d/SCL=%d, GAIN_ONE)\n", isAdsReady ? "OK" : "NOT FOUND", adsSda, adsScl);
  Serial.printf("  PMS5003 UART: %s\n", isPmsBound ? "BOUND" : "FAIL");
  printMenu();
}

void loop() {
  if (Serial.available() > 0) {
    char cmd = (char)Serial.read();
    if (cmd == '\n' || cmd == '\r' || cmd == ' ') return;

    if (continuousMode) {
      continuousMode = false;
      Serial.println("\n[Stopped Auto-Monitor]");
      printMenu();
      return;
    }

    switch (cmd) {
      case '0': testI2cScan(); break;
      case '1': testDht22(); break;
      case '2': testMqSensors(); break;
      case '3': testCcs811(); break;
      case '4': testMicsAds1115(); break;
      case '5': testPms5003(); break;
      case '6': testRelays(); break;
      case 'a':
      case 'A':
        continuousMode = true;
        lastContinuousMs = 0;
        Serial.println("\n[Started Auto-Monitor] Press any key to stop.");
        return;
      case 'r':
      case 'R':
        initI2cSensors();
        Serial.printf("\n[Re-init] CCS811=%s (0x%02X) | ADS1115=%s (SDA=%d/SCL=%d)\n",
                      isCcsReady ? "OK" : "NO", ccsAddr,
                      isAdsReady ? "OK" : "NO", adsSda, adsScl);
        break;
      case 'm':
      case 'M':
      case 'h':
      case '?':
        printMenu();
        return;
      default:
        Serial.printf("\nUnknown command '%c'\n", cmd);
        printMenu();
        return;
    }
    Serial.print("\nSelect command (or 'm' for menu) > ");
  }

  if (continuousMode && millis() - lastContinuousMs >= 2000) {
    lastContinuousMs = millis();
    runContinuousTick();
  }
}
