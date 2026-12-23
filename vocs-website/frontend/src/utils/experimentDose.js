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
  // Specific gravity 0.86, MW ~136 (C10H16): NIOSH Pocket Guide npgd0648. 100% purity is assumed.
  TURPENTINE: { rhoGPerMl: 0.86, purity: 1.0, mw: 136 },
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

// Net volume of the current rig: chamber 2 ~8.0 L + chamber 1 ~3.4 L + duct ~0.5 L.
// The ML trainer keeps its own 20 L fallback, because the 2026-12-18 pilot used a different rig.
export const DEFAULT_CHAMBER_L = '12';
const OLD_DEFAULT_CHAMBER_L = '20';

// Chamber size for the form. A saved 20 from before the default changed is the old default, so it is
// moved to 12 once; forms saved since then carry `chamberDefault`, and a 20 typed there is kept.
export function initialChamberL(savedForm) {
  const saved = savedForm?.chamberL;
  if (saved == null) return DEFAULT_CHAMBER_L;
  if (!savedForm.chamberDefault && String(saved) === OLD_DEFAULT_CHAMBER_L) return DEFAULT_CHAMBER_L;
  return saved;
}

// Suggested dose per single-substance run. Liquid doses are the per-run maximum in
// docs/testing/DUAL_CHAMBER_REGRESSION_SOP.md; `old` is the earlier suggestion for the 20 L box.
export const RUN_DOSES = {
  'Run 1': { dose: 'ต้องคำนวณก่อนใช้', doseEn: 'Calculate before use', old: '0.5 กรัม' },
  'Run 2': { dose: '30 µL (0.03 ml)', doseEn: '30 µL (0.03 ml)', old: '0.3 ml (~6 หยด)' },
  'Run 3': { dose: '15 µL (0.015 ml)', doseEn: '15 µL (0.015 ml)', old: '0.15 ml (~3 หยด)' },
  'Run 4': { dose: '10 µL (0.01 ml)', doseEn: '10 µL (0.01 ml)', old: '0.15 ml (~3 หยด)' },
};

// Saved tables also store the old suggestion. Replace it only in rows with no measurement yet;
// a row with any recorded value keeps the dose it was recorded with.
export function refreshUnusedRunDoses(runs) {
  const blank = (v) => v == null || v === '';
  return runs.map((run) => {
    const next = RUN_DOSES[run?.runId];
    if (!next || run.dose !== next.old) return run;
    if (!(run.sensors ?? []).every((s) => blank(s.base) && blank(s.peak))) return run;
    return { ...run, dose: next.dose, doseEn: next.doseEn };
  });
}
