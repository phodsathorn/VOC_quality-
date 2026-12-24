/** True when readings arrive but the AI gave no result (no model on the server, or the prediction failed). */
export function isAiUnavailable(data, isLive) {
  return Boolean(isLive && data?.sensors && !data?.ai_detection?.prediction);
}

export function aiUnavailableText(isThai) {
  return isThai ? 'ผล AI ใช้ไม่ได้ในขณะนี้' : 'AI result unavailable';
}
