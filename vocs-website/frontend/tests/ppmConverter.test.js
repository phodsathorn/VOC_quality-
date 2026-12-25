import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  convertTvocToPpm,
  convertAllToPpm,
  estimatedPpmText,
  limitPpmText,
  mqAdcToVaout,
  mqVaoutToRs,
  MQ_EFFECTIVE_RL_OHMS,
  micsMvToRs,
  micsMvToRsR0,
  computeExpectedHeadspacePpm,
  MQ_CURVES,
  MICS_CURVES,
} from '../src/utils/ppmConverter.js';

describe('PPM Converter Unit Tests', () => {
  describe('convertTvocToPpm', () => {
    it('returns null for null, undefined, or NaN inputs', () => {
      assert.equal(convertTvocToPpm(null), null);
      assert.equal(convertTvocToPpm(undefined), null);
      assert.equal(convertTvocToPpm(NaN), null);
    });

    it('converts 0 ppb to 0 ppm', () => {
      assert.equal(convertTvocToPpm(0), 0);
    });

    it('correctly divides ppb by 1000 into ppm', () => {
      assert.equal(convertTvocToPpm(500), 0.5);
      assert.equal(convertTvocToPpm(1000), 1.0);
      assert.equal(convertTvocToPpm(2850), 2.85);
    });
  });

  describe('MQ and MiCS Curves Configuration', () => {
    it('contains all required gas sensors: mq2, mq3, mq8, mq135', () => {
      const required = ['mq2', 'mq3', 'mq8', 'mq135'];
      for (const k of required) {
        assert.ok(MQ_CURVES[k], `Missing curve config for ${k}`);
        assert.ok(MQ_CURVES[k].a > 0, `${k} parameter a must be positive`);
        assert.ok(MQ_CURVES[k].b < 0, `${k} parameter b must be negative (power law inverse)`);
        assert.ok(MQ_CURVES[k].cleanRatio > 0, `${k} cleanRatio must be positive`);
        assert.ok(MQ_CURVES[k].maxPpm > 0, `${k} maxPpm must be positive`);
      }
    });

    it('contains all 3 MiCS-6814 channels: mics_co, no2, nh3', () => {
      assert.ok(MICS_CURVES.mics_co);
      assert.ok(MICS_CURVES.no2);
      assert.ok(MICS_CURVES.nh3);
      assert.equal(MICS_CURVES.mics_co.channel, 'CO');
      assert.equal(MICS_CURVES.no2.channel, 'NO₂');
      assert.equal(MICS_CURVES.nh3.channel, 'NH₃');
    });
  });

  describe('convertAllToPpm', () => {
    it('returns empty object if input sensors is null/undefined', () => {
      assert.deepEqual(convertAllToPpm(null), {});
      assert.deepEqual(convertAllToPpm(undefined), {});
    });

    it('computes realistic gas ppm outputs for typical factory readings', () => {
      const sample = {
        mq2: 2400,
        mq3: 3100,
        mq8: 1800,
        mq135: 2200,
        mics_co: 1200,
        no2: 450,
        nh3: 700,
      };
      const res = convertAllToPpm(sample);
      assert.ok(res.mq2, 'mq2 result present');
      assert.ok(res.mq3, 'mq3 result present');
      assert.ok(res.mq8, 'mq8 result present');
      assert.ok(res.mq135, 'mq135 result present');
      assert.ok(res.mics_co, 'mics_co result present');
      assert.ok(res.no2, 'no2 result present');
      assert.ok(res.nh3, 'nh3 result present');

      // Check numeric bounds
      assert.ok(typeof res.mq2.ppm === 'number' && res.mq2.ppm >= 0);
      assert.ok(typeof res.mq3.ppm === 'number' && res.mq3.ppm >= 0);
      assert.ok(res.mq3.unit === 'ppm');
    });
  });

  describe('Circuit Physics (10k/15k MQ Divider & ADS1115 R_in Compensation)', () => {
    it('reconstructs true MQ AOUT voltage behind 10k/15k divider (gain = 0.6)', () => {
      // V_ADC = 1.80V (ADC ~ 2234) -> V_AOUT = 3.00V
      const vAout = mqAdcToVaout(2234);
      assert.ok(Math.abs(vAout - 3.0) < 0.01);
      // At V_AOUT = 2.50V, default Rs equals RL_eff = 10k || 25k ≈ 7142.86 Ω
      const rs = mqVaoutToRs(2.5);
      assert.ok(Math.abs(rs - 7142.86) < 1.0);
      // Empirical BOX-001 multimeter RL_board calibration (MQ-3=8k, MQ-2=0.99k, MQ-8=0.98k, MQ-135=0.98k)
      assert.ok(Math.abs(MQ_EFFECTIVE_RL_OHMS.mq3 - 6060.61) < 0.1);
      assert.ok(Math.abs(MQ_EFFECTIVE_RL_OHMS.mq2 - 952.29) < 0.1);
      assert.ok(Math.abs(MQ_EFFECTIVE_RL_OHMS.mq8 - 943.03) < 0.1);
      assert.ok(Math.abs(MQ_EFFECTIVE_RL_OHMS.mq135 - 943.03) < 0.1);
      assert.ok(Math.abs(mqVaoutToRs(2.5, 'mq135') - 943.03) < 0.1);
    });

    it('compensates ADS1115 6 MΩ input impedance and ratiometric V_DD for MiCS-6814', () => {
      // NO2 empirical check: 892 mV with 10 kΩ pull-up -> R0 ≈ 3704 Ω
      const r0No2 = micsMvToRs(892, 'no2', { vddMv: 3300 });
      assert.ok(Math.abs(r0No2 - 3704) < 10);

      // CO high-impedance check: 2800 mV with 100 kΩ pull-up -> R_in compensation increases true Rs above 560 kΩ
      const r0Co = micsMvToRs(2800, 'mics_co', { vddMv: 3300, rinOhm: 6000000 });
      assert.ok(r0Co > 615000 && r0Co < 620000);

      // Alcohol exposure drops CO voltage from 2800 mV -> 636 mV, yielding Rs/R0 < 1
      const ratio = micsMvToRsR0(636, 2800, 'mics_co', { vddMv: 3300 });
      assert.ok(ratio > 0 && ratio < 0.1);
    });

    it('computes Ideal Gas Law expected headspace ppm accurately', () => {
      // 20 µL Ethanol 70% in 20 L chamber at 25°C -> ~329.7 ppm
      const calc = computeExpectedHeadspacePpm({
        compoundKey: 'Alcohol',
        liquidVolumeUl: 20,
        chamberVolumeL: 20.0,
        tempC: 25.0,
      });
      assert.ok(calc.ppmV > 325 && calc.ppmV < 335);
      assert.ok(calc.mgPerM3 > 615 && calc.mgPerM3 < 625);
    });
  });
});

