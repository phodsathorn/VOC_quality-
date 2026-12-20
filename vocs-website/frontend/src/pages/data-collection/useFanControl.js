import { useRef, useState } from 'react';
import apiClient from '../../services/apiClient';

// State and control of the sensor box's 3 small fans (GPIO 25 / 26 / 4).
// These are the box's own fans; the system has no control over the factory booth fan.
// Extracted from pages/DataCollection.jsx (2026-12-20); logic unchanged.
export default function useFanControl(ctx) {
  const {
    isThai,
    showToast,
  } = ctx;

  const [fans, setFans] = useState(() => {
    try {
      const saved = localStorage.getItem('voc_exp_fans_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        return { active_low: true, ...parsed };
      }
    } catch { /* ignore */ }
    return {
      fan1: false,  // GPIO 25 (IN1: Intake / Transfer Fan)
      fan2: false,  // GPIO 26 (IN2: Exhaust Fan)
      fan3: false,  // GPIO 4  (IN3: Fan 3 / Auxiliary Chamber Fan)
      active_low: true, // Default Active LOW + High-Z OFF สำหรับบอร์ดรีเลย์ 5V สีน้ำเงิน
      preset: 'STAGE1_BASELINE_OFF',
    };
  });

  const [isUpdatingFans, setIsUpdatingFans] = useState(false);

  const lastManualFanChangeRef = useRef(0);

  // ─── Control 3 Fans (GPIO 25, GPIO 26, GPIO 4) ───
  async function handleSetThreeFans(nextF1, nextF2, nextF3, presetName = 'CUSTOM', nextActiveLow = fans.active_low ?? true) {
    const prevFans = fans;
    const payload = {
      fan1: Boolean(nextF1),
      fan2: Boolean(nextF2),
      fan3: Boolean(nextF3),
      auto_mode: false,
      preset: presetName,
      active_low: Boolean(nextActiveLow),
      updated_at: new Date().toISOString(),
    };
    lastManualFanChangeRef.current = Date.now();
    setFans(payload);
    try {
      localStorage.setItem('voc_exp_fans_v1', JSON.stringify(payload));
    } catch { /* ignore */ }
    setIsUpdatingFans(true);
    try {
      await apiClient.post('/api/devices/BOX-001/fans', payload);
      showToast(
        isThai
          ? `สั่งงานพัดลมแล้ว: ห้องวางสาร=${nextF1 ? 'เปิด' : 'ปิด'}, ดูดเข้าห้องเซนเซอร์=${nextF3 ? 'เปิด' : 'ปิด'}, ระบายออก=${nextF2 ? 'เปิด' : 'ปิด'}`
          : `Fans updated: Sample Ch.1=${nextF1 ? 'ON' : 'OFF'}, Sensor Intake=${nextF3 ? 'ON' : 'OFF'}, Exhaust=${nextF2 ? 'ON' : 'OFF'}`
      );
    } catch (err) {
      console.warn('Fan control error:', err);
      // Rollback optimistic UI state on API failure so UI never drifts from hardware/backend
      setFans(prevFans);
      lastManualFanChangeRef.current = 0;
      try {
        localStorage.setItem('voc_exp_fans_v1', JSON.stringify(prevFans));
      } catch { /* ignore */ }
      showToast(err.message || (isThai ? 'เกิดข้อผิดพลาดในการสั่งงานพัดลม' : 'Network error updating fans'), true);
    } finally {
      setIsUpdatingFans(false);
    }
  }

  return {
    fans,
    handleSetThreeFans,
    isUpdatingFans,
    lastManualFanChangeRef,
    setFans,
  };
}
