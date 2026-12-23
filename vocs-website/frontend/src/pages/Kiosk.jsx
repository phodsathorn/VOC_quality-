import { useState, useEffect, useRef } from 'react';
import {
  CheckCircle2, AlertOctagon, Fan, Wrench, ShieldAlert, Check,
  X, Save, StopCircle, Sliders, Lock, RefreshCw,
  Clock, RotateCcw
} from 'lucide-react';
import { API } from '../config';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useLive } from '../context/LiveContext';
import { useSettings } from '../context/SettingsContext';
import apiClient from '../services/apiClient';

export default function Kiosk() {
  const { isThai } = useLanguage();
  const { token, user } = useAuth();
  const { liveData: data, isDeviceOnline, refreshLive } = useLive();
  const { thresholds: settingsThresholds } = useSettings();

  const userRole = user?.role || 'viewer';
  const canControlFans = ['admin', 'engineer', 'operator'].includes(userRole);
  const canLogMaintenance = ['admin', 'engineer'].includes(userRole);

  // Active Multi-State Mode:
  // 'normal' | 'pin' | 'sending' | 'sent' | 'failed' | 'booster' | 'maintenance'
  const [currentMode, setCurrentMode] = useState('normal');
  const [pin, setPin] = useState('');
  const [fanCountdown, setFanCountdown] = useState(272); // 04:32 (272s)
  const [isFanRunning, setIsFanRunning] = useState(true);
  const [toastMessage, setToastMessage] = useState(null);
  const toastTimerRef = useRef(null);

  // Maintenance Checklist state (aligned with real BOX-001 + Fiberglass Paint Arrestor)
  const [checklist, setChecklist] = useState([
    {
      id: 1,
      textTh: '1. ตรวจสอบแผงกรองใยแก้ว (Fiberglass Paint Arrestor)',
      textEn: '1. Inspect Fiberglass Paint Arrestor',
      subTh: 'ตรวจการอุดตันของละอองสีและขอบซีลไม่ให้รั่ว',
      subEn: 'Check overspray loading and frame seal',
      checked: false,
    },
    {
      id: 2,
      textTh: '2. ตรวจสอบท่อชักตัวอย่างและหัววัดฝุ่น PMS5003',
      textEn: '2. Inspect sampling tube & PMS5003 intake',
      subTh: 'ไม่มีฝุ่นอุดตันที่ช่องดูดอากาศเข้ากล่อง BOX-001',
      subEn: 'Ensure unobstructed intake to BOX-001',
      checked: false,
    },
    {
      id: 3,
      textTh: '3. ตรวจสอบค่าอากาศสะอาด (Zero-Air Baseline) ของ MQ & MiCS-6814',
      textEn: '3. Check clean-air baseline (MQ-2/3/8/135 & MiCS-6814)',
      subTh: 'ยืนยันค่าสัญญาณในอากาศสะอาดอยู่ในเกณฑ์ปกติ',
      subEn: 'Verify clean ambient baseline readings',
      checked: false,
    },
    {
      id: 4,
      textTh: '4. ตรวจสอบเซนเซอร์ CCS811 (TVOC) และ DHT22 (อุณหภูมิ/ความชื้น)',
      textEn: '4. Check CCS811 (TVOC) & DHT22 (Temp/RH)',
      subTh: 'อ่านค่าได้ต่อเนื่อง ไม่มีสถานะผิดปกติ',
      subEn: 'Confirm continuous valid readings',
      checked: false,
    },
    {
      id: 5,
      textTh: '5. ตรวจสอบพัดลมกล่องตรวจวัด 2 ตัว (IN2, IN3) และพัดลมตู้พ่นสี',
      textEn: '5. Inspect sensor-box fans (IN2, IN3) & booth exhaust',
      subTh: 'พัดลมหมุนปกติ ไม่มีเสียงผิดปกติหรือสิ่งอุดตัน',
      subEn: 'Verify normal airflow and no obstructions',
      checked: false,
    },
  ]);

  // Countdown timer for Fan Booster (State B)
  useEffect(() => {
    let t;
    if (currentMode === 'booster' && isFanRunning && fanCountdown > 0) {
      t = setInterval(() => {
        setFanCountdown((c) => Math.max(0, c - 1));
      }, 1000);
    }
    return () => clearInterval(t);
  }, [currentMode, isFanRunning, fanCountdown]);

  function triggerFeedback(msg, type = 'success') {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMessage({ text: msg, type });
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 3000);
  }

  const isSubmittingRef = useRef(false);

  function handlePinInput(val) {
    if (val === 'C') {
      setPin((prev) => prev.slice(0, -1));
      return;
    }
    if (val === 'OK') {
      if (pin.length >= 4) {
        submitEmergency(pin);
      } else {
        triggerFeedback(isThai ? 'กรุณากรอกรหัส PIN 4 หลักให้ครบถ้วน' : 'Please enter all 4 digits of the PIN', 'error');
      }
      return;
    }
    if (pin.length < 4) {
      const nextPin = pin + val;
      setPin(nextPin);
      if (nextPin.length === 4) {
        setTimeout(() => submitEmergency(nextPin), 300);
      }
    }
  }

  async function submitEmergency(enteredPin) {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    const pinToSend = typeof enteredPin === 'string' ? enteredPin : pin;
    setCurrentMode('sending');
    try {
      const res = await fetch(`${API}/api/alerts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          box_id: 'BOX-001',
          level: 'Critical',
          pin: pinToSend,
          message: isThai
            ? '🚨 แจ้งเหตุฉุกเฉินสารเคมีรั่วไหลจากหน้าจอ Kiosk หน้างาน (ยืนยันรหัส PIN แล้ว)'
            : '🚨 Emergency chemical spill alarm triggered from onsite Kiosk (PIN Verified)',
        }),
      });
      if (res.ok) {
        setPin('');
        refreshLive();
        setTimeout(() => setCurrentMode('sent'), 1200);
      } else if (res.status === 403) {
        setPin('');
        setCurrentMode('pin');
        triggerFeedback(isThai ? 'รหัส PIN ไม่ถูกต้อง กรุณาลองใหม่' : 'Invalid Emergency PIN. Please try again.', 'error');
      } else if (res.status === 429) {
        setPin('');
        setCurrentMode('pin');
        triggerFeedback(isThai ? 'กรอก PIN ผิดหลายครั้ง กรุณารอ 60 วินาที' : 'Too many failed PIN attempts. Wait 60s.', 'error');
      } else {
        setTimeout(() => setCurrentMode('failed'), 1200);
      }
    } catch {
      setTimeout(() => setCurrentMode('failed'), 1200);
    } finally {
      setTimeout(() => {
        isSubmittingRef.current = false;
      }, 2000);
    }
  }

  async function sendFanCommand(action, durationSeconds = 300) {
    if (!token || !canControlFans) {
      triggerFeedback(
        isThai ? 'ไม่มีสิทธิ์สั่งงานพัดลม (กรุณาเข้าสู่ระบบ)' : 'Fan control requires operator/engineer/admin login',
        'error'
      );
      return false;
    }
    try {
      await apiClient.post('/api/devices/BOX-001/fan-boost', {
        action,
        duration_seconds: durationSeconds,
      });
      await refreshLive();
      triggerFeedback(
        action === 'FAN_BOOST'
          ? (isThai ? '✓ ส่งคำสั่งเร่งพัดลม 100% ไปยังกล่อง BOX-001 แล้ว' : '✓ Dispatched 100% Fan Boost command to BOX-001')
          : (isThai ? '✓ ส่งคำสั่งกลับสู่โหมดพัดลมปกติแล้ว' : '✓ Dispatched normal fan mode command to BOX-001'),
        'success'
      );
      return true;
    } catch (err) {
      triggerFeedback(
        err?.message || (isThai ? 'ไม่สามารถส่งคำสั่งไปยังกล่องได้' : 'Failed to send fan command'),
        'error'
      );
      return false;
    }
  }

  async function startFanBooster() {
    const ok = await sendFanCommand('FAN_BOOST', 300);
    if (ok) {
      setFanCountdown(300);
      setIsFanRunning(true);
      setCurrentMode('booster');
    } else {
      setIsFanRunning(false);
      setCurrentMode('normal');
    }
  }

  async function stopFanBooster() {
    setIsFanRunning(false);
    setCurrentMode('normal');
    await sendFanCommand('FAN_NORMAL', 60);
  }

  function toggleChecklistItem(id) {
    setChecklist((prev) =>
      prev.map((item) => (item.id === id ? { ...item, checked: !item.checked } : item))
    );
  }

  async function saveMaintenanceChecklist() {
    if (!canLogMaintenance) {
      triggerFeedback(
        isThai ? 'เฉพาะวิศวกรหรือผู้ดูแลระบบเท่านั้นที่บันทึกงานซ่อมบำรุงได้' : 'Only Engineer or Admin can save maintenance logs',
        'error'
      );
      return;
    }
    const completed = checklist.filter((i) => i.checked).map((i) => i.textEn);
    const pending = checklist.filter((i) => !i.checked).map((i) => i.textEn);
    const checklistMap = Object.fromEntries(
      checklist.map((item) => [item.textEn, Boolean(item.checked)])
    );
    try {
      await apiClient.post('/api/maintenance/work-orders', {
        box_id: 'BOX-001',
        task_type: 'KIOSK_DAILY_INSPECTION',
        title: isThai
          ? 'ตรวจเช็กซ่อมบำรุงประจำวัน (Kiosk)'
          : 'Daily Maintenance Inspection (Kiosk)',
        checklist: checklistMap,
        notes: `Completed ${completed.length}/${checklist.length} items${
          pending.length ? ` | Pending: ${pending.join('; ')}` : ''
        }`,
      });
      setCurrentMode('normal');
      triggerFeedback(
        isThai
          ? '✓ บันทึกผลการตรวจสอบซ่อมบำรุงประจำวันเรียบร้อยแล้ว'
          : '✓ Daily maintenance verification saved successfully',
        'success'
      );
    } catch (err) {
      triggerFeedback(
        isThai
          ? `ไม่สามารถบันทึกงานซ่อมบำรุงได้ (${err?.message || 'เกิดข้อผิดพลาด'})`
          : `Failed to save maintenance log (${err?.message || 'Error'})`,
        'error'
      );
    }
  }

  // Values from live readings (use null when unavailable — never fabricate 0)
  const isOnline = isDeviceOnline;
  const isStale = data?.is_stale ?? !isOnline;

  const rawPm25 = data?.environment?.pm25 ?? data?.latest_reading?.pm25;
  const rawTvoc = data?.environment?.tvoc ?? data?.latest_reading?.tvoc;
  const rawTemp = data?.environment?.temp ?? data?.latest_reading?.temp;
  const rawRh = data?.environment?.rh ?? data?.latest_reading?.rh;
  const rawEco2 = data?.environment?.eco2 ?? data?.latest_reading?.eco2;
  const isPm25Fault = rawPm25 != null && rawPm25 < 0;

  const tvocWarn = data?.probe_statuses?.tvoc?.warn ?? settingsThresholds?.tvoc?.warn ?? 200;
  const tvocCrit = data?.probe_statuses?.tvoc?.critical ?? settingsThresholds?.tvoc?.crit ?? 400;
  const pm25Warn = data?.probe_statuses?.pm25?.warn ?? settingsThresholds?.pm25?.warn ?? 35;
  const pm25Crit = data?.probe_statuses?.pm25?.critical ?? settingsThresholds?.pm25?.crit ?? 75;
  const eco2Warn = data?.probe_statuses?.eco2?.warn ?? settingsThresholds?.eco2?.warn ?? 1500;

  const tvocVal = rawTvoc != null ? Math.round(rawTvoc) : null;
  const pm25Val = isPm25Fault ? null : (rawPm25 != null ? Math.round(rawPm25) : null);
  const tempVal = rawTemp != null ? Math.round(rawTemp) : null;
  const rhVal = rawRh != null ? Math.round(rawRh) : null;
  const eco2Val = rawEco2 != null ? Math.round(rawEco2) : null;

  // Circumference for r=78 is ~490.08
  const tvocOffset = tvocVal != null ? Math.max(0, 490.08 - (Math.min(tvocVal, tvocCrit) / tvocCrit) * 490.08) : 490.08;
  const pm25Offset = pm25Val != null ? Math.max(0, 490.08 - (Math.min(pm25Val, 50) / 50) * 490.08) : 490.08;
  const eco2Offset = eco2Val != null ? Math.max(0, 490.08 - (Math.min(eco2Val, 2000) / 2000) * 490.08) : 490.08;

  const isSensorAvailable = isOnline && !isStale && data?.environment != null;
  const isSafe =
    isSensorAvailable &&
    tvocVal != null &&
    tvocVal < tvocWarn &&
    pm25Val != null &&
    pm25Val < pm25Warn &&
    (eco2Val == null || eco2Val < eco2Warn);

  // Dynamic status badge helpers for TVOC, Temp, Humidity, and eCO2
  const tvocStatus = !isSensorAvailable || tvocVal == null
    ? 'stale'
    : tvocVal >= tvocCrit
      ? 'critical'
      : tvocVal >= tvocWarn
        ? 'warning'
        : 'normal';
  const pm25Status = isPm25Fault
    ? 'fault'
    : !isSensorAvailable || pm25Val == null
      ? 'stale'
      : pm25Val >= pm25Crit
        ? 'critical'
        : pm25Val >= pm25Warn
          ? 'warning'
          : 'normal';
  const showDemoControls = Boolean(
    import.meta.env.DEV ||
      (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('demo') === '1')
  );
  const tempStatus = !isSensorAvailable || tempVal == null
    ? 'stale'
    : (tempVal < 20 || tempVal > 32)
      ? 'warning'
      : 'normal';
  const rhStatus = !isSensorAvailable || rhVal == null
    ? 'stale'
    : (rhVal < 40 || rhVal > 70)
      ? 'warning'
      : 'normal';
  const tempRhOverallStatus = (tempStatus === 'stale' && rhStatus === 'stale')
    ? 'stale'
    : (tempStatus === 'warning' || rhStatus === 'warning')
      ? 'warning'
      : 'normal';
  // eCO2: 0 ppm or offline must NOT show Warning; only >= eco2Warn is Warning
  const eco2Status = !isSensorAvailable || eco2Val == null
    ? 'stale'
    : eco2Val >= eco2Warn
      ? 'warning'
      : 'normal';

  const statusBadgeClass = (st) => {
    if (st === 'critical') return 'bg-rose-100 text-rose-700';
    if (st === 'warning') return 'bg-[#fef3c7] text-[#b45309]';
    if (st === 'stale') return 'bg-slate-100 text-slate-600';
    return 'bg-[#dcfce7] text-[#16a34a]';
  };
  const statusBadgeLabel = (st) => {
    if (st === 'critical') return isThai ? 'วิกฤต' : 'Critical';
    if (st === 'warning') return isThai ? 'เฝ้าระวัง' : 'Warning';
    if (st === 'stale') return isThai ? 'ข้อมูลค้าง' : 'Stale';
    return isThai ? 'ปกติ' : 'Normal';
  };

  // Format seconds to mm:ss
  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  return (
    <div className="w-full min-h-screen bg-[#faf8ff] flex flex-col justify-start px-4 md:px-6 pt-4 pb-10">
      <div className="flex flex-col w-full max-w-7xl mx-auto select-none gap-6">

        {/* ── Demo / Simulation Mode State Switcher (DEV or ?demo=1 only) ── */}
        {showDemoControls && (
        <div className="w-full flex items-center justify-between bg-white/80 backdrop-blur rounded-2xl p-2.5 shadow-sm border border-[#e2e8f0]/60 flex-wrap gap-2">
          <div className="flex items-center gap-2 px-3">
            <Sliders size={20} className="text-[#004ac6]" />
            <span className="font-bold text-[15px] text-[#131b2e]">
              {isThai ? 'จำลองสถานะการทำงาน:' : 'Demo Mode:'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => { setCurrentMode('normal'); setPin(''); }}
              className={`px-3 py-1.5 rounded-xl font-bold text-[13px] transition-all flex items-center gap-1 cursor-pointer ${
                currentMode === 'normal'
                  ? 'bg-[#004ac6] text-white shadow-sm'
                  : 'bg-[#eaedff] text-[#505f76] hover:text-[#131b2e]'
              }`}
            >
              {isThai ? 'ปกติ' : 'Normal'}
            </button>
            <button
              type="button"
              onClick={() => { setCurrentMode('pin'); setPin(''); }}
              className={`px-3 py-1.5 rounded-xl font-bold text-[13px] transition-all flex items-center gap-1 cursor-pointer ${
                currentMode === 'pin'
                  ? 'bg-[#ba1a1a] text-white shadow-sm'
                  : 'bg-[#eaedff] text-[#ba1a1a] hover:bg-[#ffdad6]'
              }`}
            >
              <Lock size={14} />
              {isThai ? 'ยืนยันรหัส PIN' : 'Verify PIN'}
            </button>
            <button
              type="button"
              onClick={() => setCurrentMode('sending')}
              className={`px-3 py-1.5 rounded-xl font-bold text-[13px] transition-all flex items-center gap-1 cursor-pointer ${
                currentMode === 'sending'
                  ? 'bg-[#004ac6] text-white shadow-sm'
                  : 'bg-[#eaedff] text-[#505f76] hover:text-[#131b2e]'
              }`}
            >
              {isThai ? 'กำลังส่ง...' : 'Sending...'}
            </button>
            <button
              type="button"
              onClick={() => setCurrentMode('sent')}
              className={`px-3 py-1.5 rounded-xl font-bold text-[13px] transition-all flex items-center gap-1 cursor-pointer ${
                currentMode === 'sent'
                  ? 'bg-[#16a34a] text-white shadow-sm'
                  : 'bg-[#eaedff] text-[#16a34a] hover:bg-[#dcfce7]'
              }`}
            >
              {isThai ? 'ส่งสำเร็จ' : 'Sent'}
            </button>
            <button
              type="button"
              onClick={() => setCurrentMode('failed')}
              className={`px-3 py-1.5 rounded-xl font-bold text-[13px] transition-all flex items-center gap-1 cursor-pointer ${
                currentMode === 'failed'
                  ? 'bg-[#ba1a1a] text-white shadow-sm'
                  : 'bg-[#eaedff] text-[#ba1a1a] hover:bg-[#ffdad6]'
              }`}
            >
              {isThai ? 'ล้มเหลว' : 'Failed'}
            </button>
            <button
              type="button"
              onClick={startFanBooster}
              className={`px-3 py-1.5 rounded-xl font-bold text-[13px] transition-all flex items-center gap-1 cursor-pointer ${
                currentMode === 'booster'
                  ? 'bg-[#004ac6] text-white shadow-sm'
                  : 'bg-[#eaedff] text-[#004ac6] hover:bg-[#d0e1fb]'
              }`}
            >
              <Fan size={14} />
              {isThai ? 'เร่งพัดลมกล่องตรวจวัด 100%' : 'Sensor-box fans 100%'}
            </button>
            {canLogMaintenance && (
              <button
                type="button"
                onClick={() => setCurrentMode('maintenance')}
                className={`px-3 py-1.5 rounded-xl font-bold text-[13px] transition-all flex items-center gap-1 cursor-pointer ${
                  currentMode === 'maintenance'
                    ? 'bg-[#283044] text-white shadow-sm'
                    : 'bg-[#eaedff] text-[#283044] hover:bg-[#e2e7ff]'
                }`}
              >
                <Wrench size={14} />
                {isThai ? 'ซ่อมบำรุง' : 'Maintenance'}
              </button>
            )}
          </div>
        </div>
        )}

        {/* ── Top Section: Status Banner Card ── */}
        <div className={`w-full rounded-3xl shadow-sm p-4 sm:p-6 flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-5 transition-all border ${
          !isSensorAvailable
            ? 'bg-amber-50 border-amber-200 text-amber-900'
            : isSafe
              ? 'bg-white border-[#eaedff]'
              : 'bg-rose-50 border-rose-200 text-rose-900'
        }`}>
          <div
            className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center shrink-0 ${
              !isSensorAvailable
                ? 'bg-amber-100 text-amber-700'
                : isSafe
                  ? 'bg-[#d0e1fb]/40 text-[#004ac6]'
                  : 'bg-[#ffdad6] text-[#ba1a1a]'
            }`}
          >
            {!isSensorAvailable ? (
              <AlertOctagon size={36} className="text-amber-600 sm:w-11 sm:h-11" />
            ) : isSafe ? (
              <CheckCircle2 size={36} className="text-[#004ac6] sm:w-11 sm:h-11" />
            ) : (
              <AlertOctagon size={36} className="sm:w-11 sm:h-11" />
            )}
          </div>
          <div className="flex flex-col items-center sm:items-start text-center sm:text-left min-w-0">
            <span className="text-[20px] sm:text-[26px] md:text-[32px] font-bold text-[#131b2e] tracking-tight leading-snug">
              {!isSensorAvailable
                ? (isThai ? '⚠️ ขาดการเชื่อมต่อเซนเซอร์ (OFFLINE)' : '⚠️ Sensor Gateway Offline')
                : isSafe
                  ? (isThai ? 'บรรยากาศปกติ — ปลอดภัย' : 'Atmosphere Normal — Safe')
                  : (isThai ? 'ตรวจพบไอระเหยสะสม — โปรดระมัดระวัง' : 'Vapor Accumulation Detected — Caution')}
            </span>
            {!isSensorAvailable && (
              <span className="text-[14px] text-amber-800 font-medium">
                {isThai ? 'ข้อมูลเซนเซอร์ไม่เป็นปัจจุบัน ไม่สามารถยืนยันความปลอดภัยได้' : 'Telemetry stale — safety status unverified'}
              </span>
            )}
          </div>
        </div>

        {/* ── Middle Section: 3 Heavy Touch Action Targets (Glove Ergonomics) ── */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6 w-full">
          {/* Action 1: Emergency Trigger */}
          <button
            type="button"
            onClick={() => { setCurrentMode('pin'); setPin(''); }}
            className="group relative min-h-[140px] sm:min-h-[190px] rounded-3xl bg-[#ba1a1a] text-white p-5 sm:p-6 flex flex-col items-center justify-center gap-3 sm:gap-4 shadow-sm active:scale-[0.98] transition-all duration-150 cursor-pointer text-center hover:bg-[#a01414]"
          >
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-white/15 flex items-center justify-center">
              <ShieldAlert size={36} className="sm:w-[42px] sm:h-[42px]" />
            </div>
            <span className="text-[20px] sm:text-[24px] lg:text-[26px] font-bold text-white tracking-normal leading-tight">
              {isThai ? 'ส่งสัญญาณเตือนภัยฉุกเฉิน' : 'Trigger Emergency Alarm'}
            </span>
          </button>

          {/* Action 2: Max Exhaust Booster */}
          <button
            type="button"
            onClick={startFanBooster}
            className="group relative min-h-[140px] sm:min-h-[190px] rounded-3xl bg-[#004ac6] text-white p-5 sm:p-6 flex flex-col items-center justify-center gap-3 sm:gap-4 shadow-sm active:scale-[0.98] transition-all duration-150 cursor-pointer text-center hover:bg-[#003ea8]"
          >
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-white/15 flex items-center justify-center">
              <Fan size={36} className="animate-spin-slow sm:w-[42px] sm:h-[42px]" />
            </div>
            <span className="text-[20px] sm:text-[24px] lg:text-[26px] font-bold text-white tracking-normal leading-tight">
              {isThai ? 'เร่งพัดลมกล่องตรวจวัด 100%' : 'Sensor-box fans 100%'}
            </span>
            <span className="text-[13px] sm:text-[14px] text-white/80 font-medium leading-snug">
              {isThai ? 'ไม่ได้ควบคุมพัดลมตู้พ่นสี' : 'Does not control the spray-booth fan'}
            </span>
          </button>

          {/* Action 3: Maintenance Log Entry (Admin/Engineer only) */}
          <button
            type="button"
            disabled={!canLogMaintenance}
            onClick={() => canLogMaintenance && setCurrentMode('maintenance')}
            className={`group relative min-h-[140px] sm:min-h-[190px] rounded-3xl bg-[#283044] text-[#eef0ff] p-5 sm:p-6 flex flex-col items-center justify-center gap-3 sm:gap-4 shadow-sm transition-all duration-150 text-center ${
              canLogMaintenance
                ? 'active:scale-[0.98] cursor-pointer hover:bg-[#1e2434]'
                : 'opacity-50 cursor-not-allowed'
            }`}
          >
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-white/15 flex items-center justify-center">
              <Wrench size={34} className="sm:w-[38px] sm:h-[38px]" />
            </div>
            <span className="text-[20px] sm:text-[24px] lg:text-[26px] font-bold text-[#eef0ff] tracking-normal leading-tight">
              {isThai ? 'บันทึกงานซ่อมบำรุงหน้างาน' : 'Log Onsite Maintenance Task'}
            </span>
            {!canLogMaintenance && (
              <span className="text-[12px] text-[#eef0ff]/80 font-medium">
                {isThai ? '(เฉพาะวิศวกร / ผู้ดูแลระบบ)' : '(Engineer / Admin only)'}
              </span>
            )}
          </button>
        </div>

        {/* ── Bottom Section: 4 Large Telemetry Dial Modules (Gauges) ── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 w-full">
          {/* Dial 1: TVOC */}
          <div className="bg-white rounded-3xl p-5 shadow-sm flex flex-col items-center justify-between relative overflow-hidden min-h-[290px] border border-[#eaedff]">
            <div className="w-full flex items-center justify-between mb-1">
              <span className="text-[16px] font-bold text-[#505f76] tracking-wide">
                {isThai ? 'สารระเหยรวม (TVOC)' : 'Total VOC (TVOC)'}
              </span>
              <span className={`px-3 py-1 rounded-full text-[13px] font-bold ${statusBadgeClass(tvocStatus)}`}>
                {statusBadgeLabel(tvocStatus)}
              </span>
            </div>
            <div className="relative w-44 h-44 flex items-center justify-center my-1">
              <svg className="w-full h-full -rotate-90 transform" viewBox="0 0 200 200">
                <circle
                  className="text-[#eaedff]"
                  cx="100"
                  cy="100"
                  fill="none"
                  r="78"
                  stroke="currentColor"
                  strokeWidth="14"
                />
                <circle
                  className="text-[#2563eb]"
                  cx="100"
                  cy="100"
                  fill="none"
                  r="78"
                  stroke="currentColor"
                  strokeDasharray="490.08"
                  strokeDashoffset={tvocOffset}
                  strokeLinecap="round"
                  strokeWidth="14"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                <span className="text-[48px] leading-[50px] font-bold text-[#131b2e] tracking-tight">
                  {tvocVal ?? '—'}
                </span>
                <span className="text-[16px] font-semibold text-[#505f76] mt-0.5">ppb</span>
              </div>
            </div>
            <div className="text-center mt-1 w-full">
              <span className="text-[13px] text-[#505f76] font-medium">
                {isThai ? `เกณฑ์ปลอดภัย: ต่ำกว่า ${tvocWarn} ppb` : `Safe threshold: Under ${tvocWarn} ppb`}
              </span>
            </div>
          </div>

          {/* Dial 2: PM2.5 */}
          <div className="bg-white rounded-3xl p-5 shadow-sm flex flex-col items-center justify-between relative overflow-hidden min-h-[290px] border border-[#eaedff]">
            <div className="w-full flex items-center justify-between mb-1">
              <span className="text-[16px] font-bold text-[#505f76] tracking-wide">
                {isThai ? 'ฝุ่นละอองละเอียด (PM2.5)' : 'Fine Particulate (PM2.5)'}
              </span>
              <span className={`px-3 py-1 rounded-full text-[13px] font-bold ${
                pm25Status === 'fault'
                  ? 'bg-rose-100 text-rose-700'
                  : statusBadgeClass(pm25Status)
              }`}>
                {pm25Status === 'fault'
                  ? (isThai ? 'เซนเซอร์มีปัญหา' : 'Sensor Fault')
                  : statusBadgeLabel(pm25Status)}
              </span>
            </div>
            <div className="relative w-44 h-44 flex items-center justify-center my-1">
              <svg className="w-full h-full -rotate-90 transform" viewBox="0 0 200 200">
                <circle
                  className="text-[#eaedff]"
                  cx="100"
                  cy="100"
                  fill="none"
                  r="78"
                  stroke="currentColor"
                  strokeWidth="14"
                />
                <circle
                  className={
                    pm25Status === 'fault' || pm25Status === 'critical'
                      ? 'text-rose-500'
                      : pm25Status === 'warning'
                        ? 'text-amber-500'
                        : 'text-[#2563eb]'
                  }
                  cx="100"
                  cy="100"
                  fill="none"
                  r="78"
                  stroke="currentColor"
                  strokeDasharray="490.08"
                  strokeDashoffset={pm25Offset}
                  strokeLinecap="round"
                  strokeWidth="14"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                <span className={`text-[48px] leading-[50px] font-bold tracking-tight ${isPm25Fault ? 'text-rose-600' : 'text-[#131b2e]'}`}>
                  {isPm25Fault ? (isThai ? 'ผิดปกติ' : 'FAULT') : (pm25Val ?? '—')}
                </span>
                <span className="text-[16px] font-semibold text-[#505f76] mt-0.5">
                  {isPm25Fault ? (isThai ? 'อ่านค่าผิดพลาด' : 'Read Error') : 'µg/m³'}
                </span>
              </div>
            </div>
            <div className="text-center mt-1 w-full">
              <span className="text-[13px] text-[#505f76] font-medium">
                {isThai ? `เกณฑ์ปลอดภัย: ต่ำกว่า ${pm25Warn} µg/m³` : `Safe threshold: Under ${pm25Warn} µg/m³`}
              </span>
            </div>
          </div>

          {/* Dial 3: Temperature & Humidity (Split Dual Module) */}
          <div className="bg-white rounded-3xl p-5 shadow-sm flex flex-col items-center justify-between relative overflow-hidden min-h-[290px] border border-[#eaedff]">
            <div className="w-full flex items-center justify-between mb-1">
              <span className="text-[16px] font-bold text-[#505f76] tracking-wide">
                {isThai ? 'อุณหภูมิ / ความชื้น' : 'Temperature / Humidity'}
              </span>
              <span className={`px-3 py-1 rounded-full text-[13px] font-bold ${statusBadgeClass(tempRhOverallStatus)}`}>
                {statusBadgeLabel(tempRhOverallStatus)}
              </span>
            </div>
            <div className="w-full h-44 flex items-center justify-around gap-2 my-1 px-1">
              <div className="flex flex-col items-center justify-center text-center flex-1 min-w-0">
                <span className="text-[13px] sm:text-[14px] font-medium text-[#505f76] mb-1">
                  {isThai ? 'อุณหภูมิ' : 'Temperature'}
                </span>
                <div className="flex items-baseline justify-center">
                  <span className="text-[30px] sm:text-[34px] xl:text-[42px] leading-tight font-bold text-[#131b2e] tracking-tight tabular-nums">
                    {tempVal ?? '—'}
                  </span>
                  <span className="text-[14px] sm:text-[16px] xl:text-[20px] font-bold text-[#505f76] ml-0.5">°C</span>
                </div>
                <span className={`text-[11px] sm:text-[12px] font-medium px-2 sm:px-2.5 py-0.5 rounded-full mt-2 ${statusBadgeClass(tempStatus)}`}>
                  {statusBadgeLabel(tempStatus)}
                </span>
              </div>
              <div className="h-20 w-[1px] bg-[#c3c6d7]/40 shrink-0" />
              <div className="flex flex-col items-center justify-center text-center flex-1 min-w-0">
                <span className="text-[13px] sm:text-[14px] font-medium text-[#505f76] mb-1">
                  {isThai ? 'ความชื้น' : 'Humidity'}
                </span>
                <div className="flex items-baseline justify-center">
                  <span className="text-[30px] sm:text-[34px] xl:text-[42px] leading-tight font-bold text-[#131b2e] tracking-tight tabular-nums">
                    {rhVal ?? '—'}
                  </span>
                  <span className="text-[13px] sm:text-[15px] xl:text-[18px] font-bold text-[#505f76] ml-0.5">%RH</span>
                </div>
                <span className={`text-[11px] sm:text-[12px] font-medium px-2 sm:px-2.5 py-0.5 rounded-full mt-2 ${statusBadgeClass(rhStatus)}`}>
                  {statusBadgeLabel(rhStatus)}
                </span>
              </div>
            </div>
            <div className="text-center mt-1 w-full">
              <span className="text-[13px] text-[#505f76] font-medium">
                {isThai ? 'เกณฑ์ปลอดภัย: 20-32° / 40-70%' : 'Safe threshold: 20-32° / 40-70%'}
              </span>
            </div>
          </div>

          {/* Dial 4: Real eCO2 Telemetry (From CCS811 / SCD41) */}
          <div className="bg-white rounded-3xl p-5 shadow-sm flex flex-col items-center justify-between relative overflow-hidden min-h-[290px] border border-[#eaedff]">
            <div className="w-full flex items-center justify-between mb-1">
              <span className="text-[16px] font-bold text-[#505f76] tracking-wide">
                {isThai ? 'ก๊าซคาร์บอนไดออกไซด์ (eCO₂)' : 'Equivalent CO₂ (eCO₂)'}
              </span>
              <span className={`px-3 py-1 rounded-full text-[13px] font-bold ${statusBadgeClass(eco2Status)}`}>
                {statusBadgeLabel(eco2Status)}
              </span>
            </div>
            <div className="relative w-44 h-44 flex items-center justify-center my-1">
              <svg className="w-full h-full -rotate-90 transform" viewBox="0 0 200 200">
                <circle
                  className="text-[#eaedff]"
                  cx="100"
                  cy="100"
                  fill="none"
                  r="78"
                  stroke="currentColor"
                  strokeWidth="14"
                />
                <circle
                  className={eco2Status === 'warning' ? 'text-[#d97706]' : 'text-[#2563eb]'}
                  cx="100"
                  cy="100"
                  fill="none"
                  r="78"
                  stroke="currentColor"
                  strokeDasharray="490.08"
                  strokeDashoffset={eco2Offset}
                  strokeLinecap="round"
                  strokeWidth="14"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                <span className="text-[44px] leading-[46px] font-bold text-[#131b2e] tracking-tight">
                  {eco2Val ?? '—'}
                </span>
                <span className="text-[16px] font-semibold text-[#505f76] mt-0.5">ppm</span>
              </div>
            </div>
            <div className="text-center mt-1 w-full">
              <span className="text-[13px] text-[#505f76] font-medium">
                {isThai ? `เกณฑ์ปลอดภัย: ต่ำกว่า ${eco2Warn.toLocaleString()} ppm` : `Safe threshold: Under ${eco2Warn.toLocaleString()} ppm`}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* ── Substate: Emergency PIN Keypad Modal ── */}
      {currentMode === 'pin' && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex flex-col items-center justify-center p-6 animate-fadeIn">
          <div className="w-full max-w-lg bg-white rounded-3xl p-8 flex flex-col items-center text-center shadow-2xl border-2 border-[#e2e8f0]">
            <div className="w-16 h-16 rounded-full bg-[#ffdad6] text-[#ba1a1a] flex items-center justify-center mb-3">
              <Lock size={36} />
            </div>
            <h2 className="text-[28px] font-bold text-[#131b2e] leading-tight mb-1">
              {isThai ? 'ใส่รหัสพนักงาน' : 'Enter Employee PIN'}
            </h2>
            <p className="text-[15px] text-[#505f76] mb-5">
              {isThai
                ? 'กรอกรหัส PIN 4 หลักเพื่อยืนยันการแจ้งเหตุฉุกเฉิน'
                : 'Enter 4-digit PIN code to confirm emergency alarm'}
            </p>

            {/* PIN Dots Indicator */}
            <div className="flex items-center justify-center gap-4 mb-6">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className={`w-4 h-4 rounded-full border-2 transition-all duration-150 ${
                    pin.length > idx
                      ? 'border-[#004ac6] bg-[#004ac6] scale-110'
                      : 'border-[#c3c6d7] bg-white'
                  }`}
                />
              ))}
            </div>

            {/* Numeric Keypad */}
            <div className="grid grid-cols-3 gap-3 w-full max-w-xs mb-6">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => handlePinInput(String(num))}
                  className="h-14 rounded-2xl bg-[#eaedff] text-[24px] font-bold text-[#131b2e] hover:bg-[#d0e1fb] transition-all active:scale-95 flex items-center justify-center cursor-pointer shadow-xs"
                >
                  {num}
                </button>
              ))}
              <button
                type="button"
                onClick={() => handlePinInput('C')}
                className="h-14 rounded-2xl bg-[#eaedff] text-[18px] font-bold text-[#505f76] hover:bg-[#d0e1fb] transition-all active:scale-95 flex items-center justify-center cursor-pointer shadow-xs"
              >
                C
              </button>
              <button
                type="button"
                onClick={() => handlePinInput('0')}
                className="h-14 rounded-2xl bg-[#eaedff] text-[24px] font-bold text-[#131b2e] hover:bg-[#d0e1fb] transition-all active:scale-95 flex items-center justify-center cursor-pointer shadow-xs"
              >
                0
              </button>
              <button
                type="button"
                onClick={() => handlePinInput('OK')}
                className="h-14 rounded-2xl bg-[#004ac6] text-white text-[18px] font-bold hover:bg-[#003ea8] transition-all active:scale-95 flex items-center justify-center cursor-pointer shadow-xs"
              >
                OK
              </button>
            </div>

            <button
              type="button"
              onClick={() => { setCurrentMode('normal'); setPin(''); }}
              className="min-h-[56px] w-full rounded-2xl bg-[#eaedff] text-[#505f76] text-[18px] font-bold hover:text-[#131b2e] transition-all active:scale-98 cursor-pointer"
            >
              {isThai ? 'ยกเลิก' : 'Cancel'}
            </button>
          </div>
        </div>
      )}

      {/* ── Substate 2a: Sending State Card ── */}
      {currentMode === 'sending' && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex flex-col items-center justify-center p-6 animate-fadeIn">
          <div className="w-full max-w-lg bg-white rounded-3xl p-10 flex flex-col items-center text-center shadow-2xl">
            <div className="w-20 h-20 rounded-full bg-[#eaedff] text-[#004ac6] flex items-center justify-center mb-6">
              <RefreshCw size={52} className="animate-spin text-[#004ac6]" />
            </div>
            <h2 className="text-[32px] font-bold text-[#131b2e] leading-tight mb-2">
              {isThai ? 'กำลังส่ง...' : 'Sending...'}
            </h2>
            <p className="text-[18px] text-[#505f76] mb-6 leading-relaxed">
              {isThai
                ? 'กำลังเชื่อมต่อระบบ LINE OA และระบบเตือนภัยฉุกเฉินส่วนกลาง'
                : 'Connecting to LINE OA and central emergency alarm system'}
            </p>
            <div className="w-full bg-[#eaedff] rounded-full h-3 overflow-hidden mb-6">
              <div className="bg-[#004ac6] h-full w-2/3 animate-pulse rounded-full" />
            </div>
            <button
              type="button"
              onClick={() => setCurrentMode('normal')}
              className="min-h-[56px] px-8 rounded-2xl bg-[#eaedff] text-[#505f76] font-bold text-[16px] hover:text-[#131b2e] transition-all active:scale-98 cursor-pointer"
            >
              {isThai ? 'ปิดหน้าต่าง' : 'Close'}
            </button>
          </div>
        </div>
      )}

      {/* ── Substate 2b: Sent Success State Card ── */}
      {currentMode === 'sent' && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex flex-col items-center justify-center p-6 animate-fadeIn">
          <div className="w-full max-w-lg bg-white rounded-3xl p-10 flex flex-col items-center text-center shadow-2xl border-2 border-[#004ac6]/30">
            <div className="w-20 h-20 rounded-full bg-[#dcfce7] text-[#16a34a] flex items-center justify-center mb-6">
              <CheckCircle2 size={56} className="text-[#16a34a]" />
            </div>
            <h2 className="text-[32px] font-bold text-[#131b2e] leading-tight mb-2 flex items-center gap-2">
              {isThai ? 'ส่งแล้ว ✓' : 'Sent ✓'}
            </h2>
            <p className="text-[18px] text-[#505f76] mb-6 leading-relaxed">
              {isThai
                ? 'ส่งข้อความเตือนภัยไปยังกลุ่ม LINE OA และบันทึกเหตุการณ์ฉุกเฉินเรียบร้อยแล้ว'
                : 'Emergency alert dispatched via LINE OA and logged in incident system'}
            </p>
            <div className="w-full bg-[#eaedff] p-4 rounded-2xl text-left mb-6 flex items-center gap-3">
              <Clock size={24} className="text-[#004ac6] shrink-0" />
              <span className="text-[15px] font-medium text-[#131b2e]">
                {isThai
                  ? `เวลาที่ส่ง: ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} น. (กำลังควบคุมตาม SLA)`
                  : `Dispatched at: ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} (SLA Dispatching Active)`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setCurrentMode('normal')}
              className="min-h-[56px] w-full rounded-2xl bg-[#004ac6] text-white text-[20px] font-bold shadow-md hover:bg-[#003ea8] transition-all active:scale-98 cursor-pointer"
            >
              {isThai ? 'ตกลง (กลับหน้าหลัก)' : 'OK (Return to Home)'}
            </button>
          </div>
        </div>
      )}

      {/* ── Substate 2c: Failed Retry State Card ── */}
      {currentMode === 'failed' && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex flex-col items-center justify-center p-6 animate-fadeIn">
          <div className="w-full max-w-lg bg-white rounded-3xl p-10 flex flex-col items-center text-center shadow-2xl border-2 border-[#ba1a1a]">
            <div className="w-20 h-20 rounded-full bg-[#ffdad6] text-[#ba1a1a] flex items-center justify-center mb-6">
              <AlertOctagon size={56} className="text-[#ba1a1a]" />
            </div>
            <h2 className="text-[28px] font-bold text-[#ba1a1a] leading-tight mb-2">
              {isThai ? 'ส่งไม่สำเร็จ — ลองอีกครั้ง' : 'Dispatch Failed — Try Again'}
            </h2>
            <p className="text-[17px] text-[#505f76] mb-6 leading-relaxed">
              {isThai
                ? 'เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์ LINE OA กรุณากดลองอีกครั้ง'
                : 'Connection error to LINE OA server. Please try again.'}
            </p>
            <div className="grid grid-cols-2 gap-4 w-full">
              <button
                type="button"
                onClick={() => setCurrentMode('normal')}
                className="min-h-[60px] rounded-2xl bg-[#eaedff] text-[#131b2e] text-[18px] font-bold hover:bg-[#d0e1fb] transition-all active:scale-98 cursor-pointer"
              >
                {isThai ? 'ยกเลิก' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => submitEmergency()}
                className="min-h-[60px] rounded-2xl bg-[#ba1a1a] text-white text-[18px] font-bold shadow-md hover:bg-[#a01414] transition-all active:scale-98 flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw size={22} />
                {isThai ? 'ลองอีกครั้ง' : 'Try Again'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── STATE B: Max Fan 100% Booster Overlay ── */}
      {currentMode === 'booster' && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex flex-col items-center justify-center p-4 sm:p-6 animate-fadeIn">
          <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto bg-white rounded-3xl p-5 sm:p-10 flex flex-col items-center text-center shadow-2xl border-2 border-[#004ac6]/30">
            <div className="flex items-center justify-center gap-2.5 sm:gap-3 text-[#2563eb] mb-4">
              <Fan size={28} className="animate-spin text-[#004ac6] shrink-0 sm:w-9 sm:h-9" />
              <span className="text-[18px] sm:text-[24px] font-bold text-[#131b2e]">
                {isThai ? 'พัดลมกล่องตรวจวัดทำงาน 100%' : 'Sensor-box fans at 100%'}
              </span>
            </div>
            {/* Safety scope: this system alerts only. It has no connection to the factory's booth fan. */}
            <p className="w-full mb-2 px-4 py-3 rounded-2xl bg-[#FF7E00]/10 text-[#7a3a00] text-[13px] sm:text-[15px] font-semibold leading-snug">
              {isThai
                ? 'ระบบนี้สั่งได้เฉพาะพัดลมในกล่องตรวจวัด ไม่ได้เปิดหรือเร่งพัดลมตู้พ่นสี หากค่าสูง ให้ตรวจพัดลมตู้ด้วยตนเองหรือออกจากพื้นที่'
                : 'This only drives the sensor-box fans. It does not start or speed up the spray-booth fan. If readings are high, check the booth fan yourself or leave the area.'}
            </p>

            {/* Radial Progress & Countdown */}
            <div className="relative w-52 h-52 sm:w-64 sm:h-64 flex items-center justify-center my-3 sm:my-4">
              <svg className="w-full h-full -rotate-90 transform" viewBox="0 0 200 200">
                <circle
                  className="text-[#eaedff]"
                  cx="100"
                  cy="100"
                  fill="none"
                  r="82"
                  stroke="currentColor"
                  strokeWidth="14"
                />
                <circle
                  className="text-[#004ac6]"
                  cx="100"
                  cy="100"
                  fill="none"
                  r="82"
                  stroke="currentColor"
                  strokeDasharray="515.22"
                  strokeDashoffset={Math.max(0, 515.22 - (fanCountdown / 300) * 515.22)}
                  strokeLinecap="round"
                  strokeWidth="14"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[15px] sm:text-[18px] font-semibold text-[#505f76]">
                  {isThai ? 'เหลือเวลา' : 'Time Remaining'}
                </span>
                <span className="text-[40px] sm:text-[52px] leading-tight font-bold text-[#131b2e] tracking-tight mt-1 tabular-nums">
                  {formatTime(fanCountdown)}
                </span>
                <span className="text-[14px] sm:text-[16px] text-[#004ac6] font-bold mt-1">
                  {isThai ? 'พัดลมกล่องตรวจวัด 100%' : 'Sensor-Box Fans 100%'}
                </span>
              </div>
            </div>

            <p className="text-[14px] sm:text-[16px] text-[#505f76] mb-6 sm:mb-8">
              {isThai
                ? 'สั่งงานเฉพาะพัดลม 2 ตัวในกล่อง BOX-001 (ไม่ได้ควบคุมพัดลมตู้พ่นสีโรงงาน)'
                : 'Drives BOX-001 internal fans only (does not control factory booth blower)'}
            </p>

            <button
              type="button"
              onClick={stopFanBooster}
              className="min-h-[58px] sm:min-h-[72px] w-full rounded-2xl bg-[#004ac6] text-white text-[20px] sm:text-[26px] font-bold flex items-center justify-center gap-3 shadow-lg hover:bg-[#003ea8] transition-all active:scale-98 cursor-pointer"
            >
              <StopCircle size={26} className="sm:w-8 sm:h-8" />
              {isThai ? 'หยุดการทำงาน' : 'Stop'}
            </button>
          </div>
        </div>
      )}

      {/* ── STATE C: Maintenance Checklist Modal ── */}
      {currentMode === 'maintenance' && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex flex-col items-center justify-center p-4 sm:p-6 animate-fadeIn">
          <div className="w-full max-w-3xl bg-white rounded-3xl p-5 sm:p-8 shadow-2xl flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#e2e8f0] mb-4 sm:mb-5">
              <div className="min-w-0">
                <h2 className="text-[20px] sm:text-[28px] font-bold text-[#131b2e] leading-tight">
                  {isThai ? 'บันทึกงานซ่อมบำรุงประจำวัน' : 'Daily Maintenance Log'}
                </h2>
                <p className="text-[13px] sm:text-[16px] text-[#505f76] mt-0.5">
                  {isThai ? 'แตะเลือกเพื่อตรวจสอบรายการ' : 'Touch items to check off'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCurrentMode('normal')}
                className="w-10 h-10 sm:w-12 sm:h-12 shrink-0 rounded-full bg-[#eaedff] text-[#505f76] flex items-center justify-center hover:text-[#131b2e] cursor-pointer"
              >
                <X size={24} className="sm:w-7 sm:h-7" />
              </button>
            </div>

            {/* 5 Big Touchscreen Checklist Rows */}
            <div className="flex flex-col gap-3 overflow-y-auto pr-1 my-2 flex-grow">
              {checklist.map((item) => (
                <label
                  key={item.id}
                  className="flex items-start sm:items-center gap-3 sm:gap-5 p-3.5 sm:p-4 rounded-2xl border-2 border-[#e2e8f0] bg-white hover:bg-[#f2f3ff] cursor-pointer transition-all active:scale-99"
                >
                  <input
                    type="checkbox"
                    checked={item.checked}
                    onChange={() => toggleChecklistItem(item.id)}
                    className="w-6 h-6 sm:w-8 sm:h-8 mt-0.5 sm:mt-0 shrink-0 rounded text-[#004ac6] focus:ring-[#004ac6] accent-[#004ac6] cursor-pointer"
                  />
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 flex-grow min-w-0">
                    <span className="text-[15px] sm:text-[20px] font-bold text-[#131b2e] leading-snug">
                      {isThai ? item.textTh : item.textEn}
                    </span>
                    <span className="text-[12px] sm:text-[14px] text-[#505f76] font-medium shrink-0">
                      {isThai ? item.subTh : item.subEn}
                    </span>
                  </div>
                </label>
              ))}
            </div>

            {/* Bottom Action Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-5 pt-4 sm:pt-5 border-t border-[#e2e8f0] mt-3">
              <button
                type="button"
                onClick={() => setCurrentMode('normal')}
                className="min-h-[52px] sm:min-h-[64px] rounded-2xl bg-[#eaedff] text-[#131b2e] text-[18px] sm:text-[22px] font-bold flex items-center justify-center active:scale-98 cursor-pointer"
              >
                {isThai ? 'ยกเลิก' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={saveMaintenanceChecklist}
                className="min-h-[52px] sm:min-h-[64px] rounded-2xl bg-[#004ac6] text-white text-[18px] sm:text-[22px] font-bold flex items-center justify-center gap-2 shadow-md active:scale-98 hover:bg-[#003ea8] cursor-pointer"
              >
                <Save size={22} className="sm:w-[26px] sm:h-[26px]" />
                {isThai ? 'บันทึกข้อมูล' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Interactive Feedback Toast Notification ── */}
      {toastMessage && (
        <div className="fixed bottom-6 sm:bottom-8 left-1/2 -translate-x-1/2 max-w-[calc(100vw-2rem)] bg-[#131b2e]/90 backdrop-blur-md text-white px-4 sm:px-6 py-3 sm:py-3.5 rounded-2xl shadow-2xl flex items-center gap-3 z-50 animate-in fade-in slide-in-from-bottom-4 duration-200">
          {toastMessage.type === 'error' ? (
            <AlertOctagon size={20} className="text-[#ef4444] shrink-0" />
          ) : (
            <Check size={20} className="text-[#00CC66] shrink-0" />
          )}
          <span className="text-[16px] font-bold">{toastMessage.text}</span>
        </div>
      )}
    </div>
  );
}
