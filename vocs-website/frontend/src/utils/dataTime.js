/** Local time of the newest sensor frame; adds the date when it is not from today. Null if unknown. */
export function formatDataTime(recordedAt, isThai = false, now = new Date()) {
  if (!recordedAt) return null;
  const d = new Date(recordedAt);
  if (Number.isNaN(d.getTime())) return null;
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  if (d.toDateString() === now.toDateString()) return time;
  return `${d.toLocaleDateString(isThai ? 'th-TH' : 'en-GB', { day: 'numeric', month: 'short' })} ${time}`;
}
