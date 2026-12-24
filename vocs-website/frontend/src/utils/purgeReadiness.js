/**
 * Smart Closed-Loop Purge Readiness Evaluator
 * Compares live VOC sensor readings against the pre-run Clean Air Baseline (R0)
 * captured immediately before the current experiment run, plus optional AI
 * Clean-Air confirmation (>= 80% confidence).
 */

export const CLEAN_AI_LABELS = new Set([
  'CLEAN_AIR',
  'CLEAN AIR',
  'AMBIENT',
  'NORMAL',
  'AIR',
  'อากาศสะอาด',
]);

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

/**
 * Evaluate how close live sensors have recovered to the pre-run baseline target.
 * @param {object} liveTelemetry - Latest telemetry object ({ sensors, environment, ai_detection })
 * @param {object} targetBaseline - Pre-run baseline ({ mq3, mq8, mq135, mq2, mics_co, tvoc })
 * @param {object} [options]
 * @param {number} [options.targetCleanPct=85] - Required cleanliness percentage (0-100)
 * @param {boolean} [options.requireAiClean=false] - Whether to also require AI Clean Air confirmation
 * @param {number} [options.aiMinConfidence=80] - Required AI confidence % when requireAiClean is true
 */
export function evaluatePurgeReadiness(liveTelemetry, targetBaseline, options = {}) {
  const targetCleanPct = Number(options.targetCleanPct ?? 85);
  const requireAiClean = Boolean(options.requireAiClean);
  const aiMinConfidence = Number(options.aiMinConfidence ?? 80);

  const sen = liveTelemetry?.sensors || {};
  const env = liveTelemetry?.environment || {};
  const base = targetBaseline || {};
  const channels = [];

  // Positive-going MOX channels (higher ADC = more VOC)
  const moxSpecs = [
    { key: 'mq3', label: 'MQ-3', floor: 150 },
    { key: 'mq8', label: 'MQ-8', floor: 200 },
    { key: 'mq135', label: 'MQ-135', floor: 150 },
    { key: 'mq2', label: 'MQ-2', floor: 150 },
  ];

  for (const spec of moxSpecs) {
    const cur = sen[spec.key];
    const ref = base[spec.key];
    if (cur == null || ref == null || !Number.isFinite(Number(cur)) || !Number.isFinite(Number(ref))) {
      continue;
    }
    const curNum = Number(cur);
    const refNum = Number(ref);
    if (curNum <= refNum) {
      channels.push({ key: spec.key, label: spec.label, score: 100, current: curNum, target: refNum });
    } else {
      const denom = Math.max(refNum, spec.floor);
      const excessRatio = (curNum - refNum) / denom;
      const score = Math.round(clamp(100 * (1 - excessRatio), 0, 100));
      channels.push({ key: spec.key, label: spec.label, score, current: curNum, target: refNum });
    }
  }

  // Active-low MiCS-6814 CO channel (lower mV = more reducing VOC; rises back toward baseline on purge)
  if (sen.mics_co != null && base.mics_co != null) {
    const curNum = Number(sen.mics_co);
    const refNum = Number(base.mics_co);
    if (Number.isFinite(curNum) && Number.isFinite(refNum) && refNum > 0) {
      if (curNum >= refNum) {
        channels.push({ key: 'mics_co', label: 'MiCS-CO', score: 100, current: curNum, target: refNum });
      } else {
        const deficitRatio = (refNum - curNum) / Math.max(refNum, 300);
        const score = Math.round(clamp(100 * (1 - deficitRatio), 0, 100));
        channels.push({ key: 'mics_co', label: 'MiCS-CO', score, current: curNum, target: refNum });
      }
    }
  }

  // CCS811 TVOC (ppb)
  if (env.tvoc != null && base.tvoc != null) {
    const curNum = Number(env.tvoc);
    const refNum = Number(base.tvoc);
    if (Number.isFinite(curNum) && Number.isFinite(refNum)) {
      const cleanCeiling = Math.max(refNum + 15, 50);
      const score = curNum <= cleanCeiling
        ? 100
        : Math.round(clamp(100 * (1 - (curNum - cleanCeiling) / 200), 0, 100));
      channels.push({ key: 'tvoc', label: 'TVOC', score, current: curNum, target: refNum });
    }
  }

  let cleanlinessPct = 0;
  let bottleneck = null;
  if (channels.length > 0) {
    let minScore = 100;
    let sumScore = 0;
    for (const ch of channels) {
      sumScore += ch.score;
      if (ch.score < minScore) {
        minScore = ch.score;
        bottleneck = ch;
      }
    }
    const avgScore = sumScore / channels.length;
    // Weight 60% toward the slowest-recovering channel so residual gas on MQ-3/MQ-8 cannot hide in an average
    cleanlinessPct = Math.round(minScore * 0.6 + avgScore * 0.4);
  }

  const aiPredRaw = String(liveTelemetry?.ai_detection?.prediction || '').trim();
  const aiConf = Number(liveTelemetry?.ai_detection?.confidence ?? 0);
  const aiIsCleanLabel = CLEAN_AI_LABELS.has(aiPredRaw.toUpperCase());
  // No AI result is not a clean result: it never satisfies requireAiClean.
  const aiCleanOk = aiIsCleanLabel && Number.isFinite(aiConf) && aiConf >= aiMinConfidence;

  const physicsCleanOk = channels.length > 0 && cleanlinessPct >= targetCleanPct;
  const isReady = requireAiClean ? (physicsCleanOk && aiCleanOk) : physicsCleanOk;

  return {
    cleanlinessPct,
    physicsCleanOk,
    aiAvailable: aiPredRaw !== '',
    aiPrediction: aiPredRaw || '—',
    aiConfidence: Number.isFinite(aiConf) ? Math.round(aiConf) : 0,
    aiCleanOk,
    requireAiClean,
    isReady,
    bottleneck,
    channels,
  };
}
