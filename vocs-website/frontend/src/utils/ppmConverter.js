/**
 * ppmConverter.js — แปลงค่า ADC / mV ของเซนเซอร์ MQ และ MiCS-6814
 *                   เป็นค่าความเข้มข้นก๊าซโดยประมาณ (~ppm)
 *
 * ⚠️  ข้อเท็จจริงทางเทคนิค (Sensor Physics & Limitations):
 *     1. Cross-sensitivity: เซนเซอร์แบบ Metal Oxide Semiconductor (MOS) ไวต่อก๊าซหลายชนิดพร้อมกัน
 *        เช่น MQ-2 ตอบสนองทั้ง Smoke, LPG, Butane, Alcohol
 *     2. ค่าที่แปลงได้เป็น "ค่าประมาณการตามก๊าซอ้างอิง" (Approximate Ref-Gas ppm) เพื่อดูแนวโน้ม
 *        ไม่ใช่การวัดเชิงวิเคราะห์ระดับห้องแล็บ
 *     3. สำหรับงาน AI / E-Nose: โมเดลจำแนกสารจะเรียนรู้จากสัญญาณดิบ (ADC/mV Pattern) ได้แม่นยำที่สุด
 *     4. ผลกระทบของอุณหภูมิและความชื้น (T/H drift) อาจทำให้ค่าเบี่ยงเบนได้ในระดับหนึ่ง
 *
 * หลักการคำนวณ (Datasheet Power Law Calibration):
 *   1. MQ sensors — วงจรแบ่งแรงดัน: Vc → Rs → AOUT → RL → GND
 *      Vout = Vc × RL / (Rs + RL)
 *      Rs/RL = (Vc / Vout) - 1
 *      เมื่อ Calibrate ในอากาศบริสุทธิ์ จะได้ค่า R_clean
 *      R0 (ค่าความต้านทานอ้างอิงบน Datasheet) = R_clean / cleanAirRatio
 *      Rs/R0 = (Rs / R_clean) × cleanAirRatio
 *      ppm = A × (Rs/R0)^B
 *
 *   2. MiCS-6814 — อ่านค่า mV ผ่าน ADS1115 (16-bit ADC)
 *      เปรียบเทียบกับค่า mV ตอนอากาศบริสุทธิ์ (V0)
 */

// ═══════════════════════════════════════════════════════════
// localStorage keys
// ═══════════════════════════════════════════════════════════
const BASELINE_KEY  = 'voc_r0_baseline';
const UNIT_MODE_KEY = 'voc_enose_unit';

// ═══════════════════════════════════════════════════════════
// ค่าคงที่ของวงจรจริง (Circuit Design v2: Voltage Divider 10kΩ / 15kΩ + ADS1115)
// ═══════════════════════════════════════════════════════════
export const VC = 5.0;                       // แรงดันเลี้ยงโมดูล MQ (5.0V)
export const VREF = 3.3;                     // แรงดันอ้างอิงเต็มสเกลของ ESP32 ADC (3.3V)
export const ADC_MAX = 4095;                 // 12-bit ADC
export const MQ_DIVIDER_R1_OHM = 10000;      // ตัวต้านทานแบ่งแรงดันด้านบน 10 kΩ
export const MQ_DIVIDER_R2_OHM = 15000;      // ตัวต้านทานแบ่งแรงดันลงกราวด์ 15 kΩ
export const MQ_DIVIDER_GAIN =
  MQ_DIVIDER_R2_OHM / (MQ_DIVIDER_R1_OHM + MQ_DIVIDER_R2_OHM); // 15 / 25 = 0.6
export const MQ_BOARD_RL_OHM = 10000;        // ค่ามาตรฐานทั่วไปเมื่อยังไม่ระบุช่อง (10 kΩ)
export const MQ_DIVIDER_TOTAL_OHM = MQ_DIVIDER_R1_OHM + MQ_DIVIDER_R2_OHM; // 25 kΩ
export const MQ_EFFECTIVE_RL_OHM =
  (MQ_BOARD_RL_OHM * MQ_DIVIDER_TOTAL_OHM) /
  (MQ_BOARD_RL_OHM + MQ_DIVIDER_TOTAL_OHM); // 10k || 25k ≈ 7,142.86 Ω

