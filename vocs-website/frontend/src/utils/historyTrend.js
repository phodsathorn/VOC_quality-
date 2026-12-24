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
 * SVG path of one metric. The line stops where a value is missing and where the time between two
 * points is clearly longer than one bucket (the box was offline). A lone point is drawn as a dot.
 */
export function buildTrendPath(points, getValue, getX, getY) {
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
      && p.timeMs - previous.timeMs > 1.5 * bucketMs(p.timestamp);
    if (!current || isGap) {
      current = [];
      segments.push(current);
    }
    current.push(`${getX(p).toFixed(1)} ${getY(value).toFixed(1)}`);
    previous = p;
  }
  return segments
    .map((s) => (s.length === 1 ? `M ${s[0]} L ${s[0]}` : `M ${s.join(' L ')}`))
    .join(' ');
}
