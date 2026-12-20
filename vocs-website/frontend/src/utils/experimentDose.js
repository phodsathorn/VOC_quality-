// Dose bookkeeping for the Data Collection form.
//
// The compound name stays a plain chemical label (ALCOHOL, THINNER, ...). Volume and chamber
// size go to their own columns (liquid_volume / chamber_volume_l), because the trainer looks up
// chemical constants by the exact label: "ALCOHOL 0.2 ML" would silently become 0 ppm.
//
// computeIdealGasPpm() mirrors compute_ideal_gas_ppm() in vocs-website/ml/train_regression_benchmark.py.

export const R_GAS_L_ATM_MOL_K = 0.082057;

export const CHEMICAL_SPECS = {
  ALCOHOL: { rhoGPerMl: 0.885, purity: 0.7, mw: 46.07 },
  ETHANOL: { rhoGPerMl: 0.885, purity: 0.7, mw: 46.07 },
  THINNER: { rhoGPerMl: 0.867, purity: 1.0, mw: 92.14 },
  AMMONIA: { rhoGPerMl: 0.96, purity: 0.1, mw: 17.03 },
};

export function compoundKey(compound) {
  return String(compound ?? '').trim().toUpperCase();
}

const toNum = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

// ppm (by volume) of vapour if `liquidMl` of the compound fully evaporates in `chamberL` litres.
export function computeIdealGasPpm(compound, liquidMl, chamberL, tempC = 25, pressureAtm = 1) {
  const spec = CHEMICAL_SPECS[compoundKey(compound)];
  const ml = toNum(liquidMl);
  const litres = toNum(chamberL);
  const t = toNum(tempC) ?? 25;
  if (!spec || ml == null || ml <= 0 || litres == null || litres <= 0) return null;
  const massMg = ml * 1000 * spec.rhoGPerMl * spec.purity; // µL × g/mL = mg
  const ppm = (massMg * R_GAS_L_ATM_MOL_K * (t + 273.15) * 1000) / (spec.mw * litres * pressureAtm);
  return Math.round(ppm * 1000) / 1000;
}

// Fields for POST /api/training/sessions. Uses the ideal-gas ppm when the volume, chamber size and
// a known compound are given; otherwise falls back to the ppm typed by hand.
export function buildDosePayload({ compound, concentration, liquidMl, chamberL, tempC }) {
  const ml = toNum(liquidMl);
  const litres = toNum(chamberL);
  const computed = computeIdealGasPpm(compound, ml, litres, tempC);
  const manual = toNum(concentration);
  const isAmbient = ['AMBIENT', 'CLEAN', 'CLEAN_AIR'].includes(compoundKey(compound));
  return {
    target_ppm: computed ?? (isAmbient ? 0 : manual ?? undefined),
    liquid_volume: ml != null && ml >= 0 ? ml : undefined,
    volume_unit: ml != null ? 'ml' : undefined,
    chamber_volume_l: litres != null && litres > 0 ? litres : undefined,
    ppmSource: computed != null ? 'ideal_gas' : isAmbient ? 'clean_air' : 'manual',
  };
}

// A compound name with a quantity in it ("Alcohol 0.2 ml") breaks the trainer's label lookup.
const QUANTITY_IN_NAME = /\d+(?:[.,]\d+)?\s*(ml|mL|µl|ul|l|g|mg|ppm|ppb|%|หยด|ขีด|มล)/i;

export function compoundNameProblem(compound) {
  const name = String(compound ?? '').trim();
  if (!name) return 'empty';
  // "Alcohol 70%" is the product name and the trainer already knows its purity.
  const withoutPurity = name.replace(/\b70\s*%/, '');
  return QUANTITY_IN_NAME.test(withoutPurity) ? 'quantity' : null;
}
