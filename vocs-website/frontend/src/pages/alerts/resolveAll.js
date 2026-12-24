/** Number of alerts that are not closed yet, on every page and level. Null when it cannot be read. */
export async function fetchOpenAlertCount(client) {
  try {
    const byLevel = await client.get('/api/alerts/summary');
    return Object.values(byLevel || {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
  } catch {
    return null;
  }
}

export function resolveAllConfirmText(count, isThai) {
  if (isThai) {
    return `ปิดการแจ้งเตือนที่ค้างอยู่ทั้งหมด${count == null ? '' : ` ${count} รายการ`}หรือไม่?\nรวมรายการที่ไม่ได้แสดงในหน้านี้ และย้อนกลับไม่ได้`;
  }
  return `Resolve all ${count == null ? 'open alerts' : `${count} open alert${count === 1 ? '' : 's'}`}?\nThis includes alerts not shown on this page and cannot be undone.`;
}
