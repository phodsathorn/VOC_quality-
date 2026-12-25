import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addFrame, baselineFromFrames, buildMqRows, EMPTY_BASELINE, framesInWindow, knownChannels, R0_MIN_FRAMES,
} from '../src/pages/data-collection/baseline.js';
import { getDatedBaseline, saveBaseline } from '../src/utils/ppmConverter.js';
import { formatDataTime } from '../src/utils/dataTime.js';

const T0 = Date.parse('2026-12-25T10:30:00Z');
const live = {
  is_online: true, is_stale: false, recorded_at: new Date(T0).toISOString(),
  sensors: { mq3: 376, mq135: 540, mq2: 385, mq8: 540, no2: 2723 },
  environment: { tvoc: 74, temp: 27.4 },
};

describe('R0 baseline', () => {
  it('without a captured R0 nothing that depends on R0 is calculated', () => {
    for (const row of buildMqRows({ sensors: live.sensors, baseline: EMPTY_BASELINE, peaks: {}, isOnline: true })) {
      assert.ok(row.rawAdc > 0);
      for (const f of ['baseAdc', 'rClean', 'r0', 'rsOverRclean', 'rsOverR0', 'driftPct', 'gatePassed']) {
        assert.equal(row[f], null, `${row.key}.${f}`);
      }
    }
  });

  it('captures only real channels', () => {
    const base = baselineFromFrames([live]);
    assert.equal(base.mq3, 376);
    assert.equal(base.nh3, null);
    assert.equal(base.pm25, null);
    assert.ok(!('nh3' in knownChannels(base)));
  });

  it('uses no reading when offline, stale, empty or old', () => {
    const at = (l, now = T0) => framesInWindow([live], l, 60, now).length;
    assert.equal(at(live), 1);
    assert.equal(at({ ...live, is_online: false }), 0);
    assert.equal(at({ ...live, is_stale: true }), 0);
    assert.equal(at({ ...live, sensors: {} }), 0);
    assert.equal(at(null), 0);
    assert.equal(at(live, T0 + 61000), 0);
    assert.equal(baselineFromFrames([]), null);
  });

  it('takes the median of one minute, so a noisy reading does not become R0', () => {
    let frames = [];
    for (let i = 0; i < 40; i += 1) {
      const f = { ...live, recorded_at: new Date(T0 + i * 3000).toISOString(), sensors: { ...live.sensors, mq3: i === 39 ? 364 : 380 + (i % 3) } };
      frames = addFrame(addFrame(frames, f), f); // the same reading arrives twice
    }
    assert.equal(frames.length, 40);
    const last = framesInWindow(frames, frames.at(-1), 60, T0 + 39 * 3000);
    assert.equal(last.length, 21);
    assert.ok(last.length >= R0_MIN_FRAMES);
    const base = baselineFromFrames(last);
    assert.equal(base.mq3, 381);
    assert.equal(base.frames, 21);
  });

  it('after capture the gate passes within 5% and only on live data', () => {
    const baseline = baselineFromFrames([live]);
    const at = (mq3, isOnline) => buildMqRows({ sensors: { ...live.sensors, mq3 }, baseline, peaks: {}, isOnline })[0];
    assert.equal(at(376, true).gatePassed, true);
    assert.equal(at(376, true).rsOverRclean, '1.00');
    assert.equal(at(500, true).gatePassed, false);
    assert.equal(at(376, false).gatePassed, null);
  });
});

describe('formatDataTime', () => {
  it('shows the date only for frames that are not from today', () => {
    const frame = new Date(2026, 11, 24, 15, 6, 51);
    assert.equal(formatDataTime(frame.toISOString(), false, new Date(2026, 11, 24, 23, 0)), '15:06:51');
    assert.equal(formatDataTime(frame.toISOString(), false, new Date(2026, 11, 25, 9, 0)), '24 Dec 15:06:51');
    assert.equal(formatDataTime(null), null);
    assert.equal(formatDataTime('x'), null);
  });
});

describe('ppm needs a dated R0', () => {
  const store = new Map();
  const withStorage = (value, run) => {
    const old = globalThis.localStorage;
    globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
    store.clear();
    try {
      if (value) saveBaseline(value);
      return run();
    } finally { globalThis.localStorage = old; }
  };

  it('ignores a missing or undated capture and keeps a dated one', () => {
    assert.equal(withStorage(null, getDatedBaseline), null);
    assert.equal(withStorage({ no2: 2212, capturedAt: '10:00:00' }, getDatedBaseline), null);
    const dated = withStorage(knownChannels(baselineFromFrames([live])), getDatedBaseline);
    assert.equal(dated.no2, 2723);
    assert.ok(Date.parse(dated.capturedAtIso) > 0);
  });
});
