import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildProbe } from '../src/utils/probeStatus.js';

describe('buildProbe hardware fault detection', () => {
  it('flags 0 ADC on MQ sensors as Fault instead of Normal', () => {
    const th = buildProbe({
      id: 'MQ-135',
      name: 'MOS Gas Sensor',
      target: 'เบนซีน, ควัน, แอมโมเนีย',
      raw: 0,
      unit: 'ADC',
      warn: 2500,
      crit: 3000,
      minValid: 5,
      maxValid: 4090,
      isThai: true,
    });
    assert.equal(th.isFault, true);
    assert.equal(th.isWarning, false);
    assert.equal(th.status, 'มีปัญหา');

    const en = buildProbe({
      id: 'MQ-2',
      name: 'MOS Gas Sensor',
      target: 'Combustible Gas',
      raw: 0,
      unit: 'ADC',
      warn: 2000,
      crit: 2500,
      minValid: 5,
      maxValid: 4090,
      isThai: false,
    });
    assert.equal(en.isFault, true);
    assert.equal(en.status, 'Fault');
  });

  it('flags 0 mV on MiCS-6814 as Fault instead of Normal or active-low Warning', () => {
    const probe = buildProbe({
      id: 'MiCS-6814 (CO)',
      name: 'Multi-Channel MEMS',
      target: 'CO',
      raw: 0,
      unit: 'mV',
      warn: 1500,
      crit: 2000,
      minValid: 5,
      maxValid: 3300,
      isThai: true,
    });
    assert.equal(probe.isFault, true);
    assert.equal(probe.isWarning, false);
    assert.equal(probe.status, 'มีปัญหา');
  });

  it('keeps valid clean-air 0 ppb TVOC as Normal', () => {
    const probe = buildProbe({
      id: 'CCS811 (TVOC)',
      name: 'VOC MEMS',
      target: 'TVOC',
      raw: 0,
      unit: 'ppb',
      warn: 120,
      crit: 220,
      minValid: 0,
      maxValid: 2000,
      isThai: true,
    });
    assert.equal(probe.isFault, false);
    assert.equal(probe.isWarning, false);
    assert.equal(probe.status, 'ปกติ');
  });

  it('keeps normal in-range readings as Normal and threshold-exceeding as Warning', () => {
    const normal = buildProbe({
      id: 'MQ-3',
      name: 'MOS Gas Sensor',
      target: 'Alcohol',
      raw: 511,
      unit: 'ADC',
      warn: 2800,
      crit: 3200,
      minValid: 5,
      maxValid: 4090,
      isThai: false,
    });
    assert.equal(normal.isFault, false);
    assert.equal(normal.isWarning, false);
    assert.equal(normal.status, 'Normal');

    const warning = buildProbe({
      id: 'MQ-3',
      name: 'MOS Gas Sensor',
      target: 'Alcohol',
      raw: 2900,
      unit: 'ADC',
      warn: 2800,
      crit: 3200,
      minValid: 5,
      maxValid: 4090,
      isThai: true,
    });
    assert.equal(warning.isFault, false);
    assert.equal(warning.isWarning, true);
    assert.equal(warning.status, 'เฝ้าระวัง');
  });
});
