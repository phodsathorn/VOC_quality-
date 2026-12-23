import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { countActiveFans, experimentStage, INSTALLED_FAN_COUNT } from '../src/utils/fanState.js';
import { computeIdealGasPpm, CHEMICAL_SPECS } from '../src/utils/experimentDose.js';

describe('fanState (two fans)', () => {
  it('counts only the two installed fans', () => {
    assert.equal(INSTALLED_FAN_COUNT, 2);
    assert.equal(countActiveFans({ fan2: true, fan3: true }), 2);
    assert.equal(countActiveFans({ fan2: false, fan3: false }), 0);
    assert.equal(countActiveFans(null), 0);
  });

  it('derives the experiment stage from the two fans', () => {
    assert.equal(experimentStage({ fan3: true }), '2_EXPOSURE');
    assert.equal(experimentStage({ fan2: true, fan3: true }), '3_PURGE');
    assert.equal(experimentStage({ fan2: true }), '3_PURGE');
    assert.equal(experimentStage({ preset: 'STAGE1_BASELINE_OFF' }), '1_BASELINE');
    assert.equal(experimentStage(null), '1_BASELINE');
  });

  it('does not call the static hold a clean-air baseline', () => {
    assert.equal(experimentStage({ preset: 'STAGE3_STATIC_HOLD_OFF' }), '2_EXPOSURE');
  });
});

describe('turpentine dose', () => {
  it('has constants and gives the ideal-gas ppm', () => {
    assert.ok(CHEMICAL_SPECS.TURPENTINE);
    // 0.15 ml in 20 L at 25 C: 129 mg * 0.082057 * 298.15 * 1000 / (136 * 20)
    assert.ok(Math.abs(computeIdealGasPpm('Turpentine', 0.15, 20, 25) - 1160.3) < 0.5);
  });
});
