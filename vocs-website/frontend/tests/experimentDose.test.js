import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeIdealGasPpm, buildDosePayload, compoundNameProblem, initialChamberL, refreshUnusedRunDoses, RUN_DOSES,
} from '../src/utils/experimentDose.js';

describe('computeIdealGasPpm (mirrors ml/train_regression_benchmark.py)', () => {
  it('0.2 ml alcohol 70% in 20 L at 25 °C', () => {
    // Python: compute_ideal_gas_ppm("ALCOHOL", 200.0, 20.0, 25.0) = 3289.831
    assert.equal(computeIdealGasPpm('Alcohol', 0.2, 20, 25), 3289.831);
  });
  it('returns null for an unknown compound, zero volume or no chamber', () => {
    assert.equal(computeIdealGasPpm('Powder_Dust', 0.5, 20), null);
    assert.equal(computeIdealGasPpm('Alcohol', 0, 20), null);
    assert.equal(computeIdealGasPpm('Alcohol', 0.2, ''), null);
  });
});

describe('buildDosePayload', () => {
  it('stores volume and chamber in their own fields and uses the ideal-gas ppm', () => {
    const p = buildDosePayload({ compound: 'Alcohol', concentration: '50', liquidMl: '0.08', chamberL: '20', tempC: 25 });
    assert.equal(p.liquid_volume, 0.08);
    assert.equal(p.volume_unit, 'ml');
    assert.equal(p.chamber_volume_l, 20);
    assert.equal(p.ppmSource, 'ideal_gas');
    assert.ok(p.target_ppm > 1300 && p.target_ppm < 1320);
  });
  it('falls back to the hand-typed ppm without a volume', () => {
    const p = buildDosePayload({ compound: 'Alcohol', concentration: '2700', liquidMl: '', chamberL: '20' });
    assert.equal(p.target_ppm, 2700);
    assert.equal(p.ppmSource, 'manual');
    assert.equal(p.liquid_volume, undefined);
  });
  it('clean air is always 0 ppm, not the form default', () => {
    const p = buildDosePayload({ compound: 'Ambient', concentration: '50', liquidMl: '', chamberL: '20' });
    assert.equal(p.target_ppm, 0);
    assert.equal(p.ppmSource, 'clean_air');
  });
});

describe('compoundNameProblem', () => {
  it('rejects a quantity inside the compound name', () => {
    assert.equal(compoundNameProblem('Alcohol 0.2 ml'), 'quantity');
    assert.equal(compoundNameProblem('แอลกอฮอล์ 3 หยด'), 'quantity');
  });
  it('accepts plain names and the 70% product name', () => {
    assert.equal(compoundNameProblem('Alcohol'), null);
    assert.equal(compoundNameProblem('Alcohol 70%'), null);
    assert.equal(compoundNameProblem('Mix_Thinner_Alcohol'), null);
  });
});

describe('initialChamberL', () => {
  it('starts at 12 L and moves an old saved default of 20 once', () => {
    assert.equal(initialChamberL(null), '12');
    assert.equal(initialChamberL({}), '12');
    assert.equal(initialChamberL({ chamberL: '20' }), '12');
  });
  it('keeps values the user typed, including a later 20 or an emptied field', () => {
    assert.equal(initialChamberL({ chamberL: '8.5' }), '8.5');
    assert.equal(initialChamberL({ chamberL: '20', chamberDefault: '12' }), '20');
    assert.equal(initialChamberL({ chamberL: '' }), '');
  });
});

describe('refreshUnusedRunDoses', () => {
  const row = (over = {}) => ({
    runId: 'Run 2', dose: '0.3 ml (~6 หยด)', doseEn: '0.3 ml (~6 drops)',
    sensors: [{ id: 'a', base: null, peak: null }, { id: 'b', base: null, peak: null }], ...over,
  });
  it('replaces the old suggestion in rows without measurements', () => {
    const [r] = refreshUnusedRunDoses([row()]);
    assert.equal(r.dose, RUN_DOSES['Run 2'].dose);
    assert.equal(r.doseEn, RUN_DOSES['Run 2'].doseEn);
  });
  it('keeps recorded rows, edited doses and unknown runs unchanged', () => {
    const recorded = row({ sensors: [{ id: 'a', base: null, peak: 900 }] });
    const edited = row({ dose: '0.02 ml' });
    const unknown = row({ runId: 'Run 9' });
    assert.deepEqual(refreshUnusedRunDoses([recorded, edited, unknown]), [recorded, edited, unknown]);
  });
  it('keeps every liquid dose within the SOP cap at 12 L', () => {
    assert.equal(Math.round(computeIdealGasPpm('ALCOHOL', 0.03, 12)), 822);
    assert.equal(Math.round(computeIdealGasPpm('THINNER', 0.015, 12)), 288);
    assert.equal(Math.round(computeIdealGasPpm('AMMONIA', 0.01, 12)), 115);
  });
});