describe('ppm text for the sensor table', () => {
  const r0 = { mq2: 382, mq3: 380, mq8: 553, mq135: 544, mics_co: 2534, no2: 2728, nh3: 2038 };
  const limits = { mq2: 695, mq3: 690, mq8: 965, mq135: 950, mics_co: 1480, no2: 2990, nh3: 635 };

  it('shows readings at or near R0 as below a limit, never as 0 or as a real amount', () => {
    for (const shift of [0.99, 1, 1.01]) {
      const near = Object.fromEntries(Object.entries(r0).map(([k, v]) => [k, v * shift]));
      const est = convertAllToPpm(near, r0);
      for (const k of Object.keys(r0)) assert.match(estimatedPpmText(k, est[k].ppm), /^< /, `${k} ${shift}`);
    }
  });

  it('converts the alert limits with the same curve', () => {
    const est = convertAllToPpm(limits, r0);
    assert.ok(est.mics_co.ppm > 20 && est.mics_co.ppm < 30, `CO ${est.mics_co.ppm}`);
    assert.ok(est.nh3.ppm > 20 && est.nh3.ppm < 30, `NH3 ${est.nh3.ppm}`);
    assert.match(limitPpmText('mics_co', est.mics_co.ppm), /^~2\d/);
    assert.equal(limitPpmText('mq3', est.mq3.ppm), null); // below the 25 ppm the sensor is specified for
  });
});
