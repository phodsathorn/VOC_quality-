import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeIdealGasPpm, buildDosePayload, compoundNameProblem } from '../src/utils/experimentDose.js';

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