// ค่าความต้านทานโหลดบนบอร์ดโมดูลจริง (วัดด้วยมัลติมิเตอร์คร่อมขา AOUT ↔ GND ขณะถอดลอยวันที่ 2026-12-14)
export const MQ_BOARD_RL_OHMS = {
  mq3: 8000,   // MQ-3: วัดจริง 8.00 kΩ -> RL_eff ≈ 6,060.61 Ω
  mq2: 990,    // MQ-2: วัดจริง 0.99 kΩ (SMD 102) -> RL_eff ≈ 952.29 Ω
  mq8: 980,    // MQ-8: วัดจริง 0.98 kΩ (SMD 102) -> RL_eff ≈ 943.03 Ω
  mq135: 980,  // MQ-135: วัดจริง 0.98 kΩ (SMD 102) -> RL_eff ≈ 943.03 Ω
};

export function resolveMqChannelKey(channelOrLabel) {
  if (!channelOrLabel || typeof channelOrLabel !== 'string') return null;
  const s = channelOrLabel.toLowerCase();
  if (s.includes('135')) return 'mq135';
  if (s.includes('mq3') || s.includes('mq-3')) return 'mq3';
  if (s.includes('mq2') || s.includes('mq-2')) return 'mq2';
  if (s.includes('mq8') || s.includes('mq-8')) return 'mq8';
  return null;
}

export function getMqEffectiveRlOhm(channelOrRlEff = MQ_EFFECTIVE_RL_OHM) {
  if (typeof channelOrRlEff === 'string') {
    const key = resolveMqChannelKey(channelOrRlEff);
    const rlBoard = key ? MQ_BOARD_RL_OHMS[key] : MQ_BOARD_RL_OHM;
    return (rlBoard * MQ_DIVIDER_TOTAL_OHM) / (rlBoard + MQ_DIVIDER_TOTAL_OHM);
  }
  const num = Number(channelOrRlEff);
  return Number.isFinite(num) && num > 0 ? num : MQ_EFFECTIVE_RL_OHM;
}

export const MQ_EFFECTIVE_RL_OHMS = {
  mq3: getMqEffectiveRlOhm('mq3'),
  mq2: getMqEffectiveRlOhm('mq2'),
  mq8: getMqEffectiveRlOhm('mq8'),
  mq135: getMqEffectiveRlOhm('mq135'),
};

// ค่าตัวต้านทาน Pull-up มาตรฐานของ CJMCU-6814 (ต่อขึ้น 3.3V เข้า ADS1115)
export const MICS_PULLUP_OHMS = {
  mics_co: 100000, // 100 kΩ (A0)
  no2: 10000,      // 10 kΩ  (A1 — ให้ V0 ≈ 890 mV ขณะอุ่นฮีตเตอร์)
  nh3: 100000,     // 100 kΩ (A2)
};
export const ADS1115_RIN_GAIN_ONE_OHM = 6000000;      // 6.0 MΩ ที่ GAIN_ONE (±4.096V)
export const ADS1115_RIN_TWOTHIRDS_OHM = 10000000;    // 10.0 MΩ ที่ GAIN_TWOTHIRDS (±6.144V)
export const DEFAULT_MICS_VDD_MV = 3300;              // แรงดันไฟเลี้ยง Pull-up เริ่มต้น (อ่านสดจาก A3 ได้)

/**
 * แปลงค่า ADC (0–4095) เป็นแรงดันที่ขา ESP32 ADC (0–3.30V)
 */
export function mqAdcToVadc(adc) {
  if (adc == null || adc <= 0) return 0;
  return Math.min((Number(adc) / ADC_MAX) * VREF, VREF);
}

