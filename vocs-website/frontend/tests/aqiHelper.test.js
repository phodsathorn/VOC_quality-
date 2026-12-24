import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AQI_LEVELS, aqiScalePercent, calculatePm25Aqi, getAqiCategory } from '../src/utils/aqiHelper.js';

// The backend test reads the same file, so both sides must give the same values.
const cases = JSON.parse(readFileSync(new URL('../../backend/tests/fixtures/pm25_aqi_cases.json', import.meta.url)));

describe('Thai PCD AQI', () => {
  it('matches the shared cases, including the band edges', () => {
    for (const [pm25, aqi] of cases) assert.equal(calculatePm25Aqi(pm25), aqi, `PM2.5 ${pm25}`);
    assert.equal(calculatePm25Aqi(undefined), null);
    assert.equal(calculatePm25Aqi(NaN), null);
  });

  it('puts each AQI value in the Thai level', () => {
    for (const [aqi, level] of [[0, 1], [25, 1], [26, 2], [50, 2], [51, 3], [100, 3], [101, 4], [200, 4], [201, 5], [500, 5]]) {
      assert.equal(getAqiCategory(aqi).level, level, `AQI ${aqi}`);
    }
    assert.equal(getAqiCategory(null), null);
  });

  it('has Thai and English texts that order no equipment the system lacks', () => {
    assert.equal(AQI_LEVELS.length, 5);
    for (const l of AQI_LEVELS) {
      const texts = [l.labelTh, l.labelEn, l.description, l.descriptionTh, l.sensitive, l.sensitiveTh, l.mask, l.maskTh];
      for (const t of texts) {
        assert.ok(t);
        assert.doesNotMatch(t, /scrubber|exhaust|cut-off|evacuate|พัดลม|บำบัด|ฉุกเฉิน/i);
      }
    }
  });

  it('places the marker on five equal segments', () => {
    assert.deepEqual([0, 25, 50, 100, 200, 300].map(aqiScalePercent), [0, 20, 40, 60, 80, 100]);
    assert.equal(aqiScalePercent(null), null);
  });
});
