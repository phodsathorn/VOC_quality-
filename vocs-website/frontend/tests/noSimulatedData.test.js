// Dashboard chart gaps, honest load errors and no unsupported certification claims.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import * as trend from '../src/utils/historyTrend.js';

const src = new URL('../src/', import.meta.url);
const read = (p) => readFileSync(new URL(p, src), 'utf8');
const files = readdirSync(src, { recursive: true }).filter((f) => /\.jsx?$/.test(f));
const count = (path, letter) => (path.match(new RegExp(`${letter} `, 'g')) || []).length;

const T0 = Date.parse('2026-12-24T01:00:00Z');
const at = (minutes, value, metric = 'tvoc') => ({ recorded_at: new Date(T0 + minutes * 60000).toISOString(), [metric]: value });
const draw = (rows, nowMinutes, metric = 'tvoc') =>
  trend.buildDayTrend(rows, { metric, warn: 220, crit: 660, nowMs: T0 + nowMinutes * 60000 });

describe('Dashboard 24 h chart', () => {
  it('joins 5-minute points and breaks the line and its fill where the box was offline', () => {
    const joined = draw([at(0, 50), at(5, 60), at(10, 55)], 10);
    assert.deepEqual([count(joined.linePath, 'M'), count(joined.areaPath, 'M')], [1, 1]);
    const broken = draw([at(0, 50), at(5, 60), at(300, 55), at(305, 50)], 305);
    assert.deepEqual([count(broken.linePath, 'M'), count(broken.areaPath, 'M')], [2, 2]);
  });

  it('breaks on a missing value and leaves an impossible PM2.5 out of line and scale', () => {
    assert.equal(count(draw([at(0, 50), at(5, null), at(10, 55)], 10).linePath, 'M'), 2);
    const pm = [at(0, 10, 'pm25'), at(5, 5000, 'pm25'), at(10, 10, 'pm25')];
    const chart = draw(pm, 10, 'pm25');
    assert.equal(count(chart.linePath, 'M'), 2);
    assert.equal(chart.critY, draw([pm[0], pm[2]], 10, 'pm25').critY);
  });

  it('puts the last reading at its own time, not at "now"', () => {
    assert.equal(draw([at(0, 50), at(5, 60)], 10).lastPoint.x, 350);
    assert.equal(draw([], 10), null);
    assert.equal(draw([at(0, null)], 10), null);
  });
});

describe('data that cannot be loaded', () => {
  it('has a message in both languages, and names the database only for HTTP 503', async () => {
    const { loadErrorText } = await import('../src/utils/loadError.js');
    assert.match(loadErrorText(503, false), /cannot be loaded.*database/);
    assert.match(loadErrorText(503, true), /โหลดข้อมูลไม่ได้.*ฐานข้อมูล/);
    assert.doesNotMatch(loadErrorText(undefined, false), /database/);
  });

  it('is shown on History, the Dashboard chart, Emissions and Alerts', () => {
    for (const page of ['History', 'Dashboard', 'EmissionsReport', 'Alerts']) {
      assert.match(read(`pages/${page}.jsx`), /loadErrorText\(\w+(\.error)?\??\.status, isThai\)/, page);
    }
  });
});

describe('certification claims', () => {
  it('the only ISO 17025 text asks the user about the laboratory that issued a report', () => {
    const hits = files.flatMap((f) => read(f).split('\n').filter((l) => /17025/.test(l)).map((l) => [f, l]));
    assert.deepEqual([...new Set(hits.map(([f]) => f))], ['pages/EmissionsReport.jsx']);
    assert.ok(hits.every(([, l]) => /The report was issued by|ใบรายงานออกโดย/.test(l)));
  });

  it('no page issues a certificate or a compliance report', () => {
    for (const f of files) {
      assert.doesNotMatch(read(f), /Calibration Certificate|Certificate PDF|PASS \/ CALIBRATED|Compliance Report|PCD_Audit|ใบรับรอง PDF|ใบรับรองการสอบเทียบ|ISO-16000/, f);
    }
  });
});