/**
 * แปลงค่า ADC (0–4095) ย้อนกลับผ่านวงจรแบ่งแรงดัน 10kΩ/15kΩ (gain = 0.6)
 * ให้เป็นแรงดันจริงที่ขา AOUT ของโมดูล MQ (0–4.99V)
 */
export function mqAdcToVaout(adc) {
  const vAdc = mqAdcToVadc(adc);
  if (vAdc <= 0) return 0;
  return Math.min(vAdc / MQ_DIVIDER_GAIN, VC - 0.01);
}

/**
 * คำนวณความต้านทานเซนเซอร์ MQ (Rs, หน่วย Ω) จากแรงดันจริงที่ขา AOUT
 * โดยคิดความต้านทานโหลดสมมูล RL_eff = RL_board || (R1 + R2) ≈ 7,142.86 Ω
 */
export function mqVaoutToRs(vAout, rlEffOrChannel = MQ_EFFECTIVE_RL_OHM) {
  if (!vAout || vAout <= 0.01) return 0;
  const rlEff = getMqEffectiveRlOhm(rlEffOrChannel);
  const clamped = Math.min(Number(vAout), VC - 0.01);
  return rlEff * ((VC - clamped) / clamped);
}

/**
 * คำนวณความต้านทานเซนเซอร์ MQ (Rs, หน่วย Ω) จากค่า ADC โดยตรง
 */
export function mqAdcToRs(adc, channelKey = MQ_EFFECTIVE_RL_OHM) {
  const vAout = mqAdcToVaout(adc);
  return mqVaoutToRs(vAout, channelKey);
}

/**
 * คำนวณความต้านทานจริงของ MiCS-6814 (Rs, หน่วย Ω) จากแรงดัน mV ที่อ่านผ่าน ADS1115
 * โดยชดเชยความต้านทานขาเข้า (R_in) ของ ADS1115 และรองรับแรงดัน V_DD แบบ Ratiometric (ขา A3):
 *   1 / Rs = (V_DD - V_s) / (R_p * V_s) - (1 / R_in)
 */
export function micsMvToRs(
  mv,
  channelKey = 'mics_co',
  {
    vddMv = DEFAULT_MICS_VDD_MV,
    rpOhm,
    rinOhm = ADS1115_RIN_GAIN_ONE_OHM,
  } = {}
) {
  if (mv == null || mv <= 0) return null;
  const effVdd = vddMv && vddMv >= 2500 && vddMv <= 3600 ? Number(vddMv) : DEFAULT_MICS_VDD_MV;
  const effRp = rpOhm && rpOhm > 0 ? Number(rpOhm) : (MICS_PULLUP_OHMS[channelKey] || 100000);
  const vs = Math.min(Math.max(Number(mv), 1), effVdd - 5);
  const gEq = (effVdd - vs) / (effRp * vs);
  const gIn = rinOhm && rinOhm > 0 ? 1 / Number(rinOhm) : 0;
  const gSensor = Math.max(gEq - gIn, 1e-9); // จำกัดเพดานสูงสุด 1 GΩ ป้องกันหารศูนย์
  return 1 / gSensor;
}

/**
 * คำนวณอัตราส่วนความต้านทานจริง Rs / R0 ของ MiCS-6814 ที่หักผล R_in ของ ADS1115 แล้ว
 */
export function micsMvToRsR0(mv, r0Mv, channelKey = 'mics_co', options = {}) {
  const rs = micsMvToRs(mv, channelKey, options);
  const r0 = micsMvToRs(r0Mv, channelKey, options);
  if (!rs || !r0 || r0 <= 0) return null;
  return rs / r0;
}

/**
 * คำนวณความเข้มข้นคาดหวังเชิงทฤษฎีในระบบกล่องทดลอง (Ideal Gas Law & Mass Balance)
 * สำหรับใช้เป็นค่า Ground Truth (y) ในการเทรน Multi-Output Regression
 */
