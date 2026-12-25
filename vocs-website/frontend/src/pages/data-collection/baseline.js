import { mqAdcToVaout, mqVaoutToRs } from '../../utils/ppmConverter.js';

// Clean-air reference (R0) before the user captures one: every channel unknown, never a sample value.
export const EMPTY_BASELINE = {
  mq3: null, mq135: null, mq2: null, mq8: null,
  mics_co: null, no2: null, nh3: null,
  tvoc: null, eco2: null, pm25: null, pm10: null, temp: null, rh: null,
  capturedAt: null,
  capturedAtIso: null,
  frames: null,
};

const MQ_KEYS = ['mq3', 'mq135', 'mq2', 'mq8'];

export const R0_WINDOW_SEC = 60;
export const R0_MIN_FRAMES = 12; // the box sends about 20 readings a minute

const isUsable = (live) => Boolean(live?.is_online && !live.is_stale && live.recorded_at)
  && MQ_KEYS.some((k) => live.sensors?.[k] > 0);
const frameMs = (live) => Date.parse(live.recorded_at);

/** Adds a live reading once, and keeps only the readings of the last minutes. */
export function addFrame(frames, live, keepSec = 300) {
  if (!isUsable(live) || frames.some((f) => f.recorded_at === live.recorded_at)) return frames;
  const oldest = frameMs(live) - keepSec * 1000;
  return [...frames.filter((f) => frameMs(f) >= oldest), live];
}

/** Readings taken in the last windowSec, or none when the newest reading is old or the box is offline. */
export function framesInWindow(frames, live, windowSec = R0_WINDOW_SEC, now = Date.now()) {
  if (!isUsable(live)) return [];
  return frames.filter((f) => now - frameMs(f) <= windowSec * 1000);
}

/** The middle value of each channel over the given readings, so one noisy reading cannot become R0. */
export function baselineFromFrames(frames, now = new Date()) {
  if (!frames.length) return null;
  const median = (group, k) => {
    const v = frames.map((f) => f[group]?.[k]).filter((x) => x != null && Number.isFinite(Number(x)))
      .map(Number).sort((a, b) => a - b);
    if (!v.length) return null;
    const mid = v.length >> 1;
    return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
  };
  const base = {
    ...EMPTY_BASELINE, capturedAt: now.toLocaleTimeString(), capturedAtIso: now.toISOString(), frames: frames.length,
  };
  for (const k of [...MQ_KEYS, 'mics_co', 'no2', 'nh3']) base[k] = median('sensors', k);
  for (const k of ['tvoc', 'eco2', 'pm25', 'pm10', 'temp', 'rh']) base[k] = median('environment', k);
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
