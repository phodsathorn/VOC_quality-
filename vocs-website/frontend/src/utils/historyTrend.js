// Turns /api/readings/trends rows into the points and lines of the History page.

// PMS5003 measuring range is up to 1000 ug/m3; anything above is a sensor or UART fault.
export const PM25_SENSOR_MAX = 1000;

const HOUR_MS = 3600 * 1000;

function numberOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Bucket start in ms. The API sends Bangkok wall time; it is read as UTC, which keeps differences right. */
export function bucketTime(timestamp) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(String(timestamp ?? ''));
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0));
}

/** Daily rows carry only a date, hourly rows a date and a time. */
export function bucketMs(timestamp) {
  return String(timestamp ?? '').length > 10 ? HOUR_MS : 24 * HOUR_MS;
}

export function toTrendPoint(row) {
  const pm25Raw = numberOrNull(row.pm25_max ?? row.pm25_avg);
  const pm25OutOfRange = pm25Raw !== null && pm25Raw > PM25_SENSOR_MAX;
  // One bad frame must not hide the good ones in the same bucket, so prefer the in-range maximum.
  const pm25Chart = pm25OutOfRange ? numberOrNull(row.pm25_max_in_range) : pm25Raw;
  const isCritical = Boolean(row.is_critical);
  return {
    timestamp: row.timestamp || '—',
    timeMs: bucketTime(row.timestamp),
    tvocAvg: numberOrNull(row.tvoc_avg),
    tvocMin: numberOrNull(row.tvoc_min ?? row.tvoc_avg),
    tvocMax: numberOrNull(row.tvoc_max ?? row.tvoc_avg),
    eco2Val: numberOrNull(row.eco2_avg),
    pm25Raw,
    pm25OutOfRange,
    pm25Chart: pm25Chart !== null && pm25Chart >= 0 && pm25Chart <= PM25_SENSOR_MAX ? pm25Chart : null,
    p95: numberOrNull(row.p95 ?? row.tvoc_p95),
    samples: Number(row.sample_count ?? 0),
    level: isCritical ? 'Critical' : row.is_warning ? 'Warning' : 'Normal',
  };
}

/**
 * Splits a metric into drawable pieces of [x, y]. A piece ends where a value is missing and where the
 * time to the next point is clearly longer than one bucket (the box was offline).
 */
function trendSegments(points, getValue, getX, getY, bucket) {
  const segments = [];
  let current = null;
  let previous = null;
  for (const p of points) {
    const value = getValue(p);
    if (value === null || value === undefined) {
      current = null;
      previous = null;
      continue;
    }
    const isGap = previous !== null && previous.timeMs !== null && p.timeMs !== null
      && p.timeMs - previous.timeMs > 1.5 * (bucket ?? bucketMs(p.timestamp));
    if (!current || isGap) {
      current = [];
      segments.push(current);
    }
    current.push([getX(p).toFixed(1), getY(value).toFixed(1)]);
    previous = p;
  }
  return segments;
}

/** A lone point is drawn as a dot. */
function linePath(segments) {
  return segments
    .map((s) => s.map(([x, y]) => `${x} ${y}`))
    .map((s) => (s.length === 1 ? `M ${s[0]} L ${s[0]}` : `M ${s.join(' L ')}`))
    .join(' ');
}

/** SVG path of one metric, broken at gaps. */
export function buildTrendPath(points, getValue, getX, getY, bucket) {
  return linePath(trendSegments(points, getValue, getX, getY, bucket));
}

// /api/dashboard/history?range=24h averages the readings over 5 minutes.
export const DAY_BUCKET_MS = 5 * 60 * 1000;

/**
 * Dashboard 24 h chart: a time scale from the first reading to nowMs, broken where data is missing.
 * Null when there is nothing to draw.
 */
export function buildDayTrend(rows, { metric, warn, crit, nowMs, width = 700, height = 160, padTop = 12, padBottom = 8 }) {
  const points = (Array.isArray(rows) ? rows : [])
    .map((r) => {
      const value = numberOrNull(r?.[metric]);
      const usable = value !== null && value >= 0 && !(metric === 'pm25' && value > PM25_SENSOR_MAX);
      return { timeMs: Date.parse(r?.recorded_at), value: usable ? value : null };
    })
    .filter((p) => Number.isFinite(p.timeMs));
  const drawn = points.filter((p) => p.value !== null);
  if (drawn.length === 0) return null;

  const start = drawn[0].timeMs;
  const end = Math.max(nowMs, drawn[drawn.length - 1].timeMs);
  const yMax = Math.max(crit * 1.25, ...drawn.map((p) => p.value * 1.15), 10);
  const getX = (p) => (end > start ? ((p.timeMs - start) / (end - start)) * width : 0);
  const getY = (v) => padTop + (height - padTop - padBottom) * (1 - Math.min(v, yMax) / yMax);
  const segments = trendSegments(points, (p) => p.value, getX, getY, DAY_BUCKET_MS);
  const last = drawn[drawn.length - 1];
  return {
    linePath: linePath(segments),
    areaPath: segments
      .map((s) => `M ${s[0][0]} ${height} L ${s.map((c) => c.join(' ')).join(' L ')} L ${s[s.length - 1][0]} ${height} Z`)
      .join(' '),
    lastPoint: { x: getX(last), y: getY(last.value) },
    warnY: getY(warn),
    critY: getY(crit),
    axisTimes: [0, 0.25, 0.5, 0.75].map((f) => start + f * (end - start)),
  };
}
