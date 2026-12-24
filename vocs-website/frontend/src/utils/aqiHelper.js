/**
 * Thai PCD air quality index for PM2.5 (24 h average, ug/m3), used by every page.
 * Source: https://www.thaipbs.or.th/news/content/329386
 * backend/routers/dashboard.py _compute_pm25_aqi must give the same values; both sides are
 * tested against backend/tests/fixtures/pm25_aqi_cases.json.
 *
 * The box feeds in its latest reading, not a 24 h average, so the pages label it an estimate.
 */

// [PM2.5 low, PM2.5 high, AQI low, AQI high]
const PM25_BANDS = [
  [0, 15.0, 0, 25],
  [15.1, 25.0, 26, 50],
  [25.1, 37.5, 51, 100],
  [37.6, 75.0, 101, 200],
];

// PCD publishes no upper bound above 75 ug/m3 (only "201 and up"). Our own choice, not a PCD
// rule: continue with the slope of the 101-200 band and stop at 300.
export const AQI_CAP = 300;

export const AQI_LEVELS = [
  {
    level: 1, min: 0, max: 25, rangeStr: '0 - 25',
    label: 'Very good', labelEn: 'Very good', labelTh: 'ดีมาก',
    color: '#00C0FF', colorHex: '#00C0FF', bg: '#e6f9ff', border: '#99e6ff', text: '#006a8e',
    description: 'Everyone can work and be active as usual.',
    descriptionTh: 'ทุกคนทำงานและทำกิจกรรมได้ตามปกติ',
    sensitive: 'No precautions needed.',
    sensitiveTh: 'ไม่ต้องระวังเป็นพิเศษ',
    mask: 'No dust mask needed because of PM2.5.',
    maskTh: 'ไม่จำเป็นต้องสวมหน้ากากกันฝุ่นเพราะ PM2.5',
  },
  {
    level: 2, min: 26, max: 50, rangeStr: '26 - 50',
    label: 'Good', labelEn: 'Good', labelTh: 'ดี',
    color: '#00CC66', colorHex: '#00CC66', bg: '#e8faf0', border: '#a3ebc4', text: '#00753a',
    description: 'You can work and be active as usual.',
    descriptionTh: 'ทำงานและทำกิจกรรมได้ตามปกติ',
    sensitive: 'Watch for unusual symptoms such as coughing.',
    sensitiveTh: 'สังเกตอาการผิดปกติ เช่น ไอ',
    mask: 'No dust mask needed because of PM2.5.',
    maskTh: 'ไม่จำเป็นต้องสวมหน้ากากกันฝุ่นเพราะ PM2.5',
  },
  {
    level: 3, min: 51, max: 100, rangeStr: '51 - 100',
    label: 'Moderate', labelEn: 'Moderate', labelTh: 'ปานกลาง',
    color: '#FFD100', colorHex: '#FFD100', bg: '#fffbe6', border: '#ffe880', text: '#7a5c00',
    description: 'Shorten heavy work if you cough or your eyes sting.',
    descriptionTh: 'ถ้าไอหรือแสบตา ให้ลดเวลาทำงานหนัก',
    sensitive: 'Limit long, heavy work and watch for symptoms.',
    sensitiveTh: 'ลดเวลาทำงานหนักต่อเนื่อง และสังเกตอาการ',
    mask: 'A dust mask is advised for people sensitive to dust.',
    maskTh: 'ผู้ที่ไวต่อฝุ่นควรสวมหน้ากากกันฝุ่น',
  },
  {
    level: 4, min: 101, max: 200, rangeStr: '101 - 200',
    label: 'Starts to affect health', labelEn: 'Starts to affect health', labelTh: 'เริ่มมีผลกระทบต่อสุขภาพ',
    color: '#FF7E00', colorHex: '#FF7E00', bg: '#fff2e6', border: '#ffc999', text: '#a34a00',
    description: 'Spend less time in the area and rest in cleaner air.',
    descriptionTh: 'ลดเวลาอยู่ในพื้นที่ และพักในที่อากาศสะอาดกว่า',
    sensitive: 'Avoid heavy work. See a doctor if you feel unwell.',
    sensitiveTh: 'เลี่ยงงานหนัก หากมีอาการผิดปกติให้พบแพทย์',
    mask: 'Wear a PM2.5 dust mask, such as N95.',
    maskTh: 'สวมหน้ากากกันฝุ่น PM2.5 เช่น N95',
  },
  {
    level: 5, min: 201, max: 9999, rangeStr: '201+',
    label: 'Affects health', labelEn: 'Affects health', labelTh: 'มีผลกระทบต่อสุขภาพ',
    color: '#FF0000', colorHex: '#FF0000', bg: '#ffecec', border: '#ffb3b3', text: '#b30000',
    description: 'Avoid staying in the area. See a doctor if you feel unwell.',
    descriptionTh: 'เลี่ยงการอยู่ในพื้นที่ หากมีอาการผิดปกติให้พบแพทย์',
    sensitive: 'Stay out of the area and follow your doctor’s advice.',
    sensitiveTh: 'งดเข้าพื้นที่ และทำตามคำแนะนำของแพทย์',
    mask: 'If you must be there, wear a PM2.5 dust mask such as N95.',
    maskTh: 'หากจำเป็นต้องอยู่ ให้สวมหน้ากากกันฝุ่น PM2.5 เช่น N95',
  },
];

function toNumber(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** PM2.5 in ug/m3 to the Thai AQI. Null for a missing, invalid or negative value. */
export function calculatePm25Aqi(pm25) {
  const raw = toNumber(pm25);
  if (raw === null) return null;
  // Bands are given to one decimal (15.0 / 15.1), so round first; half up, as in the backend.
  const c = Math.floor(raw * 10 + 0.5) / 10;
  for (const [cLow, cHigh, iLow, iHigh] of PM25_BANDS) {
    if (c <= cHigh) return Math.floor(((iHigh - iLow) * (c - cLow)) / (cHigh - cLow) + iLow + 0.5);
  }
  return Math.min(AQI_CAP, Math.floor((99 * (c - 75.1)) / (75.0 - 37.6) + 201 + 0.5));
}

/** Level for an AQI value, or null when there is no value. */
export function getAqiCategory(aqiValue) {
  const val = toNumber(aqiValue);
  if (val === null) return null;
  return AQI_LEVELS.find((l) => val <= l.max) || AQI_LEVELS[AQI_LEVELS.length - 1];
}

/** Marker position (0-100 %) on a bar of five equal segments; the last one runs from 200 to the cap. */
export function aqiScalePercent(aqiValue) {
  const val = toNumber(aqiValue);
  if (val === null) return null;
  const edges = [0, 25, 50, 100, 200, AQI_CAP];
  const i = Math.max(0, edges.findIndex((e, idx) => idx > 0 && val <= e) - 1);
  if (val > AQI_CAP) return 100;
  return (i + (val - edges[i]) / (edges[i + 1] - edges[i])) * 20;
}