export const CHEMICAL_PROPERTIES = {
  Alcohol: { name: 'Ethanol (70%)', rhoGPerMl: 0.885, purity: 0.70, mwGPerMol: 46.07 },
  Thinner: { name: 'Toluene-eq Thinner', rhoGPerMl: 0.867, purity: 1.00, mwGPerMol: 92.14 },
  Turpentine: { name: 'Turpentine (C10H16)', rhoGPerMl: 0.860, purity: 1.00, mwGPerMol: 136 },
  Ammonia: { name: 'Ammonia (10%)', rhoGPerMl: 0.960, purity: 0.10, mwGPerMol: 17.03 },
};

export function computeExpectedHeadspacePpm({
  compoundKey,
  liquidVolumeUl,
  chamberVolumeL = 20.0,
  tempC = 25.0,
  pressureAtm = 1.0,
}) {
  const prop = CHEMICAL_PROPERTIES[compoundKey];
  if (!prop || !liquidVolumeUl || liquidVolumeUl <= 0 || !chamberVolumeL || chamberVolumeL <= 0) {
    return { massMg: 0, mgPerM3: 0, ppmV: 0 };
  }
  const R_GAS = 0.082057; // L·atm/(mol·K)
  const tempK = Number(tempC) + 273.15;
  const massMg = Number(liquidVolumeUl) * prop.rhoGPerMl * prop.purity;
  const mgPerM3 = (massMg / Number(chamberVolumeL)) * 1000.0;
  const ppmV =
    ((massMg * R_GAS * tempK) / (prop.mwGPerMol * Number(chamberVolumeL) * Number(pressureAtm))) *
    1000.0;
  return {
    massMg: Math.round(massMg * 1000) / 1000,
    mgPerM3: Math.round(mgPerM3 * 100) / 100,
    ppmV: Math.round(ppmV * 100) / 100,
  };
}

// ═══════════════════════════════════════════════════════════
// Datasheet Power Law Curve Parameters
// สูตร: ppm = A × (Rs/R0)^B
// ═══════════════════════════════════════════════════════════
export const MQ_CURVES = {
  mq2: {
    name: 'MQ-2',
    refGas: 'LPG/Smoke',
    gasLabelTh: 'ก๊าซหุงต้ม / ควัน',
    a: 574.25,
    b: -2.222,
    cleanRatio: 9.83, // Rs/R0 ในอากาศบริสุทธิ์จาก Datasheet
    minRatio: 0.1,
    maxPpm: 10000,
    unit: 'ppm',
  },
  mq3: {
    name: 'MQ-3',
    refGas: 'Alcohol',
    gasLabelTh: 'ไอแอลกอฮอล์ / ทินเนอร์',
    // แปลง 0.3934 mg/L เป็น ppm โดยคูณ 530.7 (MW EtOH = 46.07 g/mol ที่ 25°C 1 atm)
    // a = 0.3934 * 530.7 ≈ 208.78
    a: 208.78,
    b: -1.504,
    cleanRatio: 60.0, // Rs/R0 ในอากาศบริสุทธิ์
    minRatio: 0.01,
    // Winsen MQ-3/MQ-3B datasheet: specified alcohol detection range is
    // 25–500 ppm.  Do not present extrapolated values above this as measured.
    minPpm: 25,
    maxPpm: 500,
    unit: 'ppm',
  },
  mq8: {
    name: 'MQ-8',
    refGas: 'H₂',
    gasLabelTh: 'ก๊าซไฮโดรเจน',
    a: 976.97,
    b: -0.688,
    cleanRatio: 70.0, // Rs/R0 ในอากาศบริสุทธิ์
    minRatio: 0.01,
    maxPpm: 10000,
    unit: 'ppm',
  },
  mq135: {
    name: 'MQ-135',
    refGas: 'NH₃/Benzene',
    gasLabelTh: 'เบนซีน / แอมโมเนีย',
    a: 102.2,
    b: -2.473,
    cleanRatio: 3.6,  // Rs/R0 ในอากาศบริสุทธิ์
    minRatio: 0.1,
    maxPpm: 200,
    unit: 'ppm',
  },
};

