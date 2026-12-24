/** Shown instead of data that could not be loaded. The API answers 503 when its database cannot be read. */
export function loadErrorText(status, isThai) {
  if (status === 503) {
    return isThai
      ? 'โหลดข้อมูลไม่ได้ เพราะระบบอ่านฐานข้อมูลไม่ได้ในขณะนี้ กรุณาลองใหม่ภายหลัง'
      : 'Data cannot be loaded because the database is unavailable. Try again later.';
  }
  return isThai ? 'โหลดข้อมูลไม่ได้ กรุณาลองใหม่ภายหลัง' : 'Data cannot be loaded. Try again later.';
}
