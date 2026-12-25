import { mqAdcToVaout, mqVaoutToRs } from '../../utils/ppmConverter.js';

// Clean-air reference (R0) before the user captures one: every channel unknown, never a sample value.
export const EMPTY_BASELINE = {
  mq3: null, mq135: null, mq2: null, mq8: null,
  mics_co: null, no2: null, nh3: null,
  tvoc: null, eco2: null, pm25: null, pm10: null, temp: null, rh: null,
  capturedAt: null,
  capturedAtIso: null,
};

const MQ_KEYS = ['mq3', 'mq135', 'mq2', 'mq8'];

/** Baseline from the current live frame, or null when the box is offline or sends no MQ reading. */
export function baselineFromLive(live, capturedAt = new Date().toLocaleTimeString()) {
  if (!live?.is_online || live.is_stale) return null;
  const sen = live.sensors || {};
  const env = live.environment || {};
  if (!MQ_KEYS.some((k) => sen[k] > 0)) return null;
  const base = { ...EMPTY_BASELINE, capturedAt, capturedAtIso: new Date().toISOString() };
  for (const k of [...MQ_KEYS, 'mics_co', 'no2', 'nh3']) base[k] = sen[k] ?? null;
  for (const k of ['tvoc', 'eco2', 'pm25', 'pm10', 'temp', 'rh']) base[k] = env[k] ?? null;
  return base;
}

/** Only the channels that were really read, so unread ones do not overwrite the ppm defaults with null. */
export function knownChannels(base) {
  return Object.fromEntries(Object.entries(base).filter(([, v]) => v != null));
}

const MQ_SPECS = [
  { key: 'mq3', name: '1. MQ-3 (Alcohol)', cleanRatio: 60.0 },
  { key: 'mq135', name: '2. MQ-135 (NH₃/VOC)', cleanRatio: 3.6 },
  { key: 'mq2', name: '3. MQ-2 (Combustibles)', cleanRatio: 9.83 },
  { key: 'mq8', name: '4. MQ-8 (Hydrogen)', cleanRatio: 70.0 },
];

/**
 * MQ rows for the datasheet and Table 1. Values that need R0 are null until R0 is captured,
 * and gatePassed is null unless there is both an R0 and a current live reading.
 */
export function buildMqRows({ sensors = {}, baseline = EMPTY_BASELINE, peaks = {}, isOnline = false }) {
  const rs = (vout, key) => Math.round(mqVaoutToRs(vout, key));
  return MQ_SPECS.map((m) => {
    const rawAdc = sensors[m.key] ?? null;
    const baseAdc = baseline.capturedAt && baseline[m.key] > 0 ? baseline[m.key] : null;
    const peakAdc = Math.max(peaks[m.key] || 0, rawAdc || 0) || null;
    const voutBase = baseAdc != null ? mqAdcToVaout(baseAdc) : null;
    const rClean = voutBase != null ? rs(voutBase, m.key) : null;
    const r0 = rClean > 0 ? Math.round(rClean / m.cleanRatio) : null;
    const rsPeak = peakAdc != null ? rs(mqAdcToVaout(peakAdc), m.key) : null;
    const driftPct = baseAdc != null && rawAdc != null ? Math.abs(((rawAdc - baseAdc) / baseAdc) * 100) : null;
    return {
      ...m,
      rawAdc,
      baseAdc,
      peakAdc,
      vout: rawAdc != null ? mqAdcToVaout(rawAdc).toFixed(2) : null,
      voutBase: voutBase != null ? voutBase.toFixed(2) : null,
      rClean,
      r0,
      rsPeak,
      rsOverRclean: rClean > 0 && rsPeak > 0 ? (rsPeak / rClean).toFixed(2) : null,
      rsOverR0: r0 > 0 && rsPeak > 0 ? (rsPeak / r0).toFixed(2) : null,
      driftPct: driftPct != null ? driftPct.toFixed(1) : null,
      gatePassed: isOnline && driftPct != null ? driftPct <= 5.0 : null,
    };
  });
}