export const MICS_CURVES = {
  mics_co: {
    name: 'MiCS-6814',
    channel: 'CO',
    refGas: 'CO',
    gasLabelTh: 'คาร์บอนมอนอกไซด์',
    a: 4.4638,
    b: -1.177,
    maxPpm: 1000,
    unit: 'ppm',
  },
  no2: {
    name: 'MiCS-6814',
    channel: 'NO₂',
    refGas: 'NO₂',
    gasLabelTh: 'ไนโตรเจนไดออกไซด์',
    a: 0.1516,
    b: 1.0827,
    maxPpm: 10,
    unit: 'ppm',
  },
  nh3: {
    name: 'MiCS-6814',
    channel: 'NH₃',
    refGas: 'NH₃',
    gasLabelTh: 'แอมโมเนีย',
    a: 0.6151,
    b: -1.903,
    maxPpm: 300,
    unit: 'ppm',
  },
};

// ═══════════════════════════════════════════════════════════
// ค่า Baseline อากาศบริสุทธิ์เริ่มต้น (Clean Air Baseline)
// ═══════════════════════════════════════════════════════════
// ค่าเหล่านี้มาจากค่าเฉลี่ยตอนเครื่องทำงานในอากาศบริสุทธิ์
export const DEFAULT_R0 = {
  mq2:     400,     // ADC (BOX-001 clean air, RL_eff=952Ω)
  mq3:     435,     // ADC (BOX-001 clean air, RL_eff=6061Ω)
  mq8:     900,     // ADC (BOX-001 clean air, RL_eff=943Ω)
  mq135:   430,     // ADC (BOX-001 clean air, RL_eff=943Ω)
  mics_co: 2896,    // mV  (Pull-up 100kΩ -> 3.24V ในอากาศสะอาด BOX-001)
  no2:     2408,    // mV  (Pull-up 10kΩ  -> 3.24V ในอากาศสะอาด BOX-001)
  nh3:     1794,    // mV  (Pull-up 100kΩ -> 3.24V ในอากาศสะอาด BOX-001)
};

// ═══════════════════════════════════════════════════════════
// R0 Baseline Storage Management
// ═══════════════════════════════════════════════════════════
export function getBaseline() {
  try {
    const s = localStorage.getItem(BASELINE_KEY);
    if (s) {
      const parsed = JSON.parse(s);
      return { ...DEFAULT_R0, ...parsed };
    }
  } catch { /* ignore */ }
  return { ...DEFAULT_R0 };
}

/**
 * R0 that the user captured in this browser, or null.
 * Captures saved without a date (before 2026-12-25) are ignored: nobody can tell whether they
 * still match the current wiring and supply voltage.
 */
