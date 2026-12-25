/**
 * Evaluates a single sensor channel reading against threshold and hardware rail bounds.
 * Values outside [minValid, maxValid] (e.g., 0 ADC on MQ or 0 mV on MiCS-6814)
 * indicate a disconnected or unpowered sensor fault rather than a "Normal" reading.
 */
export function buildProbe({
  id,
  name,
  target,
  raw,
  unit,
  decimals,
  warn,
  crit,
  type,
  minValid = null,
  maxValid = null,
  isThai = false,
  ppmVal = null,
  ppmThresh = null,
}) {
  const hasValue =
    raw != null && Number.isFinite(Number(raw)) && !(id === 'PMS5003' && Number(raw) < 0);
  const num = hasValue ? Number(raw) : null;
  const isFault =
    hasValue &&
    ((minValid != null && num < minValid) || (maxValid != null && num > maxValid));
  const isActiveLow = crit != null && warn != null && crit < warn;
  const isWarning = hasValue && !isFault && (isActiveLow ? num <= warn : num >= warn);
  const formatted = hasValue
    ? `${decimals != null ? num.toFixed(decimals) : Math.round(num)} ${unit}`
    : '—';
  const thresh = `${isActiveLow ? '≤ ' : ''}${warn} ${unit}`;
  const status = !hasValue
    ? (isThai ? 'ไม่มีข้อมูล' : 'No data')
    : isFault
      ? (isThai ? 'มีปัญหา' : 'Fault')
      : isWarning
        ? (isThai ? 'เฝ้าระวัง' : 'Warning')
        : (isThai ? 'ปกติ' : 'Normal');

  return {
    id,
    name,
    target,
    val: formatted,
    thresh,
    ppmVal: hasValue && !isFault ? ppmVal : null,
    ppmThresh,
    status,
    isFault,
    isWarning,
    hasValue,
    type,
  };
}
