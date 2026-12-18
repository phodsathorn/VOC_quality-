import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePurgeReadiness } from '../src/utils/purgeReadiness.js';

describe('evaluatePurgeReadiness (Smart Closed-Loop Purge vs Pre-Run Baseline)', () => {
  const preRunBaseline = {
    mq3: 390,
    mq8: 920,
    mq135: 440,
    mq2: 350,
    mics_co: 2640,
    tvoc: 14,
  };

  it('reports 100% clean and ready when live sensors return to pre-run clean air', () => {
    const telemetry = {
      sensors: { mq3: 385, mq8: 910, mq135: 435, mq2: 345, mics_co: 2660 },
      environment: { tvoc: 12 },
      ai_detection: { prediction: 'CLEAN_AIR', confidence: 92 },
    };
    const res = evaluatePurgeReadiness(telemetry, preRunBaseline, { targetCleanPct: 85 });
    assert.equal(res.cleanlinessPct, 100);
    assert.equal(res.physicsCleanOk, true);
    assert.equal(res.isReady, true);
  });

  it('stays not ready and identifies MQ-3/MQ-8 bottleneck when residual alcohol remains', () => {
    const telemetry = {
      sensors: { mq3: 771, mq8: 2850, mq135: 793, mq2: 495, mics_co: 2100 },
      environment: { tvoc: 25 },
      ai_detection: { prediction: 'UNKNOWN', confidence: 61 },
    };
    const res = evaluatePurgeReadiness(telemetry, preRunBaseline, { targetCleanPct: 85 });
    assert.equal(res.physicsCleanOk, false);
    assert.equal(res.isReady, false);
    assert.ok(res.cleanlinessPct < 60, `Expected < 60, got ${res.cleanlinessPct}`);
    assert.ok(['MQ-3', 'MQ-8'].includes(res.bottleneck?.label));
  });

  it('enforces AI Clean Air >= 80% gate when requireAiClean is enabled', () => {
    const cleanTelemetry = {
      sensors: { mq3: 395, mq8: 930, mq135: 445, mq2: 355, mics_co: 2620 },
      environment: { tvoc: 15 },
      ai_detection: { prediction: 'ALCOHOL', confidence: 65 },
    };
    const physicsOnly = evaluatePurgeReadiness(cleanTelemetry, preRunBaseline, {
      targetCleanPct: 85,
      requireAiClean: false,
    });
    assert.equal(physicsOnly.isReady, true);

    const withAiGate = evaluatePurgeReadiness(cleanTelemetry, preRunBaseline, {
      targetCleanPct: 85,
      requireAiClean: true,
      aiMinConfidence: 80,
    });
    assert.equal(withAiGate.physicsCleanOk, true);
    assert.equal(withAiGate.aiCleanOk, false);
    assert.equal(withAiGate.isReady, false);

    const withAiClean = evaluatePurgeReadiness(
      { ...cleanTelemetry, ai_detection: { prediction: 'CLEAN_AIR', confidence: 84 } },
      preRunBaseline,
      { targetCleanPct: 85, requireAiClean: true, aiMinConfidence: 80 }
    );
    assert.equal(withAiClean.aiCleanOk, true);
    assert.equal(withAiClean.isReady, true);
  });
});