export function getDatedBaseline() {
  try {
    const parsed = JSON.parse(localStorage.getItem(BASELINE_KEY));
    return parsed && !Number.isNaN(Date.parse(parsed.capturedAtIso)) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveBaseline(r0) {
  try {
    localStorage.setItem(BASELINE_KEY, JSON.stringify(r0));
  } catch { /* ignore */ }
}

export function resetBaseline() {
  try {
    localStorage.removeItem(BASELINE_KEY);
  } catch { /* ignore */ }
}

// ═══════════════════════════════════════════════════════════
// Unit Mode ('raw' | 'ppm')
// ═══════════════════════════════════════════════════════════
export function getUnitMode() {
  try {
    return localStorage.getItem(UNIT_MODE_KEY) || 'ppm';
  } catch {
    return 'ppm';
  }
}

export function setUnitMode(mode) {
  try {
    localStorage.setItem(UNIT_MODE_KEY, mode);
  } catch { /* ignore */ }
}

// ═══════════════════════════════════════════════════════════
// การคำนวณความเข้มข้น (Calculations)
// ═══════════════════════════════════════════════════════════

/**
 * คำนวณอัตราส่วน Rs/R0 ของเซนเซอร์ MQ
 *
 * @param {number} adc - ค่า ADC ปัจจุบัน (0–4095)
 * @param {number} r0Adc - ค่า ADC ตอน Clean Air
 * @param {number} cleanRatio - Rs/R0 ตาม Datasheet ใน Clean Air
 * @returns {number|null}
 */
function mqAdcToRsR0(adc, r0Adc, cleanRatio) {
  if (!adc || adc <= 0 || !r0Adc || r0Adc <= 0) return null;

  // แปลง ADC ย้อนผ่านตัวแบ่งแรงดัน 10kΩ/15kΩ เป็นแรงดันจริงที่ขา AOUT (0–4.99V)
  const vAout = mqAdcToVaout(adc);
  const vAoutR0 = mqAdcToVaout(r0Adc);

  if (vAout <= 0.05 || vAoutR0 <= 0.05) return null;

  // Rs / RL_eff = (VC - V_AOUT) / V_AOUT (พจน์ RL_eff ตัดกัน 100%)
  const rsOverRl = (VC - vAout) / vAout;
  const r0OverRl = (VC - vAoutR0) / vAoutR0;

  if (r0OverRl <= 0) return null;

  // Rs / R_clean
  const ratioClean = rsOverRl / r0OverRl;

  // Rs / R0 (R0 ตามนิยาม Datasheet)
  const rsR0 = ratioClean * cleanRatio;
  return rsR0;
}

/**
 * คำนวณ ppm ของเซนเซอร์ MQ
 */
function mqRsR0ToPpm(ratio, curve) {
  if (ratio == null || ratio <= 0) return 0;

  // ถ้าความต้านทานสูงกว่าหรือเท่ากับ Clean Air แสดงว่าไม่มีก๊าซเจือปน
  if (ratio >= curve.cleanRatio) return 0;

  let r = ratio;
  if (r < curve.minRatio) r = curve.minRatio;

  let ppm = curve.a * Math.pow(r, curve.b);

  if (ppm < 0) ppm = 0;
  // Below a sensor's specified range means "below quantification range", not
  // a trustworthy numerical zero.  Retain 0 for the UI but expose the state.
  if (curve.minPpm && ppm < curve.minPpm) return 0;
  if (ppm > curve.maxPpm) ppm = curve.maxPpm;

  return ppm;
}

/**
 * คำนวณ ppm ของ MiCS-6814
 *
 * @param {number} mv - ค่า mV ปัจจุบัน
 * @param {number} r0Mv - ค่า mV ตอน Clean Air
 * @param {Object} curve - พารามิเตอร์ของแต่ละ Channel
 */
function micsMvToPpm(mv, r0Mv, curve, channelKey = 'mics_co', vddMv = DEFAULT_MICS_VDD_MV) {
  if (!mv || mv <= 0 || !r0Mv || r0Mv <= 0) return 0;

  const ratio = micsMvToRsR0(mv, r0Mv, channelKey, { vddMv });
  if (!ratio || ratio <= 0) return 0;

  if (curve.channel === 'NO₂') {
    // NO2 เป็นก๊าซออกซิไดซ์: ความต้านทานเพิ่ม (Rs/R0 > 1) เมื่อตรวจพบก๊าซ
    if (ratio <= 1.0) return 0;
    const ppm = curve.a * Math.pow(ratio, curve.b);
    return Math.min(Math.max(ppm, 0), curve.maxPpm);
  }
  // CO และ NH3 เป็นก๊าซรีดิวซ์: ความต้านทานลด (Rs/R0 < 1) เมื่อตรวจพบก๊าซ
  if (ratio >= 1.0) return 0;
  const ppm = curve.a * Math.pow(ratio, curve.b);
  return Math.min(Math.max(ppm, 0), curve.maxPpm);
}

/**
 * แปลง TVOC จาก ppb เป็น ppm (1 ppm = 1,000 ppb)
 * @param {number} ppb
 * @returns {number|null}
 */
export function convertTvocToPpm(ppb) {
  if (ppb == null || isNaN(ppb)) return null;
  return ppb / 1000;
}

// ═══════════════════════════════════════════════════════════
// Public API
// ═══════════════════════════════════════════════════════════

/**
 * แปลงค่าเซนเซอร์ทั้งหมดเป็น ppm
 *
 * @param {Object} sensors - { mq2, mq3, mq8, mq135, mics_co, no2, nh3 }
 * @param {Object} [r0Override] - Optional baseline override
 * @returns {Object} ผลลัพธ์พร้อมทั้งค่า ppm, ratio, refGas, unit
 */
export function convertAllToPpm(sensors, r0Override) {
  if (!sensors) return {};

  const r0 = r0Override || getBaseline();
  const result = {};

  // MQ Sensors
  for (const key of ['mq2', 'mq3', 'mq8', 'mq135']) {
    const adc = sensors[key];
    const curve = MQ_CURVES[key];
    const r0Val = r0[key] || DEFAULT_R0[key];

    const ratio = mqAdcToRsR0(adc, r0Val, curve.cleanRatio);
    const ppm = mqRsR0ToPpm(ratio, curve);

    result[key] = {
      raw: adc,
      ppm: ppm != null ? Math.round(ppm * 100) / 100 : 0,
      ratio: ratio != null ? Math.round(ratio * 100) / 100 : null,
      refGas: curve.refGas,
      gasLabelTh: curve.gasLabelTh,
      unit: curve.unit,
      rawUnit: 'ADC',
      r0: r0Val,
    };
  }

  // MiCS-6814 (รองรับแรงดันไฟอ้างอิง mics_vdd จากช่อง ADS1115 A3 แบบ Ratiometric)
  const vddMv = sensors.mics_vdd || r0.mics_vdd || DEFAULT_MICS_VDD_MV;
  for (const key of ['mics_co', 'no2', 'nh3']) {
    const mv = sensors[key];
    const curve = MICS_CURVES[key];
    const r0Val = r0[key] || DEFAULT_R0[key];

    const ratio = micsMvToRsR0(mv, r0Val, key, { vddMv });
    const ppm = micsMvToPpm(mv, r0Val, curve, key, vddMv);

    result[key] = {
      raw: mv,
      ppm: ppm != null ? Math.round(ppm * 100) / 100 : 0,
      ratio: ratio != null ? Math.round(ratio * 1000) / 1000 : null,
      refGas: curve.refGas,
      gasLabelTh: curve.gasLabelTh,
      unit: curve.unit,
      rawUnit: 'mV',
      r0: r0Val,
    };
  }

  return result;
}

/**
 * จัดรูปแบบการแสดงผล ppm
 * @param {number|null} ppm
 * @param {string} [unit='ppm']
 */
export function formatPpm(ppm) {
  if (ppm == null || isNaN(ppm)) return '—';
  if (ppm === 0) return '0.00';
  if (ppm < 0.01) return '< 0.01';
  if (ppm >= 1000) return Math.round(ppm).toLocaleString();
  if (ppm >= 100) return ppm.toFixed(1);
  return ppm.toFixed(2);
}

/**
 * Lowest ppm that can be told apart from clean air: the curve value at R0 plus 30% for noise,
 * and never below the sensor's own specified range.
 */
export function lowestReadablePpm(key) {
  const mq = MQ_CURVES[key];
  const curve = mq || MICS_CURVES[key];
  if (!curve) return null;
  const atCleanAir = curve.a * Math.pow(mq ? mq.cleanRatio : 1, curve.b);
  return Number(Math.max(curve.minPpm || 0, atCleanAir * 1.3).toPrecision(2));
}

/** "~12.30 ppm", or "< 5.8 ppm" when the reading cannot be told apart from clean air. */
export function estimatedPpmText(key, ppm) {
  if (ppm == null || !Number.isFinite(ppm)) return null;
  const lowest = lowestReadablePpm(key);
  return ppm < lowest ? `< ${lowest} ppm` : `~${formatPpm(ppm)} ppm`;
}

/** The alert limit in estimated ppm, or null when the curve gives no usable value there. */
export function limitPpmText(key, ppm) {
  return ppm != null && ppm >= lowestReadablePpm(key) ? `~${formatPpm(ppm)} ppm` : null;
}
