// Alerts already shown as a pop-up in this browser session, so a page reload does not repeat them.
const KEY = 'voc_toasted_alert_ids';
const MAX_IDS = 200;

export function loadSeenAlertIds(storage) {
  try {
    const ids = JSON.parse(storage.getItem(KEY) || '[]');
    return new Set(Array.isArray(ids) ? ids : []);
  } catch {
    return new Set();
  }
}

/** Returns the most severe alert not shown yet (or null) and marks every given alert as shown. */
export function takeNewAlert(activeAlerts, seen, storage) {
  const fresh = activeAlerts.filter((a) => !seen.has(a.id));
  if (fresh.length === 0) return null;
  fresh.forEach((a) => seen.add(a.id));
  try {
    storage.setItem(KEY, JSON.stringify([...seen].slice(-MAX_IDS)));
  } catch { /* storage unavailable: the in-memory set still prevents repeats until reload */ }
  return fresh.find((a) => a.level === 'Critical') || fresh.find((a) => a.level === 'High') || fresh[0];
}
