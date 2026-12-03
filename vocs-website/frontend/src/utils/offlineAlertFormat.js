const OPEN_ALERT_STATUSES = new Set(['active', 'open', 'acknowledged', 'in progress']);

const OFFLINE_RAW_SECONDS_RE = /Offline\s+นาน\s+(\d+)\s*s\b/i;
const BOX_ID_RE = /(BOX-[A-Za-z0-9_-]+)/i;

export function isOfflineAlert(alert) {
  const text = String(alert?.message ?? alert?.condition ?? '');
  return text.includes('ขาดการเชื่อมต่อ (Offline') || /offline\s+(?:นาน|for)/i.test(text);
}

export function isOpenAlertStatus(status) {
  if (!status) return false;
  return OPEN_ALERT_STATUSES.has(String(status).trim().toLowerCase());
}

export function formatOfflineDuration(totalSeconds, isThai = true) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds ?? 0)));
  if (!Number.isFinite(sec)) return isThai ? '0s' : '0s';

  if (sec < 60) {
    return `${sec}s`;
  }
  if (sec < 3600) {
    const mins = Math.floor(sec / 60);
    const remSec = sec % 60;
    if (isThai) {
      return remSec > 0 ? `${mins} นาที ${remSec} วินาที` : `${mins} นาที`;
    }
    return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
  }
  if (sec < 86400) {
    const hrs = Math.floor(sec / 3600);
    const mins = Math.floor((sec % 3600) / 60);
    if (isThai) {
      return mins > 0 ? `${hrs} ชม. ${mins} นาที` : `${hrs} ชม.`;
    }
    return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  }
  const days = Math.floor(sec / 86400);
  const hrs = Math.floor((sec % 86400) / 3600);
  if (isThai) {
    return hrs > 0 ? `${days} วัน ${hrs} ชม.` : `${days} วัน`;
  }
  return hrs > 0 ? `${days}d ${hrs}h` : `${days}d`;
}

export function getLiveOfflineSeconds(alert, nowMs = Date.now()) {
  if (!isOfflineAlert(alert) || !isOpenAlertStatus(alert?.status)) {
    return null;
  }

  if (alert?.offline_since) {
    const sinceMs = Date.parse(alert.offline_since);
    if (Number.isFinite(sinceMs)) {
      return Math.max(0, Math.floor((nowMs - sinceMs) / 1000));
    }
  }

  const rawText = String(alert?.message ?? alert?.condition ?? '');
  if (alert?.created_at) {
    const createdMs = Date.parse(alert.created_at);
    if (Number.isFinite(createdMs)) {
      const m = rawText.match(OFFLINE_RAW_SECONDS_RE);
      const initialSec = m ? parseInt(m[1], 10) : 0;
      const elapsedSec = Math.floor((nowMs - createdMs) / 1000);
      return Math.max(0, elapsedSec + initialSec);
    }
  }

  if (alert?.offline_seconds != null && Number.isFinite(Number(alert.offline_seconds))) {
    return Math.max(0, Math.floor(Number(alert.offline_seconds)));
  }

  return null;
}

export function formatOfflineAlertMessage(alert, { nowMs = Date.now(), isThai = true } = {}) {
  const rawText = String(alert?.message ?? alert?.condition ?? alert?.title ?? '');
  if (!isOfflineAlert(alert)) {
    return rawText;
  }

  const boxMatch = rawText.match(BOX_ID_RE);
  const boxId = alert?.box_id || (boxMatch ? boxMatch[1] : 'BOX-001');
  const liveSec = getLiveOfflineSeconds(alert, nowMs);

  if (liveSec !== null) {
    const duration = formatOfflineDuration(liveSec, isThai);
    return isThai
      ? `⚠️ กล่องตรวจจับ ${boxId} ขาดการเชื่อมต่อ (Offline นาน ${duration})`
      : `⚠️ Sensor Box ${boxId} disconnected (Offline for ${duration})`;
  }

  // Resolved/closed offline alert: preserve recorded duration but format cleanly
  const rawSecMatch = rawText.match(OFFLINE_RAW_SECONDS_RE);
  if (rawSecMatch) {
    const recordedSec = parseInt(rawSecMatch[1], 10);
    const duration = formatOfflineDuration(recordedSec, isThai);
    return isThai
      ? `⚠️ กล่องตรวจจับ ${boxId} ขาดการเชื่อมต่อ (Offline นาน ${duration})`
      : `⚠️ Sensor Box ${boxId} disconnected (Offline for ${duration})`;
  }

  if (!isThai) {
    const durationParen = rawText.match(/\(Offline\s+นาน\s+([^)]+)\)/i);
    if (durationParen) {
      const normalizedDur = durationParen[1]
        .replace(/\s*วัน\s*/g, 'd ')
        .replace(/\s*ชม\.\s*/g, 'h ')
        .replace(/\s*นาที\s*/g, 'm ')
        .replace(/\s*วินาที\s*/g, 's')
        .trim();
      return `⚠️ Sensor Box ${boxId} disconnected (Offline for ${normalizedDur})`;
    }
  }

  return rawText;
}
