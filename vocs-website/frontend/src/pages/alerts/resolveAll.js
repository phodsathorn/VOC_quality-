/** Number of open alerts resolve-all would close for this user. Null when it cannot be read. */
export async function fetchOpenAlertCount(client) {
  try {
    const res = await client.get('/api/alerts/resolve-all/count');
    return Number.isInteger(res?.count) ? res.count : null;
  } catch {
    return null;
  }
}

export function resolveAllConfirmText(count, isThai) {
  if (isThai) {
    return `ปิดการแจ้งเตือนที่ค้างอยู่ทั้งหมดของกล่องที่คุณดูแล${count == null ? '' : ` ${count} รายการ`}หรือไม่?\nรวมรายการที่ไม่ได้แสดงในหน้านี้ และย้อนกลับไม่ได้`;
  }
  const what = count == null ? 'open alerts' : `${count} open alert${count === 1 ? '' : 's'}`;
  return `Resolve all ${what} for your boxes?\nThis includes alerts not shown on this page and cannot be undone.`;
}
