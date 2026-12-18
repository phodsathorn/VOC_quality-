import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Play, Square, ChevronDown, ChevronUp, Check, Download,
  Tag, FlaskConical, AlertTriangle, Activity, Table2, Wrench,
  Sliders, User, Edit3, Thermometer, Fan, RotateCcw, Crosshair,
  BellOff, Sparkles
} from 'lucide-react';
import apiClient from '../services/apiClient';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useLive } from '../context/LiveContext';
import {
  saveBaseline,
  mqAdcToVaout,
  mqVaoutToRs,
  MQ_BOARD_RL_OHMS,
  MQ_EFFECTIVE_RL_OHMS,
  micsMvToRs,
  micsMvToRsR0,
} from '../utils/ppmConverter';
import { evaluatePurgeReadiness } from '../utils/purgeReadiness';
import ExperimentPaperTables from './ExperimentPaperTables';
import ModelTrainingCard from '../components/ModelTrainingCard';

function adcToVout(adc) {
  return mqAdcToVaout(adc);
}

function voutToResistance(vout, channelKey) {
  return Math.round(mqVaoutToRs(vout, channelKey));
}

export default function DataCollection() {
  const { user } = useAuth();
  const { t, lang } = useLanguage();
  const { liveData: liveTelemetry } = useLive();
  const liveTelemetryRef = useRef(liveTelemetry);
  liveTelemetryRef.current = liveTelemetry;
  const isThai = lang === 'TH';
  const defaultOperatorName = user?.full_name || user?.username || 'Operator';

  // Progressive disclosure accordions (all collapsed by default for a calm primary view)
  const [showFanControls, setShowFanControls] = useState(false);
  const [showSensorDatasheet, setShowSensorDatasheet] = useState(false);
  const [showPaperTables, setShowPaperTables] = useState(false);

  const [compound, setCompound] = useState(() => {
    try { return JSON.parse(localStorage.getItem('voc_exp_form_v1'))?.compound || 'Ambient'; } catch { return 'Ambient'; }
  });
  const [compoundDropdownOpen, setCompoundDropdownOpen] = useState(false);
  const [compoundFiltering, setCompoundFiltering] = useState(false);
  const [concentration, setConcentration] = useState(() => {
    try { return JSON.parse(localStorage.getItem('voc_exp_form_v1'))?.concentration || '50'; } catch { return '50'; }
  });
  const [sampleId, setSampleId] = useState(() => {
    try { return JSON.parse(localStorage.getItem('voc_exp_form_v1'))?.sampleId || 'SMP-2026-0842'; } catch { return 'SMP-2026-0842'; }
  });
  const [operator, setOperator] = useState(() => {
    try {
      const savedOp = JSON.parse(localStorage.getItem('voc_exp_form_v1'))?.operator;
      if (savedOp && savedOp !== 'E. Mitchell') return savedOp;
    } catch { /* ignore */ }
    return defaultOperatorName;
  });
  const [note, setNote] = useState(() => {
    try { return JSON.parse(localStorage.getItem('voc_exp_form_v1'))?.note || ''; } catch { return ''; }
  });
  const [isSampling, setIsSampling] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [timerSeconds, setTimerSeconds] = useState(0);
  const timerRef = useRef(null);

  // ─── Automated 4-Stage VOC Test Protocol State ───
  const [autoPreset, setAutoPreset] = useState('quick'); // 'quick' (3 min) | 'standard' (10 min)
  const [autoDurations, setAutoDurations] = useState({ s1: 20, s2: 60, s3: 60, s4: 40 });
  const [smartPurge, setSmartPurge] = useState(true); // Closed-loop purge back to pre-run baseline
  const [smartPurgeTargetPct, setSmartPurgeTargetPct] = useState(85);
  const [smartPurgeMaxSec, setSmartPurgeMaxSec] = useState(360);
  const [requireAiClean, setRequireAiClean] = useState(false); // Optional AI Clean Air >= 80% confirmation
  const [showAutoConfig, setShowAutoConfig] = useState(false);
  const [autoTest, setAutoTest] = useState(null); // { stageIdx: 0..3, remaining: number, total: number, label: string, purgeStatus?: object }
  const autoAbortRef = useRef(false);
  const autoSkipPurgeRef = useRef(false);
  const autoSessionIdRef = useRef(null);

  const [activeTab, setActiveTab] = useState('live'); // 'live' | 'past'
  const [toastMsg, setToastMsg] = useState(null);
  const [toastIsError, setToastIsError] = useState(false);

  // ─── Live Telemetry & 3-Fan State (GPIO 25, GPIO 26, GPIO 4) ───
  const [transientHistory, setTransientHistory] = useState([]);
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

  // Save experiment form inputs automatically on change
  useEffect(() => {
    try {
      localStorage.setItem(
        'voc_exp_form_v1',
        JSON.stringify({ compound, concentration, sampleId, operator, note })
      );
    } catch { /* ignore */ }
  }, [compound, concentration, sampleId, operator, note]);

  // ─── Baseline R0 & Peak Tracking for 12-Page Lab Record Sheet ───
  const [baselineData, setBaselineData] = useState(() => {
    try {
      const saved = localStorage.getItem('voc_lab_r0_baseline');
      if (saved) return JSON.parse(saved);
    } catch { /* ignore */ }
    return {
      mq3: 380,
      mq135: 420,
      mq2: 350,
      mq8: 310,
      mics_co: 1120,
      no2: 185,
      nh3: 980,
      tvoc: 18,
      eco2: 412,
      pm25: 8,
      pm10: 11,
      temp: 25.0,
      rh: 55.0,
      capturedAt: null,
    };
  });

  const [peakData, setPeakData] = useState(() => {
    try {
      const saved = localStorage.getItem('voc_exp_peaks_v1');
      if (saved) return JSON.parse(saved);
    } catch { /* ignore */ }
    return {
      mq3: 0,
      mq135: 0,
      mq2: 0,
      mq8: 0,
      mics_co_min: null,
      no2_max: 0,
      nh3_min: null,
      tvoc: 0,
      eco2: 0,
      pm25: 0,
      pm10: 0,
      t0Timestamp: null,
      t90Seconds: {},
    };
  });

  useEffect(() => {
    try {
      localStorage.setItem('voc_exp_peaks_v1', JSON.stringify(peakData));
    } catch { /* ignore */ }
  }, [peakData]);

  const compounds = [
    { id: 'Powder_Dust', labelEn: '1. Powder Coating Dust (0.5 g)', labelTh: '1. ผงสีฝุ่น (Powder Dust — 0.5 กรัม)' },
    { id: 'Alcohol', labelEn: '2. Alcohol 70% (0.3 ml / ~6 drops)', labelTh: '2. แอลกอฮอล์ 70% (0.3 ml / ~6 หยด)' },
    { id: 'Thinner', labelEn: '3. Industrial Thinner (0.15 ml / ~3 drops)', labelTh: '3. ทินเนอร์ผสมสี (0.15 ml / ~3 หยด)' },
    { id: 'Ammonia', labelEn: '4. Diluted Ammonia 10% (0.15 ml / ~3 drops)', labelTh: '4. แอมโมเนียเจือจาง 10% (0.15 ml / ~3 หยด)' },
    { id: 'Mix_Dust_Thinner', labelEn: 'Mix 1: Powder Dust 0.5g + Thinner 0.1ml', labelTh: 'สารผสม 1: สีฝุ่น 0.5g + ทินเนอร์ 0.1 ml' },
    { id: 'Mix_Thinner_Alcohol', labelEn: 'Mix 2: Thinner 0.1ml + Alcohol 0.2ml', labelTh: 'สารผสม 2: ทินเนอร์ 0.1 ml + แอลกอฮอล์ 0.2 ml' },
    { id: 'Ambient', labelEn: 'Clean Ambient Air (R0 Baseline)', labelTh: 'อากาศสะอาดบริสุทธิ์ (วัดค่าเริ่มต้น R0)' },
  ];

  const [pastSessions, setPastSessions] = useState([]);

  function showToast(msg, isErr = false) {
    setToastIsError(isErr);
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  }

  // ─── Sync Live Telemetry & 3-Fan State from LiveContext ───
  useEffect(() => {
    if (!liveTelemetry) return;
    const d = liveTelemetry;
    const msSinceManualToggle = Date.now() - lastManualFanChangeRef.current;
    if (d.fans && msSinceManualToggle > 15000 && d.fans.updated_at) {
      setFans((prev) => {
        const nextFanState = {
          fan1: Boolean(d.fans.fan1),
          fan2: Boolean(d.fans.fan2),
          fan3: Boolean(d.fans.fan3),
          active_low: d.fans.active_low !== undefined ? Boolean(d.fans.active_low) : (prev.active_low ?? true),
          preset: d.fans.preset || 'CUSTOM',
        };
        try {
          localStorage.setItem('voc_exp_fans_v1', JSON.stringify(nextFanState));
        } catch { /* ignore */ }
        return nextFanState;
      });
    }

    const env = d.environment || {};
    const sen = d.sensors || {};
    setPeakData((prev) => {
      const next = { ...prev };
      if (sen.mq3 != null && sen.mq3 > next.mq3) next.mq3 = sen.mq3;
      if (sen.mq135 != null && sen.mq135 > next.mq135) next.mq135 = sen.mq135;
      if (sen.mq2 != null && sen.mq2 > next.mq2) next.mq2 = sen.mq2;
      if (sen.mq8 != null && sen.mq8 > next.mq8) next.mq8 = sen.mq8;
      if (sen.mics_co != null && sen.mics_co > 0) {
        next.mics_co_min = next.mics_co_min == null ? sen.mics_co : Math.min(next.mics_co_min, sen.mics_co);
      }
      if (sen.no2 != null && sen.no2 > next.no2_max) next.no2_max = sen.no2;
      if (sen.nh3 != null && sen.nh3 > 0) {
        next.nh3_min = next.nh3_min == null ? sen.nh3 : Math.min(next.nh3_min, sen.nh3);
      }
      if (env.tvoc != null && env.tvoc > next.tvoc) next.tvoc = env.tvoc;
      if (env.eco2 != null && env.eco2 > next.eco2) next.eco2 = env.eco2;
      if (env.pm25 != null && env.pm25 > next.pm25) next.pm25 = env.pm25;
      if (env.pm10 != null && env.pm10 > next.pm10) next.pm10 = env.pm10;
      return next;
    });

    const calcRatio = (val, base) => {
      if (val == null || !base || base <= 0) return 1.0;
      const rNow = voutToResistance(adcToVout(val));
      const rBase = voutToResistance(adcToVout(base));
      return rBase > 0 && rNow > 0 ? Number((rNow / rBase).toFixed(3)) : 1.0;
    };
    setTransientHistory((prev) => [
      ...prev.slice(-59),
      {
        mq3: calcRatio(sen.mq3, baselineData.mq3 || 380),
        mq2: calcRatio(sen.mq2, baselineData.mq2 || 380),
        mq135: calcRatio(sen.mq135, baselineData.mq135 || 380),
        mq8: calcRatio(sen.mq8, baselineData.mq8 || 380),
        mics_co: sen.mics_co != null ? Number((sen.mics_co / 450).toFixed(3)) : 1.0,
        no2: sen.no2 != null ? Number((sen.no2 / 450).toFixed(3)) : 1.0,
      },
    ]);
  }, [liveTelemetry, baselineData]);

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

  // ─── Capture Clean Air Baseline (R0) for Table 1 ───
  function handleCaptureBaseline() {
    const env = liveTelemetry?.environment || {};
    const sen = liveTelemetry?.sensors || {};
    const newBase = {
      mq3: sen.mq3 ?? baselineData.mq3 ?? 380,
      mq135: sen.mq135 ?? baselineData.mq135 ?? 420,
      mq2: sen.mq2 ?? baselineData.mq2 ?? 350,
      mq8: sen.mq8 ?? baselineData.mq8 ?? 310,
      mics_co: sen.mics_co ?? baselineData.mics_co ?? 1120,
      no2: sen.no2 ?? baselineData.no2 ?? 185,
      nh3: sen.nh3 ?? baselineData.nh3 ?? 980,
      tvoc: env.tvoc != null ? env.tvoc : 18,
      eco2: env.eco2 != null ? env.eco2 : 412,
      pm25: env.pm25 != null ? env.pm25 : 8,
      pm10: env.pm10 != null ? env.pm10 : 11,
      temp: env.temp != null ? env.temp : 25.0,
      rh: env.rh != null ? env.rh : 55.0,
      capturedAt: new Date().toLocaleTimeString(),
    };
    setBaselineData(newBase);
    saveBaseline(newBase);
    try {
      localStorage.setItem('voc_lab_r0_baseline', JSON.stringify(newBase));
    } catch { /* ignore */ }
    showToast(isThai ? 'บันทึกค่าอากาศสะอาดอ้างอิง (R0 Baseline) ลงตารางที่ 1 แล้ว ✓' : 'Captured Clean Air R0 Baseline ✓');
    return newBase;
  }

  // ─── Reset Peak & Start t0 Timer for Table 2 ───
  function handleResetPeaks() {
    const env = liveTelemetry?.environment || {};
    const sen = liveTelemetry?.sensors || {};
    setPeakData({
      mq3: sen.mq3 || 0,
      mq135: sen.mq135 || 0,
      mq2: sen.mq2 || 0,
      mq8: sen.mq8 || 0,
      mics_co_min: sen.mics_co || null,
      no2_max: sen.no2 || 0,
      nh3_min: sen.nh3 || null,
      tvoc: env.tvoc || 0,
      eco2: env.eco2 || 0,
      pm25: env.pm25 || 0,
      pm10: env.pm10 || 0,
      t0Timestamp: Date.now(),
      t90Seconds: {},
    });
    setTimerSeconds(0);
    showToast(isThai ? 'รีเซ็ตค่าพีคและเริ่มจับเวลา t0 สำหรับรอบการทดลองใหม่แล้ว ✓' : 'Reset peak values & started t0 timer ✓');
  }

  // Live timer for active sampling (counts continuously without silently wrapping at 180s)
  useEffect(() => {
    if (isSampling) {
      timerRef.current = setInterval(() => {
        setTimerSeconds((prev) => prev + 1);
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isSampling]);

  // Cancel any running auto-protocol if component unmounts
  useEffect(() => {
    return () => {
      autoAbortRef.current = true;
    };
  }, []);

  const formatTimer = (totalSec) => {
    const s = Math.max(0, Math.floor(Number(totalSec) || 0));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };

  function selectAutoPreset(presetKey) {
    setAutoPreset(presetKey);
    if (presetKey === 'standard') {
      setAutoDurations({ s1: 60, s2: 180, s3: 180, s4: 180 });
    } else {
      setAutoDurations({ s1: 20, s2: 60, s3: 60, s4: 40 });
    }
  }

  async function setExperimentAlertMute(muted, durationSec = 1200, reason = 'Auto-Test Protocol') {
    try {
      await apiClient.post('/api/experiment/alert-mute', {
        box_id: 'BOX-001',
        muted,
        duration_sec: durationSec,
        reason,
      });
    } catch {
      // Best-effort: backend also auto-mutes during active training sessions
    }
  }

  async function abortAutoProtocol() {
    autoAbortRef.current = true;
    autoSkipPurgeRef.current = false;
    const openSid = autoSessionIdRef.current || activeSessionId;
    autoSessionIdRef.current = null;
    setAutoTest(null);
    if (openSid) {
      try {
        await apiClient.patch(`/api/training/sessions/${openSid}/end`, {});
      } catch { /* ignore */ }
      setActiveSessionId(null);
      setIsSampling(false);
      await loadSessions();
    }
    await handleSetThreeFans(false, false, false, 'STAGE1_BASELINE_OFF');
    await setExperimentAlertMute(false, 0, 'Auto-Test Aborted');
    showToast(
      lang === 'TH'
        ? 'ยกเลิกการทดสอบอัตโนมัติ ปิดบันทึก ปิดพัดลม และคืนระบบแจ้งเตือนแล้ว'
        : 'Auto-test aborted, recording stopped, fans OFF, alerts restored',
      true
    );
  }

  async function startAutoProtocol() {
    const cleanCompound = String(compound || '').trim();
    if (!cleanCompound) {
      showToast(
        lang === 'TH' ? 'กรุณาระบุชื่อสารเคมีก่อนเริ่มทดสอบอัตโนมัติ' : 'Please enter or select a chemical compound first',
        true
      );
      return;
    }
    if (isSampling || autoTest) return;

    autoAbortRef.current = false;
    autoSkipPurgeRef.current = false;
    autoSessionIdRef.current = null;

    const stages = [
      {
        idx: 0,
        sec: Math.max(5, Number(autoDurations.s1) || 20),
        titleTh: '1. วัดอากาศสะอาดก่อนเริ่ม (Baseline เป้าหมายของรอบนี้)',
        titleEn: '1. Pre-Run Clean-Air Baseline (Target for Purge)',
      },
      {
        idx: 1,
        sec: Math.max(5, Number(autoDurations.s2) || 60),
        titleTh: '2. ดูดสารเข้า Chamber 2 + บันทึกค่า (เปิดพัดลมห้องวางสาร + พัดลมดูดเข้า)',
        titleEn: '2. Push-Pull Exposure + Recording (Sample + Intake ON)',
      },
      {
        idx: 2,
        sec: Math.max(5, Number(autoDurations.s3) || 60),
        titleTh: '3. แช่สารให้นิ่ง + บันทึกค่า (ปิดพัดลมทั้งหมด)',
        titleEn: '3. Static Equilibrium Hold + Recording (All Fans OFF)',
      },
      {
        idx: 3,
        sec: smartPurge ? Math.max(30, Number(smartPurgeMaxSec) || 360) : Math.max(5, Number(autoDurations.s4) || 40),
        titleTh: smartPurge
          ? `4. ระบายอากาศอัตโนมัติจนสะอาด ≥ ${smartPurgeTargetPct}% เทียบอากาศก่อนเริ่ม`
          : '4. ระบายอากาศทิ้ง 100% (เปิดพัดลมทั้ง 3 ตัว)',
        titleEn: smartPurge
          ? `4. Smart Purge until Clean ≥ ${smartPurgeTargetPct}% vs Pre-Run Baseline`
          : '4. Purge Exhaust 100% (All 3 Fans ON)',
      },
    ];

    const waitStage = async (stage) => {
      for (let rem = stage.sec; rem > 0; rem -= 1) {
        if (autoAbortRef.current) return false;
        setAutoTest({
          stageIdx: stage.idx,
          remaining: rem,
          total: stage.sec,
          label: lang === 'TH' ? stage.titleTh : stage.titleEn,
        });
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      return !autoAbortRef.current;
    };

    try {
      // Mute all Alerts / LINE OA / Email for the entire experiment + smart purge window
      const totalMuteBudget = Math.max(
        600,
        stages[0].sec + stages[1].sec + stages[2].sec + stages[3].sec + 120
      );
      await setExperimentAlertMute(true, totalMuteBudget, `Auto-Test: ${cleanCompound}`);

      // Stage 1: Baseline (All OFF) -> Reset peaks -> Capture Pre-Run Clean Air R0 as Purge Target
      await handleSetThreeFans(false, false, false, 'STAGE1_BASELINE_OFF');
      handleResetPeaks();
      if (!(await waitStage(stages[0]))) return;
      const preRunBaseline = handleCaptureBaseline();

      // Stage 2: Push-Pull Exposure (Chamber 1 Fan + Chamber 2 Intake Fan ON) + Start DB Recording Session
      await handleSetThreeFans(true, false, true, 'STAGE2_EXPOSURE_PUSH_PULL');
      const parsedConc = parseFloat(concentration);
      const targetPpmValue = Number.isFinite(parsedConc) ? parsedConc : 50;
      const customSampleTag =
        sampleId && !/^SMP-(\d+|2026-0842)$/.test(sampleId.trim()) ? `[${sampleId.trim()}] ` : '';
      const combinedNote = `${customSampleTag}[AUTO-4STAGE] ${(note || '').trim()}`.trim();
      const created = await apiClient.post('/api/training/sessions', {
        box_id: 'BOX-001',
        label: cleanCompound.toUpperCase(),
        note: combinedNote,
        target_ppm: targetPpmValue,
        operator: (operator || defaultOperatorName || '').trim() || undefined,
      });
      const createdId = created?.id ?? null;
      autoSessionIdRef.current = createdId;
      setActiveSessionId(createdId);
      setSampleId(createdId ? `SMP-${createdId}` : `SMP-${Date.now().toString().slice(-4)}`);
      setTimerSeconds(0);
      setIsSampling(true);

      if (!(await waitStage(stages[1]))) return;

      // Stage 3: Static Equilibrium Hold (All Fans OFF) — vapor settles steadily on MOS heaters while recording continues
      await handleSetThreeFans(false, false, false, 'STAGE3_STATIC_HOLD_OFF');
      if (!(await waitStage(stages[2]))) return;

      // Stage 4: Stop DB Recording FIRST (keep dataset pure!), then Purge Exhaust (All 3 ON)
      if (autoSessionIdRef.current) {
        await apiClient.patch(`/api/training/sessions/${autoSessionIdRef.current}/end`, {});
        autoSessionIdRef.current = null;
      }
      setActiveSessionId(null);
      setIsSampling(false);
      await loadSessions();

      await handleSetThreeFans(true, true, true, 'STAGE4_PURGE_ALL');
      let purgeResult = { reachedClean: true, cleanlinessPct: 100, elapsedSec: stages[3].sec };

      if (smartPurge) {
        const minFlushSec = 15;
        const holdCleanSec = 10;
        const maxSec = stages[3].sec;
        let consecutiveClean = 0;
        let reachedClean = false;
        let lastEval = evaluatePurgeReadiness(liveTelemetryRef.current, preRunBaseline, {
          targetCleanPct: smartPurgeTargetPct,
          requireAiClean,
          aiMinConfidence: 80,
        });

        for (let elapsed = 0; elapsed < maxSec; elapsed += 1) {
          if (autoAbortRef.current) return;
          if (autoSkipPurgeRef.current) {
            reachedClean = lastEval.isReady;
            break;
          }
          lastEval = evaluatePurgeReadiness(liveTelemetryRef.current, preRunBaseline, {
            targetCleanPct: smartPurgeTargetPct,
            requireAiClean,
            aiMinConfidence: 80,
          });
          if (elapsed >= minFlushSec && lastEval.isReady) {
            consecutiveClean += 1;
          } else {
            consecutiveClean = 0;
          }
          setAutoTest({
            stageIdx: 3,
            remaining: maxSec - elapsed,
            total: maxSec,
            label: lang === 'TH' ? stages[3].titleTh : stages[3].titleEn,
            purgeStatus: {
              ...lastEval,
              elapsedSec: elapsed,
              targetPct: smartPurgeTargetPct,
              consecutiveClean,
              holdCleanSec,
            },
          });
          if (consecutiveClean >= holdCleanSec) {
            reachedClean = true;
            purgeResult = { reachedClean: true, cleanlinessPct: lastEval.cleanlinessPct, elapsedSec: elapsed };
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        if (!reachedClean) {
          purgeResult = { reachedClean: false, cleanlinessPct: lastEval.cleanlinessPct, elapsedSec: maxSec };
        }
      } else if (!(await waitStage(stages[3]))) {
        return;
      }

      // Finish: All 3 Fans OFF cleanly + restore live Alerts / LINE OA / Email
      await handleSetThreeFans(false, false, false, 'STAGE1_BASELINE_OFF');
      await setExperimentAlertMute(false, 0, 'Auto-Test Completed');
      setAutoTest(null);
      if (smartPurge && !purgeResult.reachedClean) {
        showToast(
          lang === 'TH'
            ? `⚠️ บันทึก "${cleanCompound}" เสร็จแล้ว แต่ครบเวลาระบายสูงสุด (${purgeResult.cleanlinessPct}% / เป้า ${smartPurgeTargetPct}%) — แนะนำเปิดฝาช่วยระบายก่อนเริ่มรอบถัดไป`
            : `⚠️ "${cleanCompound}" saved, but max purge time reached (${purgeResult.cleanlinessPct}% / target ${smartPurgeTargetPct}%) — open lid to vent before next run`,
          true
        );
      } else {
        showToast(
          lang === 'TH'
            ? `✅ ทดสอบสาร "${cleanCompound}" เสร็จสมบูรณ์! ห้องเซนเซอร์สะอาด ${purgeResult.cleanlinessPct}% พร้อมเริ่มรอบถัดไป และคืนระบบแจ้งเตือนแล้ว`
            : `✅ "${cleanCompound}" complete! Chamber ${purgeResult.cleanlinessPct}% clean — ready for next run (alerts restored).`
        );
      }
    } catch (err) {
      if (autoSessionIdRef.current) {
        try {
          await apiClient.patch(`/api/training/sessions/${autoSessionIdRef.current}/end`, {});
        } catch { /* ignore */ }
        autoSessionIdRef.current = null;
      }
      setActiveSessionId(null);
      setIsSampling(false);
      setAutoTest(null);
      await handleSetThreeFans(false, false, false, 'STAGE1_BASELINE_OFF');
      await setExperimentAlertMute(false, 0, 'Auto-Test Error');
      showToast(
        err?.message || (lang === 'TH' ? 'เกิดข้อผิดพลาดระหว่างทดสอบอัตโนมัติ' : 'Auto-test protocol failed'),
        true
      );
    }
  }

  // Load real past sessions from backend if available
  const loadSessions = useCallback(async () => {
    try {
      const list = await apiClient.get('/api/training/sessions');
      if (Array.isArray(list)) {
        const mapped = list.map((s) => {
          const isSuspect = String(s.quality_flag || 'OK').toUpperCase() === 'SUSPECT';
          const upperLabel = String(s.label || 'UNKNOWN').toUpperCase();
          return {
            id: `SMP-${s.id}`,
            dbId: s.id,
            compound: upperLabel,
            compoundTh: upperLabel,
            quality: isSuspect ? 'Suspect' : 'OK',
            isSuspect,
            operator: s.operator || '—',
            profile: 'P-Standard',
          };
        });
        setPastSessions(mapped);
      }
    } catch (err) {
      console.warn('Training sessions load notice:', err);
    }
  }, []);

  useEffect(() => {
    loadSessions();
    // Restore active recording session from backend on mount so page refresh never leaves a zombie open session
    let cancelled = false;
    apiClient.get('/api/active-session?box_id=BOX-001')
      .then((res) => {
        if (!cancelled && res?.active && res?.session_id) {
          setActiveSessionId(res.session_id);
          setSampleId(`SMP-${res.session_id}`);
          setIsSampling(true);
        }
      })
      .catch(() => { /* ignore */ });
    return () => { cancelled = true; };
  }, [loadSessions]);

  async function toggleSampling() {
    const nextState = !isSampling;

    if (nextState) {
      const cleanCompound = String(compound || '').trim();
      if (!cleanCompound) {
        showToast(
          lang === 'TH' ? 'กรุณาระบุชื่อสารเคมีก่อนเริ่มเก็บตัวอย่าง' : 'Please enter or select a chemical compound first',
          true
        );
        return;
      }
      setTimerSeconds(0);
      const parsedConc = parseFloat(concentration);
      const targetPpmValue = Number.isFinite(parsedConc) ? parsedConc : 50;
      const customSampleTag =
        sampleId && !/^SMP-(\d+|2026-0842)$/.test(sampleId.trim()) ? `[${sampleId.trim()}] ` : '';
      const combinedNote = `${customSampleTag}${(note || '').trim()}`.trim() || undefined;
      try {
        const created = await apiClient.post('/api/training/sessions', {
          box_id: 'BOX-001',
          label: cleanCompound.toUpperCase(),
          note: combinedNote,
          target_ppm: targetPpmValue,
          operator: (operator || defaultOperatorName || '').trim() || undefined,
        });
        const createdId = created?.id ?? null;
        setActiveSessionId(createdId);
        setSampleId(createdId ? `SMP-${createdId}` : `SMP-${Date.now().toString().slice(-4)}`);
        setIsSampling(true);
        showToast(lang === 'TH' ? 'เริ่มกระบวนการบันทึกข้อมูลตัวอย่างแล้ว...' : 'Started data acquisition session...');
      } catch (err) {
        showToast(err.message || (lang === 'TH' ? 'เริ่มบันทึกข้อมูลไม่สำเร็จ' : 'Failed to start session'), true);
      }
    } else {
      try {
        if (activeSessionId) {
          await apiClient.patch(`/api/training/sessions/${activeSessionId}/end`, {});
        }
        setIsSampling(false);
        const finishedId = activeSessionId;
        setActiveSessionId(null);
        showToast(lang === 'TH' ? 'สิ้นสุดการเก็บตัวอย่างและบันทึกข้อมูลแล้ว ✓' : 'Acquisition stopped and sample saved ✓');
        if (finishedId) {
          await loadSessions();
        } else {
          const newSession = {
            id: sampleId,
            dbId: null,
            compound,
            compoundTh: compound,
            quality: 'OK',
            isSuspect: false,
            profile: 'P-Standard',
          };
          setPastSessions((prev) => [newSession, ...prev]);
        }
      } catch (err) {
        showToast(err.message || (lang === 'TH' ? 'หยุดบันทึกข้อมูลไม่สำเร็จ' : 'Failed to stop session'), true);
      }
    }
  }

  async function handleRelabel(id) {
    const target = pastSessions.find((s) => s.id === id);
    if (!target) return;
    const newCompound = prompt(lang === 'TH' ? 'ระบุชื่อสารเคมีใหม่:' : 'Enter new chemical compound:', target.compound);
    if (!newCompound || !newCompound.trim()) return;
    const trimmed = newCompound.trim().toUpperCase();
    try {
      if (target.dbId) {
        await apiClient.patch(`/api/training/sessions/${target.dbId}`, { label: trimmed });
      }
      setPastSessions((prev) =>
        prev.map((s) => (s.id === id ? { ...s, compound: trimmed, compoundTh: trimmed } : s))
      );
      showToast(lang === 'TH' ? 'อัปเดตป้ายชื่อตัวอย่างแล้ว ✓' : 'Sample relabeled successfully ✓');
    } catch (err) {
      showToast(err.message || (lang === 'TH' ? 'อัปเดตป้ายชื่อไม่สำเร็จ' : 'Failed to relabel session'), true);
    }
  }

  async function handleDelete(id) {
    const target = pastSessions.find((s) => s.id === id);
    try {
      if (target?.dbId) {
        await apiClient.delete(`/api/training/sessions/${target.dbId}`);
      }
      setPastSessions((prev) => prev.filter((s) => s.id !== id));
      showToast(lang === 'TH' ? 'ลบข้อมูลตัวอย่างแล้ว' : 'Sample deleted');
    } catch (err) {
      showToast(err.message || (lang === 'TH' ? 'ลบข้อมูลตัวอย่างไม่สำเร็จ' : 'Failed to delete session'), true);
    }
  }

  async function handleFlag(id) {
    const target = pastSessions.find((s) => s.id === id);
    if (!target) return;
    const nextSuspect = !target.isSuspect;
    try {
      if (target.dbId) {
        await apiClient.patch(`/api/training/sessions/${target.dbId}/flag`, {
          is_suspect: nextSuspect,
          quality_flag: nextSuspect ? 'SUSPECT' : 'OK',
        });
      }
      setPastSessions((prev) =>
        prev.map((s) =>
          s.id === id
            ? { ...s, quality: nextSuspect ? 'Suspect' : 'OK', isSuspect: nextSuspect }
            : s
        )
      );
      showToast(lang === 'TH' ? 'อัปเดตสถานะคุณภาพแล้ว ✓' : 'Sample quality flag updated ✓');
    } catch (err) {
      showToast(err.message || (lang === 'TH' ? 'อัปเดตสถานะคุณภาพไม่สำเร็จ' : 'Failed to update quality flag'), true);
    }
  }

  function handleExportCsv() {
    const csvContent =
      'data:text/csv;charset=utf-8,' +
      'Sample_ID,Compound,Quality,Profile\n' +
      pastSessions.map((s) => `${s.id},${s.compound},${s.quality},${s.profile}`).join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', 'past_acquisition_runs.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast(lang === 'TH' ? 'ส่งออกไฟล์ CSV สำเร็จแล้ว ✓' : 'Exported CSV successfully ✓');
  }

  const liveEnv = liveTelemetry?.environment || {};
  const liveSen = liveTelemetry?.sensors || {};
  const isBoxOnline = liveTelemetry?.is_online ?? false;
  const curTemp = liveEnv.temp != null ? liveEnv.temp.toFixed(1) : '25.0';
  const curRh = liveEnv.rh != null ? liveEnv.rh.toFixed(0) : '55';
  const curPm25 = liveEnv.pm25 != null && liveEnv.pm25 >= 0 ? Math.round(liveEnv.pm25) : 0;
  const curPm10 = liveEnv.pm10 != null && liveEnv.pm10 >= 0 ? Math.round(liveEnv.pm10) : Math.round(curPm25 * 1.25);
  const curTvoc = liveEnv.tvoc != null ? Math.round(liveEnv.tvoc) : 0;
  const curEco2 = liveEnv.eco2 != null ? Math.round(liveEnv.eco2) : 400;

  // คำนวณค่าความต้านทานสดสำหรับเซนเซอร์ MQ ทั้ง 4 ตัวตามสูตรในใบงาน
  const mqRows = [
    { key: 'mq3', name: '1. MQ-3 (Alcohol)', cleanRatio: 60.0 },
    { key: 'mq135', name: '2. MQ-135 (NH₃/VOC)', cleanRatio: 3.6 },
    { key: 'mq2', name: '3. MQ-2 (Combustibles)', cleanRatio: 9.83 },
    { key: 'mq8', name: '4. MQ-8 (Hydrogen)', cleanRatio: 70.0 },
  ].map((m) => {
    const rawAdc = liveSen[m.key] != null ? liveSen[m.key] : baselineData[m.key];
    const baseAdc = baselineData[m.key] || 380;
    const peakAdc = Math.max(peakData[m.key] || 0, rawAdc || 0);
    const vout = adcToVout(rawAdc);
    const voutBase = adcToVout(baseAdc);
    const voutPeak = adcToVout(peakAdc);
    const rClean = voutToResistance(voutBase, m.key);
    const r0 = rClean > 0 ? Math.round(rClean / m.cleanRatio) : 0;
    const rsNow = voutToResistance(vout, m.key);
    const rsPeak = voutToResistance(voutPeak, m.key);
    const rsOverRclean = rClean > 0 && rsPeak > 0 ? (rsPeak / rClean).toFixed(2) : '1.00';
    const rsOverR0 = r0 > 0 && rsPeak > 0 ? (rsPeak / r0).toFixed(2) : m.cleanRatio.toFixed(1);
    const driftPct = baseAdc > 0 ? Math.abs(((rawAdc - baseAdc) / baseAdc) * 100) : 0;
    const gatePassed = driftPct <= 5.0;
    return {
      ...m,
      rawAdc,
      baseAdc,
      peakAdc,
      vout: vout.toFixed(2),
      voutBase: voutBase.toFixed(2),
      rClean,
      r0,
      rsNow,
      rsPeak,
      rsOverRclean,
      rsOverR0,
      driftPct: driftPct.toFixed(1),
      gatePassed,
    };
  });

  return (
    <div className="flex flex-col w-full gap-6 max-w-7xl mx-auto">
      {/* ── Breadcrumb & Header Bar matching Stitch AI ── */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div className="flex flex-col">
          <div className="flex items-center gap-1.5 text-[#505f76] text-[11px] font-semibold tracking-wider uppercase">
            <span className="text-[#004ac6]">{t('modelTraining', 'Model Training')}</span>
            <span className="text-[#c3c6d7]">/</span>
            <span>{t('sensorArrayAcquisition', 'Sensor Array Acquisition')}</span>
          </div>
          <h1 className="text-[20px] font-semibold text-[#131b2e] tracking-tight mt-1">
            {t('dataCollection', 'Data Collection')}
          </h1>
        </div>
        <div className="inline-flex items-center gap-2 self-start md:self-auto px-3.5 py-1.5 rounded-full bg-white shadow-xs border border-[#eaedff]">
          <span className={`w-2 h-2 rounded-full ${isBoxOnline ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`} />
          <span className="text-[11px] text-[#505f76] font-medium tracking-wider">
            {isThai
              ? `อุณหภูมิกล่อง ${curTemp}°C · ความชื้น ${curRh}% · PM2.5 ${curPm25} / PM10 ${curPm10} µg/m³`
              : `Chamber Temp ${curTemp}°C · RH ${curRh}% · PM2.5 ${curPm25} / PM10 ${curPm10} µg/m³`}
          </span>
        </div>
      </div>

      {/* ── Strict 2-Card Layout (Left ~1/3, Right ~2/3) matching Stitch ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT CARD: Acquisition Initiation (4 cols) */}
        <div className="lg:col-span-4 bg-white rounded-3xl p-6 sm:p-7 shadow-xs border border-[#eaedff] flex flex-col justify-between min-h-[520px]">
          <div>
            <div className="flex items-center justify-between pb-5 border-b border-[#f2f3ff]">
              <span className="text-[12px] uppercase tracking-widest text-[#505f76] font-semibold">
                {t('newSample', 'New Sample')}
              </span>
              <FlaskConical size={18} className="text-[#737686]" />
            </div>

            <form className="space-y-4 pt-5" onSubmit={(e) => e.preventDefault()}>
              {/* Field 1: Chemical Compound (Free-type + Preset Suggestions ComboBox) */}
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between items-center">
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76]" htmlFor="chem-select">
                    {t('chemicalCompound', 'Chemical Compound')}
                  </label>
                  <span className="text-[10px] text-[#004ac6] font-medium">
                    {lang === 'TH' ? 'พิมพ์เองหรือเลือกได้' : 'Type or pick'}
                  </span>
                </div>
                <div className="relative">
                  <input
                    id="chem-select"
                    type="text"
                    autoComplete="off"
                    value={compound}
                    onFocus={() => { setCompoundFiltering(false); setCompoundDropdownOpen(true); }}
                    onBlur={() => setTimeout(() => { setCompoundDropdownOpen(false); setCompoundFiltering(false); }, 150)}
                    onChange={(e) => {
                      setCompound(e.target.value);
                      setCompoundFiltering(true);
                      setCompoundDropdownOpen(true);
                    }}
                    placeholder={
                      lang === 'TH'
                        ? 'พิมพ์ชื่อสารเอง เช่น ETHANOL, ACETONE หรือเลือก...'
                        : 'Type any compound (e.g. ETHANOL, ACETONE) or pick...'
                    }
                    className="w-full bg-[#f2f3ff] text-[#131b2e] text-[14px] font-medium rounded-2xl px-4 py-3 pr-10 focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20"
                  />
                  <button
                    type="button"
                    aria-label={lang === 'TH' ? 'เปิดรายการสารแนะนำ' : 'Toggle compound suggestions'}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setCompoundFiltering(false);
                      setCompoundDropdownOpen((prev) => !prev);
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#505f76] hover:text-[#131b2e] cursor-pointer"
                  >
                    <ChevronDown
                      size={18}
                      className={`transition-transform ${compoundDropdownOpen ? 'rotate-180' : ''}`}
                    />
                  </button>
                  {compoundDropdownOpen && (() => {
                    const q = String(compound || '').trim().toLowerCase();
                    const presetIds = new Set(compounds.map((c) => c.id.toUpperCase()));
                    const pastCustom = Array.from(
                      new Set(
                        pastSessions
                          .map((s) => String(s.compound || '').trim())
                          .filter((lbl) => lbl && !presetIds.has(lbl.toUpperCase()))
                      )
                    ).map((lbl) => ({ id: lbl, labelEn: `${lbl} (Recent)`, labelTh: `${lbl} (เคยบันทึก)` }));
                    const allOptions = [...pastCustom, ...compounds];
                    const filtered = compoundFiltering && q
                      ? allOptions.filter(
                          (c) =>
                            c.id.toLowerCase().includes(q) ||
                            c.labelEn.toLowerCase().includes(q) ||
                            c.labelTh.toLowerCase().includes(q)
                        )
                      : allOptions;
                    const exactMatch = allOptions.some((c) => c.id.toLowerCase() === q);
                    return (
                      <div className="absolute left-0 right-0 mt-1.5 max-h-64 overflow-y-auto bg-white rounded-2xl border border-[#eaedff] shadow-lg py-1.5 z-30">
                        {q && !exactMatch && (
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setCompound(compound.trim());
                              setCompoundDropdownOpen(false);
                              setCompoundFiltering(false);
                            }}
                            className="w-full px-3.5 py-2 text-left text-[13px] leading-snug text-[#004ac6] font-semibold bg-[#f2f3ff]/60 hover:bg-[#eaedff] cursor-pointer flex items-start justify-between gap-2"
                          >
                            <span className="whitespace-normal break-words">
                              {lang === 'TH' ? `ใช้ชื่อสารใหม่: "${compound.trim()}"` : `Use custom: "${compound.trim()}"`}
                            </span>
                            <span className="text-[10px] uppercase tracking-wider shrink-0 mt-0.5">Custom</span>
                          </button>
                        )}
                        {filtered.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setCompound(c.id);
                              setCompoundDropdownOpen(false);
                              setCompoundFiltering(false);
                            }}
                            className={`w-full px-3.5 py-2 text-left text-[13px] leading-snug transition-colors cursor-pointer flex flex-col gap-0.5 ${
                              String(compound).toLowerCase() === c.id.toLowerCase()
                                ? 'bg-[#eaedff] text-[#004ac6] font-semibold'
                                : 'text-[#131b2e] hover:bg-[#f2f3ff]'
                            }`}
                          >
                            <span className="whitespace-normal break-words">{lang === 'TH' ? c.labelTh : c.labelEn}</span>
                            <span className="text-[11px] font-mono text-[#737686]">{c.id}</span>
                          </button>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Field 2: Concentration */}
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between items-center">
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76]" htmlFor="ppm-input">
                    {t('concentration', 'Concentration')}
                  </label>
                  <span className="text-[11px] text-[#004ac6] font-semibold">
                    {t('targetCalibrated', 'Target Calibrated')}
                  </span>
                </div>
                <div className="relative flex items-center">
                  <input
                    id="ppm-input"
                    type="number"
                    value={concentration}
                    onChange={(e) => setConcentration(e.target.value)}
                    className="w-full bg-[#f2f3ff] text-[#131b2e] text-[14px] font-medium rounded-2xl px-4 py-3 pr-14 focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 font-mono tabular-nums"
                  />
                  <span className="absolute right-4 text-[#505f76] pointer-events-none font-medium text-[12px]">
                    ppm
                  </span>
                </div>
              </div>

              {/* Field 3: Sample ID */}
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between items-center">
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76]" htmlFor="sample-id">
                    {t('sampleId', 'Sample ID')}
                  </label>
                  <span className="text-[10px] text-[#505f76] uppercase tracking-wider">
                    {lang === 'TH' ? 'แก้ไขได้ / อัตโนมัติ' : 'Editable / Auto'}
                  </span>
                </div>
                <div className="relative flex items-center">
                  <input
                    id="sample-id"
                    type="text"
                    value={sampleId}
                    onChange={(e) => setSampleId(e.target.value)}
                    placeholder="SMP-2026-0842"
                    className="w-full bg-[#f2f3ff] text-[#131b2e] text-[13px] font-mono tracking-wider rounded-2xl px-4 py-3 pr-10 focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20"
                  />
                  <Tag size={16} className="absolute right-4 text-[#505f76] pointer-events-none" />
                </div>
              </div>

              {/* Field 4: Operator */}
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76]" htmlFor="operator-input">
                  {t('operator', 'Operator')}
                </label>
                <div className="relative flex items-center">
                  <input
                    id="operator-input"
                    type="text"
                    value={operator}
                    onChange={(e) => setOperator(e.target.value)}
                    className="w-full bg-[#f2f3ff] text-[#131b2e] text-[14px] font-medium rounded-2xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20"
                  />
                  <User size={16} className="absolute right-4 text-[#505f76]" />
                </div>
              </div>

              {/* Field 5: Note */}
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76]" htmlFor="note-input">
                  {t('note', 'Note')}
                </label>
                <div className="relative flex items-center">
                  <input
                    id="note-input"
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={lang === 'TH' ? 'เช่น ตรวจสอบจุดฐานชุดผลิต #4' : 'e.g. Batch #4 baseline check'}
                    className="w-full bg-[#f2f3ff] text-[#131b2e] text-[14px] font-medium rounded-2xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20"
                  />
                  <Edit3 size={16} className="absolute right-4 text-[#505f76]" />
                </div>
              </div>

              <div className="pt-1 flex items-center gap-1.5 text-[11px] text-[#737686] font-medium">
                <Thermometer size={14} />
                <span>
                  {lang === 'TH'
                    ? `บันทึกอัตโนมัติ: ${liveEnv.temp != null ? `${curTemp}°C` : '—'} / ${liveEnv.rh != null ? `${curRh}%` : '—'}`
                    : `Auto-recorded: ${liveEnv.temp != null ? `${curTemp}°C` : '—'} / ${liveEnv.rh != null ? `${curRh}%` : '—'}`}
                </span>
              </div>
            </form>
          </div>

          {/* Action Buttons: Manual Sampling + Automated 4-Stage VOC Test Protocol */}
          <div className="pt-5 mt-4 flex flex-col gap-2.5">
            {autoTest ? (
              <div className="rounded-2xl border border-[#c3c6d7] bg-[#f2f3ff] p-3.5 flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#004ac6] flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#004ac6] animate-pulse" />
                    {lang === 'TH' ? `ขั้นตอนที่ ${autoTest.stageIdx + 1}/4` : `Stage ${autoTest.stageIdx + 1}/4`}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-semibold">
                      <BellOff size={10} />
                      {lang === 'TH' ? 'พักแจ้งเตือน' : 'Alerts Muted'}
                    </span>
                    <span className="font-mono text-[14px] font-bold text-[#131b2e] tabular-nums">
                      {formatTimer(autoTest.remaining)}
                    </span>
                  </div>
                </div>
                <div className="text-[12px] font-semibold text-[#131b2e] leading-snug">
                  {autoTest.label}
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {[0, 1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className={`h-1.5 rounded-full transition-all ${
                        idx < autoTest.stageIdx
                          ? 'bg-emerald-500'
                          : idx === autoTest.stageIdx
                            ? 'bg-[#004ac6] animate-pulse'
                            : 'bg-[#dae2fd]'
                      }`}
                    />
                  ))}
                </div>
                {autoTest.purgeStatus && (
                  <div className="rounded-xl bg-white border border-[#dae2fd] p-2.5 flex flex-col gap-1.5 text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#131b2e] flex items-center gap-1">
                        <Sparkles size={12} className="text-[#004ac6]" />
                        {lang === 'TH' ? 'ความสะอาดเทียบก่อนเริ่มรอบนี้' : 'Cleanliness vs Pre-Run'}
                      </span>
                      <span className={`font-mono font-bold ${autoTest.purgeStatus.isReady ? 'text-emerald-600' : 'text-[#004ac6]'}`}>
                        {autoTest.purgeStatus.cleanlinessPct}% / {autoTest.purgeStatus.targetPct}%
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-[#eaedff] overflow-hidden">
                      <div
                        className={`h-full transition-all duration-500 ${autoTest.purgeStatus.isReady ? 'bg-emerald-500' : 'bg-[#004ac6]'}`}
                        style={{ width: `${Math.min(100, Math.max(0, autoTest.purgeStatus.cleanlinessPct))}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[10.5px] text-[#505f76]">
                      {autoTest.purgeStatus.isReady ? (
                        <span className="text-emerald-700 font-semibold">
                          {lang === 'TH'
                            ? `สะอาดแล้ว! ยืนยันนิ่ง ${autoTest.purgeStatus.consecutiveClean}/${autoTest.purgeStatus.holdCleanSec} วิ`
                            : `Clean! Stabilizing ${autoTest.purgeStatus.consecutiveClean}/${autoTest.purgeStatus.holdCleanSec}s`}
                        </span>
                      ) : autoTest.purgeStatus.bottleneck ? (
                        <span>
                          {lang === 'TH'
                            ? `รอ ${autoTest.purgeStatus.bottleneck.label}: ${autoTest.purgeStatus.bottleneck.current} → เป้า ${autoTest.purgeStatus.bottleneck.target}`
                            : `Waiting ${autoTest.purgeStatus.bottleneck.label}: ${autoTest.purgeStatus.bottleneck.current} → ${autoTest.purgeStatus.bottleneck.target}`}
                        </span>
                      ) : null}
                      {autoTest.purgeStatus.requireAiClean && (
                        <span className={autoTest.purgeStatus.aiCleanOk ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-medium'}>
                          AI: {autoTest.purgeStatus.aiPrediction} ({autoTest.purgeStatus.aiConfidence}%)
                        </span>
                      )}
                    </div>
                  </div>
                )}
                <div className="flex gap-2">
                  {autoTest.stageIdx === 3 && (
                    <button
                      type="button"
                      onClick={() => { autoSkipPurgeRef.current = true; }}
                      className="flex-1 py-2 px-3 rounded-xl bg-white border border-[#c3c6d7] hover:bg-[#eaedff] text-[#131b2e] text-[12px] font-semibold transition-colors cursor-pointer"
                    >
                      {lang === 'TH' ? 'จบการระบายเลย' : 'Finish Purge'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={abortAutoProtocol}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-[#ba1a1a] hover:bg-[#93000a] text-white text-[13px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Square size={14} fill="currentColor" />
                    <span>{lang === 'TH' ? 'หยุดฉุกเฉิน / ยกเลิก' : 'Abort Auto-Test'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  disabled={isSampling}
                  onClick={startAutoProtocol}
                  className="w-full py-3.5 px-5 rounded-2xl bg-[#004ac6] hover:bg-[#003ea8] text-white font-semibold text-[14px] flex items-center justify-center gap-2 transition-all cursor-pointer shadow-xs active:scale-[0.99] disabled:opacity-50"
                >
                  <FlaskConical size={17} />
                  <span>
                    {lang === 'TH'
                      ? `ทดสอบสารอัตโนมัติ (${Math.round((autoDurations.s1 + autoDurations.s2 + autoDurations.s3 + autoDurations.s4) / 60)} นาที)`
                      : `Auto-Test Protocol (${Math.round((autoDurations.s1 + autoDurations.s2 + autoDurations.s3 + autoDurations.s4) / 60)} min)`}
                  </span>
                </button>

                {/* Compact Timing Preset Bar */}
                <div className="flex items-center justify-between gap-1.5 px-1">
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => selectAutoPreset('quick')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                        autoPreset === 'quick'
                          ? 'bg-[#eaedff] text-[#004ac6]'
                          : 'text-[#505f76] hover:bg-[#f2f3ff]'
                      }`}
                    >
                      {lang === 'TH' ? 'เร็ว 3 นาที' : 'Quick 3m'}
                    </button>
                    <button
                      type="button"
                      onClick={() => selectAutoPreset('standard')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                        autoPreset === 'standard'
                          ? 'bg-[#eaedff] text-[#004ac6]'
                          : 'text-[#505f76] hover:bg-[#f2f3ff]'
                      }`}
                    >
                      {lang === 'TH' ? 'มาตรฐาน 10 นาที' : 'Lab 10m'}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAutoConfig((v) => !v)}
                    className="text-[11px] font-medium text-[#505f76] hover:text-[#004ac6] cursor-pointer"
                  >
                    {showAutoConfig
                      ? (lang === 'TH' ? 'ซ่อนตั้งเวลา' : 'Hide timing')
                      : (lang === 'TH' ? 'ปรับเวลาแต่ละขั้น' : 'Custom timing')}
                  </button>
                </div>

                {showAutoConfig && (
                  <div className="flex flex-col gap-2.5 p-2.5 rounded-xl bg-[#f2f3ff] border border-[#eaedff] text-[11px]">
                    <div className="grid grid-cols-4 gap-1.5">
                      {[
                        { k: 's1', lbl: lang === 'TH' ? '1.ฐาน(วิ)' : '1.Base(s)' },
                        { k: 's2', lbl: lang === 'TH' ? '2.ดูด(วิ)' : '2.Exp(s)' },
                        { k: 's3', lbl: lang === 'TH' ? '3.แช่นิ่ง(วิ)' : '3.Hold(s)' },
                        { k: 's4', lbl: lang === 'TH' ? '4.ไล่(วิ)' : '4.Purge(s)' },
                      ].map((st) => (
                        <label key={st.k} className="flex flex-col gap-0.5 text-[#505f76] font-medium">
                          <span className="truncate">{st.lbl}</span>
                          <input
                            type="number"
                            min={5}
                            max={600}
                            disabled={st.k === 's4' && smartPurge}
                            value={st.k === 's4' && smartPurge ? smartPurgeMaxSec : autoDurations[st.k]}
                            onChange={(e) => {
                              setAutoPreset('custom');
                              setAutoDurations((prev) => ({
                                ...prev,
                                [st.k]: Math.max(5, Number(e.target.value) || 5),
                              }));
                            }}
                            className="w-full px-2 py-1 rounded-lg bg-white text-[#131b2e] font-mono text-[12px] border border-[#dae2fd] focus:outline-none focus:ring-1 focus:ring-[#004ac6] disabled:opacity-50"
                          />
                        </label>
                      ))}
                    </div>

                    <div className="flex flex-col gap-1.5 pt-1 border-t border-[#dae2fd]">
                      <label className="flex items-center justify-between gap-2 text-[#131b2e] font-semibold cursor-pointer">
                        <span className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={smartPurge}
                            onChange={(e) => setSmartPurge(e.target.checked)}
                            className="rounded border-[#c3c6d7] accent-[#004ac6]"
                          />
                          <span>
                            {lang === 'TH'
                              ? 'ระบายอัตโนมัติจนสะอาดเทียบอากาศก่อนเริ่มรอบนี้'
                              : 'Smart Purge back to pre-run clean air'}
                          </span>
                        </span>
                      </label>

                      {smartPurge && (
                        <div className="grid grid-cols-2 gap-2 pl-5">
                          <label className="flex flex-col gap-0.5 text-[#505f76]">
                            <span>{lang === 'TH' ? 'เป้าความสะอาด (%)' : 'Clean Target (%)'}</span>
                            <input
                              type="number"
                              min={70}
                              max={98}
                              value={smartPurgeTargetPct}
                              onChange={(e) => setSmartPurgeTargetPct(Math.min(98, Math.max(70, Number(e.target.value) || 85)))}
                              className="w-full px-2 py-1 rounded-lg bg-white text-[#131b2e] font-mono text-[12px] border border-[#dae2fd]"
                            />
                          </label>
                          <label className="flex flex-col gap-0.5 text-[#505f76]">
                            <span>{lang === 'TH' ? 'ระบายสูงสุด (วิ)' : 'Max Purge (s)'}</span>
                            <input
                              type="number"
                              min={60}
                              max={900}
                              value={smartPurgeMaxSec}
                              onChange={(e) => setSmartPurgeMaxSec(Math.min(900, Math.max(60, Number(e.target.value) || 360)))}
                              className="w-full px-2 py-1 rounded-lg bg-white text-[#131b2e] font-mono text-[12px] border border-[#dae2fd]"
                            />
                          </label>
                          <label className="col-span-2 flex items-center gap-1.5 text-[#505f76] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={requireAiClean}
                              onChange={(e) => setRequireAiClean(e.target.checked)}
                              className="rounded border-[#c3c6d7] accent-[#004ac6]"
                            />
                            <span>
                              {lang === 'TH'
                                ? 'รอยืนยันโมเดล AI ทำนายอากาศสะอาด ≥ 80% ร่วมด้วย'
                                : 'Also require AI Clean Air ≥ 80% confirmation'}
                            </span>
                          </label>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={toggleSampling}
                  className={`w-full py-2.5 px-5 rounded-2xl font-medium text-[13px] flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    isSampling
                      ? 'bg-[#ba1a1a] text-white hover:bg-[#93000a]'
                      : 'bg-[#f2f3ff] text-[#131b2e] hover:bg-[#eaedff] border border-[#dae2fd]'
                  }`}
                >
                  {isSampling ? (
                    <>
                      <Square size={15} fill="currentColor" />
                      <span className="font-semibold">
                        {t('stopSampling', 'Stop sampling')}
                      </span>
                    </>
                  ) : (
                    <>
                      <Play size={15} fill="currentColor" />
                      <span className="font-semibold">
                        {lang === 'TH' ? 'บันทึกแบบควบคุมเอง (Manual)' : 'Manual Sampling'}
                      </span>
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </div>

        {/* RIGHT CARD: Dynamic Sensor Response Telemetry (8 cols) */}
        <div className="lg:col-span-8 bg-white rounded-3xl p-6 sm:p-7 shadow-xs border border-[#eaedff] flex flex-col justify-between min-h-[520px]">
          <div>
            {/* Top Bar: Tabs & Active Profile */}
            <div className="flex items-center justify-between border-b border-[#eaedff] pb-3 mb-4">
              <div className="inline-flex p-1 rounded-2xl bg-[#f2f3ff] gap-1">
                <button
                  type="button"
                  onClick={() => setActiveTab('live')}
                  className={`px-3 py-1 rounded-xl text-[12px] font-medium transition-all cursor-pointer ${
                    activeTab === 'live'
                      ? 'bg-white text-[#004ac6] shadow-xs'
                      : 'text-[#505f76] hover:text-[#131b2e]'
                  }`}
                >
                  {t('live', 'Live')}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('past')}
                  className={`px-3 py-1 rounded-xl text-[12px] font-medium transition-all cursor-pointer ${
                    activeTab === 'past'
                      ? 'bg-white text-[#004ac6] shadow-xs'
                      : 'text-[#505f76] hover:text-[#131b2e]'
                  }`}
                >
                  {t('pastSessions', 'Past sessions')}
                </button>
              </div>

              <div className="text-[11px] text-[#505f76] font-medium hidden sm:flex items-center gap-1.5">
                <Sliders size={14} className="text-[#004ac6]" />
                <span>{t('activeProfile', 'Active Profile: Standard VOC Array')}</span>
              </div>
            </div>

            {/* TAB 1: LIVE matching Stitch 1:1 */}
            {activeTab === 'live' && (
              <div className="flex flex-col gap-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#004ac6]" />
                    <h2 className="text-[14px] font-semibold text-[#131b2e] tracking-tight">
                      {t('sensorResponse', 'Sensor response (Rs/R0)')}
                    </h2>
                  </div>
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#d0e1fb] text-[#0b1c30] text-[11px] font-semibold self-start sm:self-auto">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#004ac6] animate-ping" />
                    <span>{t('acquiringArrayTransient', 'Acquiring array transient')}</span>
                  </div>
                </div>

                {/* 3-Phase Stepper Tracker */}
                <div className="w-full pt-1">
                  <div className="grid grid-cols-3 gap-2 text-[12px] mb-2 font-medium">
                    {/* Phase 1: Completed */}
                    <div className="flex items-center gap-1.5 text-[#131b2e]">
                      <span className="w-4 h-4 rounded-full bg-[#e2e7ff] flex items-center justify-center text-[#004ac6] text-[10px] font-bold">
                        ✓
                      </span>
                      <span className="text-[#505f76]">
                        {t('baseline', 'Baseline')} <span className="font-mono text-[11px]">30s</span>
                      </span>
                    </div>
                    {/* Phase 2: Active */}
                    <div className="flex items-center justify-center gap-1.5 text-[#004ac6] font-semibold">
                      <span className="relative flex h-2 w-2">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#004ac6] opacity-75" />
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-[#004ac6]" />
                      </span>
                      <span>
                        {t('exposure', 'Exposure')} <span className="font-mono text-[11px]">60s</span>
                      </span>
                      <span className="hidden sm:inline-block px-1.5 py-0.2 rounded bg-[#dbe1ff] text-[#00174b] font-mono text-[10px]">
                        {timerSeconds}s
                      </span>
                    </div>
                    {/* Phase 3: Pending */}
                    <div className="flex items-center justify-end gap-1.5 text-[#737686]">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#c3c6d7]" />
                      <span>
                        {t('recovery', 'Recovery')} <span className="font-mono text-[11px]">90s</span>
                      </span>
                    </div>
                  </div>
                  {/* Progress bar */}
                  <div className="w-full h-1 bg-[#eaedff] rounded-full overflow-hidden flex">
                    <div className="h-full bg-[#004ac6]" style={{ width: '35.5%' }} />
                    <div className="h-full bg-[#004ac6]/30" style={{ width: '17.5%' }} />
                    <div className="h-full bg-transparent flex-1" />
                  </div>
                </div>

                {/* Multi-Channel Line Graph (SVG) matching Stitch */}
                <div className="relative w-full h-[260px] my-2 flex items-center">
                  <svg className="w-full h-full overflow-visible" preserveAspectRatio="none" viewBox="0 0 720 240">
                    <defs>
                      <linearGradient id="ch1-fade" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor="#2563EB" stopOpacity="0.12" />
                        <stop offset="100%" stopColor="#2563EB" stopOpacity="0.0" />
                      </linearGradient>
                    </defs>
                    <line stroke="#E2E8F0" strokeDasharray="3 3" strokeWidth="1.5" x1="120" x2="120" y1="10" y2="210" />
                    <line stroke="#E2E8F0" strokeDasharray="3 3" strokeWidth="1.5" x1="360" x2="360" y1="10" y2="210" />
                    <line stroke="#F1F5F9" strokeWidth="1" x1="45" x2="710" y1="30" y2="30" />
                    <line stroke="#F1F5F9" strokeWidth="1" x1="45" x2="710" y1="75" y2="75" />
                    <line stroke="#F1F5F9" strokeWidth="1" x1="45" x2="710" y1="120" y2="120" />
                    <line stroke="#F1F5F9" strokeWidth="1" x1="45" x2="710" y1="165" y2="165" />
                    <line stroke="#E2E8F0" strokeWidth="1" x1="45" x2="710" y1="210" y2="210" />
                    
                    {/* Y-axis labels */}
                    <text fill="#64748B" fontFamily="Inter" fontSize="11" textAnchor="end" x="35" y="34">2.4</text>
                    <text fill="#64748B" fontFamily="Inter" fontSize="11" textAnchor="end" x="35" y="79">2.0</text>
                    <text fill="#64748B" fontFamily="Inter" fontSize="11" textAnchor="end" x="35" y="124">1.6</text>
                    <text fill="#64748B" fontFamily="Inter" fontSize="11" textAnchor="end" x="35" y="169">1.2</text>
                    <text fill="#64748B" fontFamily="Inter" fontSize="11" textAnchor="end" x="35" y="214">0.8</text>
                    
                    {/* X-axis labels */}
                    <text fill="#64748B" fontFamily="Inter" fontSize="11" textAnchor="start" x="45" y="232">0s</text>
                    <text fill="#2563EB" fontFamily="Inter" fontSize="11" fontWeight="600" textAnchor="middle" x="120" y="232">
                      30s ({t('exposureStart', 'Exposure start')})
                    </text>
                    <text fill="#64748B" fontFamily="Inter" fontSize="11" textAnchor="middle" x="360" y="232">
                      90s ({t('purgeRecovery', 'Purge recovery')})
                    </text>
                    <text fill="#64748B" fontFamily="Inter" fontSize="11" textAnchor="end" x="700" y="232">180s</text>
                    
                    {/* Live Rs/R0 Curves from LiveContext transientHistory */}
                    {(() => {
                      if (transientHistory.length < 2) {
                        return (
                          <text fill="#64748B" fontFamily="Inter" fontSize="12" textAnchor="middle" x="377" y="120">
                            {lang === 'TH' ? 'กำลังรอข้อมูลสัญญาณสดจากเซ็นเซอร์...' : 'Waiting for live sensor transient samples...'}
                          </text>
                        );
                      }
                      const allVals = transientHistory.flatMap((pt) => [pt.mq3, pt.mq2, pt.mq135, pt.mq8, pt.mics_co, pt.no2]);
                      const minR = Math.min(0.8, ...allVals);
                      const maxR = Math.max(2.4, ...allVals);
                      const span = Math.max(0.4, maxR - minR);
                      const toX = (idx) => 45 + (idx / (transientHistory.length - 1)) * 665;
                      const toY = (val) => 210 - ((val - minR) / span) * 180;
                      const buildLivePath = (key) =>
                        transientHistory
                          .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${toX(idx).toFixed(1)} ${toY(pt[key]).toFixed(1)}`)
                          .join(' ');
                      const lastIdx = transientHistory.length - 1;
                      return (
                        <>
                          <path d={buildLivePath('mq3')} fill="none" stroke="#2563EB" strokeLinecap="round" strokeWidth="2.5" />
                          <path d={buildLivePath('mq2')} fill="none" stroke="#00CC66" strokeLinecap="round" strokeWidth="2" />
                          <path d={buildLivePath('mq135')} fill="none" stroke="#00C0FF" strokeLinecap="round" strokeWidth="2" />
                          <path d={buildLivePath('mq8')} fill="none" stroke="#FF7E00" strokeLinecap="round" strokeWidth="2" />
                          <path d={buildLivePath('mics_co')} fill="none" stroke="#8B5CF6" strokeLinecap="round" strokeWidth="2" />
                          <path d={buildLivePath('no2')} fill="none" stroke="#BA1A1A" strokeLinecap="round" strokeWidth="2" />
                          <line stroke="#2563EB" strokeDasharray="2 2" strokeWidth="1.5" x1={toX(lastIdx)} x2={toX(lastIdx)} y1="20" y2="210" />
                          <circle cx={toX(lastIdx)} cy={toY(transientHistory[lastIdx].mq3)} fill="#2563EB" r="4.5" stroke="#FFFFFF" strokeWidth="2" />
                        </>
                      );
                    })()}
                  </svg>
                </div>

                {/* Sensor Channels Legend matching Stitch */}
                <div className="pt-2 flex flex-wrap items-center justify-between gap-y-2 gap-x-4">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#2563EB]" />
                    <span className="text-[12px] font-semibold text-[#131b2e]">
                      MQ-3 <span className="text-[#505f76] font-normal">(Alcohol)</span>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#00CC66]" />
                    <span className="text-[12px] font-semibold text-[#131b2e]">
                      MQ-2 <span className="text-[#505f76] font-normal">(Combustibles)</span>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#00C0FF]" />
                    <span className="text-[12px] font-semibold text-[#131b2e]">
                      MQ-135 <span className="text-[#505f76] font-normal">(Fumes)</span>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#FF7E00]" />
                    <span className="text-[12px] font-semibold text-[#131b2e]">
                      MQ-8 <span className="text-[#505f76] font-normal">(H2)</span>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#8B5CF6]" />
                    <span className="text-[12px] font-semibold text-[#131b2e]">
                      MiCS-6814 <span className="text-[#505f76] font-normal">(CO)</span>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#BA1A1A]" />
                    <span className="text-[12px] font-semibold text-[#131b2e]">
                      MiCS-6814 <span className="text-[#505f76] font-normal">(NO2)</span>
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: PAST SESSIONS matching Stitch */}
            {activeTab === 'past' && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between pb-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold text-[#131b2e]">
                      {t('pastAcquisitionRuns', 'Past Acquisition Runs')}
                    </span>
                    <span className="text-[11px] text-[#505f76] font-mono">
                      ({pastSessions.length} {t('runsRecorded', 'runs recorded')})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-[#004ac6] hover:underline cursor-pointer"
                  >
                    <Download size={14} />
                    <span>{t('exportCsv', 'Export CSV')}</span>
                  </button>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-[#eaedff]">
                  <table className="w-full text-left text-[12px]">
                    <thead className="bg-[#f2f3ff] text-[#505f76] uppercase font-semibold text-[10px] tracking-wider">
                      <tr>
                        <th className="px-4 py-3 rounded-l-xl">{t('sampleId', 'Sample ID')}</th>
                        <th className="px-4 py-3">{t('compound', 'Compound')}</th>
                        <th className="px-4 py-3">{t('quality', 'Quality')}</th>
                        <th className="px-4 py-3">{t('profile', 'Profile')}</th>
                        <th className="px-4 py-3 text-right rounded-r-xl">{t('actions', 'Actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eaedff] text-[#131b2e]">
                      {pastSessions.map((run) => (
                        <tr key={run.id} className="hover:bg-[#f2f3ff]/60 transition-colors">
                          <td className="px-4 py-3 font-mono font-medium text-[#131b2e]">{run.id}</td>
                          <td className="px-4 py-3 font-medium">{lang === 'TH' ? run.compoundTh : run.compound}</td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                run.isSuspect
                                  ? 'bg-[#FF7E00]/15 text-[#c45a00]'
                                  : 'bg-[#00CC66]/15 text-[#008a44]'
                              }`}
                            >
                              {run.quality}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] bg-[#eaedff] font-mono text-[#505f76]">
                              {run.profile}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5 justify-end">
                              <button
                                type="button"
                                onClick={() => handleRelabel(run.id)}
                                className="px-2 py-0.5 rounded text-[11px] font-medium text-[#004ac6] hover:bg-[#eaedff] transition-colors cursor-pointer"
                              >
                                {t('relabel', 'Relabel')}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleFlag(run.id)}
                                className="px-2 py-0.5 rounded text-[11px] font-medium text-[#505f76] hover:bg-[#eaedff] transition-colors cursor-pointer"
                              >
                                {t('flag', 'Flag')}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(run.id)}
                                className="px-2 py-0.5 rounded text-[11px] font-medium text-[#ba1a1a] hover:bg-[#ba1a1a]/10 transition-colors cursor-pointer"
                              >
                                {t('delete', 'Delete')}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── One-Click AI Model Training & 4-Model Benchmark Card ── */}
      <ModelTrainingCard onToast={showToast} />

      {/* ── Advanced Hardware & Research Tools (Progressive Disclosure Accordions — Collapsed by Default) ── */}
      <div className="flex flex-col gap-3 pt-1">
        <div className="flex items-center gap-2 px-1">
          <Wrench size={15} className="text-[#505f76]" />
          <div>
            <h2 className="text-[14px] font-semibold text-[#131b2e]">
              {t('dcAdvancedSectionTitle', 'Hardware & Research Tools (Advanced)')}
            </h2>
            <p className="text-[11px] text-[#505f76]">
              {t(
                'dcAdvancedSectionSubtitle',
                'Expand when calibrating fans, checking raw R0 formulas, or exporting workbook tables'
              )}
            </p>
          </div>
        </div>

        {/* Accordion 1: 3-Fan Relay Controller */}
        <div className="bg-white rounded-3xl shadow-xs border border-[#eaedff] overflow-hidden">
          <button
            type="button"
            aria-expanded={showFanControls}
            onClick={() => setShowFanControls((prev) => !prev)}
            className="w-full px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-[#f8f9ff] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-xl bg-[#e2e7ff] flex items-center justify-center text-[#004ac6]">
                <Fan size={17} className={fans.fan1 || fans.fan2 || fans.fan3 ? 'animate-spin' : ''} />
              </div>
              <span className="text-[14px] font-semibold text-[#131b2e]">
                {t('dcAccordionFansTitle', '3-Fan Relay Controller')}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {[
                { label: isThai ? 'ห้องวางสาร' : 'Sample Ch.1', active: fans.fan1 },
                { label: isThai ? 'ดูดเข้าเซนเซอร์' : 'Sensor Intake', active: fans.fan3 },
                { label: isThai ? 'ระบายออก' : 'Exhaust Out', active: fans.fan2 },
              ].map((pill) => (
                <span
                  key={pill.label}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                    pill.active
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-[#f2f3ff] text-[#505f76] border-[#eaedff]'
                  }`}
                >
                  {pill.label}: {pill.active ? (isThai ? 'เปิด' : 'ON') : (isThai ? 'ปิด' : 'OFF')}
                </span>
              ))}
              {showFanControls ? (
                <ChevronUp size={18} className="text-[#505f76] ml-1" />
              ) : (
                <ChevronDown size={18} className="text-[#505f76] ml-1" />
              )}
            </div>
          </button>

          {showFanControls && (
            <div className="px-5 sm:px-6 pb-6 pt-2 border-t border-[#f2f3ff] flex flex-col gap-4">
              {/* 1-Click 4-Stage Lab Presets */}
              <div className="flex flex-wrap items-center gap-1.5 pt-2">
                <button
                  type="button"
                  disabled={isUpdatingFans}
                  onClick={() => handleSetThreeFans(false, false, false, 'STAGE1_BASELINE_OFF')}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition-all cursor-pointer ${
                    !fans.fan1 && !fans.fan2 && !fans.fan3
                      ? 'bg-[#004ac6] text-white border-[#004ac6]'
                      : 'bg-[#f2f3ff] text-[#131b2e] border-[#eaedff] hover:bg-[#eaedff]'
                  }`}
                >
                  {isThai ? '1. วัดอากาศสะอาด / แช่สารให้นิ่ง (ปิดทั้งหมด)' : '1. Baseline / Static Hold (All OFF)'}
                </button>
                <button
                  type="button"
                  disabled={isUpdatingFans}
                  onClick={() => handleSetThreeFans(true, false, true, 'STAGE2_EXPOSURE_PUSH_PULL')}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition-all cursor-pointer ${
                    fans.fan1 && !fans.fan2 && fans.fan3
                      ? 'bg-[#004ac6] text-white border-[#004ac6]'
                      : 'bg-[#f2f3ff] text-[#131b2e] border-[#eaedff] hover:bg-[#eaedff]'
                  }`}
                >
                  {isThai ? '2. ดูดสารเข้า Chamber 2 (ห้องวางสาร + ดูดเข้า)' : '2. Push-Pull Exposure (Sample + Intake)'}
                </button>
                <button
                  type="button"
                  disabled={isUpdatingFans}
                  onClick={() => handleSetThreeFans(true, true, true, 'STAGE4_PURGE_ALL')}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition-all cursor-pointer ${
                    fans.fan1 && fans.fan2 && fans.fan3
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                  }`}
                >
                  {isThai ? '3. ระบายอากาศทิ้ง 100% (เปิดทั้ง 3 ตัว)' : '3. Purge Exhaust (All 3 ON)'}
                </button>
                <button
                  type="button"
                  disabled={isUpdatingFans}
                  onClick={() => handleSetThreeFans(fans.fan1, fans.fan2, fans.fan3, 'TOGGLE_POLARITY', !fans.active_low)}
                  title={isThai ? 'สลับโหมดทริกรีเลย์ Active HIGH <-> Active LOW (ถ้ารีเลย์ทำงานสลับทิศ)' : 'Toggle Relay Trigger Active HIGH / Active LOW'}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border transition-all cursor-pointer ${
                    fans.active_low
                      ? 'bg-amber-50 text-amber-800 border-amber-300'
                      : 'bg-white text-[#505f76] border-[#c3c6d7] hover:bg-[#f2f3ff]'
                  }`}
                >
                  {isThai
                    ? `ทริกรีเลย์: ${fans.active_low ? 'Active LOW (0V=ติด)' : 'Active HIGH (3.3V=ติด)'}`
                    : `Relay: ${fans.active_low ? 'Active LOW' : 'Active HIGH'}`}
                </button>
              </div>

              {/* 3 Individual Fan Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {[
                  {
                    key: 'fan1',
                    pin: 'Chamber 1',
                    titleTh: 'พัดลมห้องวางสาร (Chamber 1)',
                    titleEn: 'Sample Chamber Fan (Ch.1)',
                    descTh: 'ดันไอสารเคมีจากห้องวางสาร (Chamber 1) เข้าสู่ท่อเชื่อม',
                    descEn: 'Pushes chemical vapor from Chamber 1 toward Chamber 2',
                    active: fans.fan1,
                  },
                  {
                    key: 'fan3',
                    pin: 'Chamber 2 · Intake',
                    titleTh: 'พัดลมดูดเข้าห้องเซนเซอร์ (Chamber 2)',
                    titleEn: 'Sensor Chamber Intake Fan (Ch.2)',
                    descTh: 'ดูดไอสารเคมีจากท่อเชื่อมเข้ามาในห้องเซนเซอร์ (ทำงานคู่กับห้องวางสาร)',
                    descEn: 'Pulls chemical vapor into Chamber 2 across the sensor array',
                    active: fans.fan3,
                  },
                  {
                    key: 'fan2',
                    pin: 'Chamber 2 · Exhaust',
                    titleTh: 'พัดลมเป่าออก / ระบายทิ้ง (Chamber 2)',
                    titleEn: 'Chamber 2 Exhaust / Purge Fan',
                    descTh: 'ดูดไล่ไอสารเคมีออกจากห้องเซนเซอร์ทิ้งไปภายนอก (Purge)',
                    descEn: 'Purges chemical vapor out of the sensor chamber to exhaust',
                    active: fans.fan2,
                  },
                ].map((item) => (
                  <div
                    key={item.key}
                    className={`p-4 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                      item.active
                        ? 'bg-emerald-50/60 border-emerald-200/90'
                        : 'bg-[#f8f9ff] border-[#eaedff]'
                    }`}
                  >
                    <div className="flex flex-col min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[13px] font-semibold text-[#131b2e] leading-snug">
                          {isThai ? item.titleTh : item.titleEn}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-white border border-[#e2e8f0] font-mono text-[10px] font-bold text-[#004ac6] shrink-0">
                          {item.pin}
                        </span>
                      </div>
                      <span className="text-[11px] text-[#505f76] mt-0.5 leading-snug">
                        {isThai ? item.descTh : item.descEn}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={isUpdatingFans}
                      onClick={() => {
                        if (item.key === 'fan1') handleSetThreeFans(!fans.fan1, fans.fan2, fans.fan3, 'MANUAL_FAN1');
                        else if (item.key === 'fan2') handleSetThreeFans(fans.fan1, !fans.fan2, fans.fan3, 'MANUAL_FAN2');
                        else handleSetThreeFans(fans.fan1, fans.fan2, !fans.fan3, 'MANUAL_FAN3');
                      }}
                      className={`px-3.5 py-2 rounded-xl text-[12px] font-semibold border transition-all flex items-center gap-1.5 shrink-0 cursor-pointer ${
                        item.active
                          ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${item.active ? 'bg-white animate-pulse' : 'bg-slate-400'}`} />
                      <span>{item.active ? (isThai ? 'เปิด (ON)' : 'ON') : (isThai ? 'ปิด (OFF)' : 'OFF')}</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Accordion 2: 8-Sensor Live Datasheet & R0 Calculator */}
        <div className="bg-white rounded-3xl shadow-xs border border-[#eaedff] overflow-hidden">
          <div className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 hover:bg-[#f8f9ff] transition-colors">
            <button
              type="button"
              aria-expanded={showSensorDatasheet}
              onClick={() => setShowSensorDatasheet((prev) => !prev)}
              className="flex items-center gap-3 text-left flex-1 min-w-0 cursor-pointer"
            >
              <div className="w-8 h-8 rounded-xl bg-[#e2e7ff] flex items-center justify-center text-[#004ac6] shrink-0">
                <Activity size={17} />
              </div>
              <div className="min-w-0">
                <span className="text-[14px] font-semibold text-[#131b2e] block truncate">
                  {t('dcAccordionSensorsTitle', '8-Sensor Live Datasheet & R0 Calculator')}
                </span>
                <span className="text-[11px] text-[#505f76]">
                  {baselineData.capturedAt
                    ? isThai
                      ? `จับค่า R0 ล่าสุดเมื่อ ${baselineData.capturedAt}`
                      : `R0 captured at ${baselineData.capturedAt}`
                    : t('dcR0NotCaptured', 'R0 not captured')}
                </span>
              </div>
            </button>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleCaptureBaseline()}
                className="px-3 py-1.5 rounded-xl bg-[#f2f3ff] text-[#004ac6] hover:bg-[#e2e7ff] border border-[#dbe1ff] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <Crosshair size={13} />
                <span>{t('dcQuickCaptureR0', 'Capture R0')}</span>
              </button>
              <button
                type="button"
                aria-expanded={showSensorDatasheet}
                onClick={() => setShowSensorDatasheet((prev) => !prev)}
                className="p-1 text-[#505f76] cursor-pointer"
              >
                {showSensorDatasheet ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
              </button>
            </div>
          </div>

          {showSensorDatasheet && (
            <div className="px-5 sm:px-6 pb-6 pt-4 border-t border-[#f2f3ff] flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-[#e2e7ff] text-[#004ac6] text-[11px] font-bold tracking-wider">
                    {isThai ? 'ใบงานบันทึกผลการทดลองสด' : 'Live Lab Datasheet'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCaptureBaseline()}
                    className="px-4 py-2 rounded-2xl bg-[#004ac6] text-white hover:bg-[#003ea8] text-[12px] font-semibold flex items-center gap-1.5 shadow-xs cursor-pointer transition-all"
                  >
                    <Crosshair size={15} />
                    <span>{isThai ? 'บันทึกค่า R0 ตารางที่ 1' : 'Capture R0 Baseline (Table 1)'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleResetPeaks()}
                    className="px-4 py-2 rounded-2xl bg-[#f2f3ff] text-[#131b2e] hover:bg-[#eaedff] border border-[#c3c6d7] text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer transition-all"
                  >
                    <RotateCcw size={15} />
                    <span>{isThai ? 'รีเซ็ตค่าพีค & เริ่มรอบใหม่ (t0)' : 'Reset Peaks & Start Run'}</span>
                  </button>
                </div>
              </div>

              {/* Table 1 & 2 Combined Live Readout for 4 MQ Sensors */}
              <div className="overflow-x-auto rounded-2xl border border-[#eaedff]">
                <table className="w-full text-left text-[12px] border-collapse">
                  <thead className="bg-[#f2f3ff] text-[#505f76] font-semibold text-[11px]">
                    <tr>
                      <th className="py-3 px-3.5">{isThai ? 'เซนเซอร์ (MQ 1–4)' : 'Sensor'}</th>
                      <th className="py-3 px-3">{isThai ? 'ADC ปัจจุบัน (counts)' : 'Current ADC'}</th>
                      <th className="py-3 px-3">{isThai ? 'แรงดัน Vout (V)' : 'Vout (V)'}</th>
                      <th className="py-3 px-3">{isThai ? 'R_clean (Ω)' : 'R_clean (Ω)'}</th>
                      <th className="py-3 px-3">{isThai ? 'Clean Ratio' : 'Clean Ratio'}</th>
                      <th className="py-3 px-3">{isThai ? 'ค่าอ้างอิง R0 (Ω)' : 'R0 (Ω)'}</th>
                      <th className="py-3 px-3">{isThai ? 'ค่าพีคสูงสุด (Peak ADC)' : 'Peak ADC'}</th>
                      <th className="py-3 px-3">{isThai ? 'Rs/R_clean (เทียบ=1.0)' : 'Rs/R_clean'}</th>
                      <th className="py-3 px-3">{isThai ? 'Rs/R0 (Datasheet)' : 'Rs/R0'}</th>
                      <th className="py-3 px-3.5 text-center">{isThai ? 'เกตคืนตัว ±5% (ตารางที่ 4)' : 'Baseline Gate ±5%'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eaedff] text-[#131b2e] font-mono">
                    {mqRows.map((row) => (
                      <tr key={row.key} className="hover:bg-[#f8f9ff]">
                        <td className="py-3 px-3.5 font-sans font-semibold text-[#004ac6]">{row.name}</td>
                        <td className="py-3 px-3 font-bold">{row.rawAdc}</td>
                        <td className="py-3 px-3">{row.vout} V</td>
                        <td className="py-3 px-3">{row.rClean.toLocaleString()} Ω</td>
                        <td className="py-3 px-3 text-[#505f76]">{row.cleanRatio}</td>
                        <td className="py-3 px-3 font-semibold">{row.r0.toLocaleString()} Ω</td>
                        <td className="py-3 px-3 font-bold text-[#ba1a1a]">{row.peakAdc}</td>
                        <td className="py-3 px-3 font-bold text-[#004ac6]">{row.rsOverRclean}</td>
                        <td className="py-3 px-3">{row.rsOverR0}</td>
                        <td className="py-3 px-3.5 text-center font-sans">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                              row.gatePassed
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {row.gatePassed
                              ? (isThai ? `ผ่าน (±${row.driftPct}%)` : `PASS (±${row.driftPct}%)`)
                              : (isThai ? `รอระบาย (±${row.driftPct}%)` : `PURGE (±${row.driftPct}%)`)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Sensors 5 to 8: MiCS-6814 (3 Channels), CCS811, PMS5003 (PM2.5 & PM10), DHT22 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Sensor 5: MiCS-6814 */}
                <div className="p-4 rounded-2xl bg-[#f8f9ff] border border-[#eaedff] flex flex-col justify-between gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-bold text-[#004ac6]">5. MiCS-6814 (ADS1115)</span>
                    <span className="text-[10px] font-mono text-[#505f76]">mV · Rs/R0 (R_in comp.)</span>
                  </div>
                  <div className="text-[12px] font-mono space-y-1 text-[#131b2e]">
                    {[
                      { label: 'NH₃', key: 'nh3', val: liveSen.nh3 ?? baselineData.nh3, v0: baselineData.nh3 },
                      { label: 'CO', key: 'mics_co', val: liveSen.mics_co ?? baselineData.mics_co, v0: baselineData.mics_co },
                      { label: 'NO₂', key: 'no2', val: liveSen.no2 ?? baselineData.no2, v0: baselineData.no2 },
                    ].map((ch) => {
                      const vdd = liveSen.mics_vdd || 3300;
                      const rsKohm = micsMvToRs(ch.val, ch.key, { vddMv: vdd });
                      const ratio = micsMvToRsR0(ch.val, ch.v0, ch.key, { vddMv: vdd });
                      return (
                        <div key={ch.key} className="flex justify-between gap-2">
                          <span>{ch.label}:</span>
                          <span>
                            <b>{ch.val} mV</b>
                            {rsKohm ? ` (${(rsKohm / 1000).toFixed(1)}kΩ` : ''}
                            {ratio ? `, Rs/R0=${ratio.toFixed(2)})` : rsKohm ? ')' : ` (V0:${ch.v0})`}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Sensor 6: CCS811 */}
                <div className="p-4 rounded-2xl bg-[#f8f9ff] border border-[#eaedff] flex flex-col justify-between gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-bold text-[#004ac6]">6. CCS811 (Digital I2C)</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                        curTvoc < 50 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {curTvoc < 50 ? (isThai ? 'เกต < 50 ผ่าน' : 'Gate < 50 OK') : (isThai ? 'เกิน 50 ppb' : '> 50 ppb')}
                    </span>
                  </div>
                  <div className="text-[12px] font-mono space-y-1 text-[#131b2e]">
                    <div className="flex justify-between">
                      <span>TVOC:</span>
                      <span>
                        <b>{curTvoc} ppb</b> (Peak: {Math.max(peakData.tvoc, curTvoc)})
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>eCO₂:</span>
                      <span>
                        <b>{curEco2} ppm</b> (Peak: {Math.max(peakData.eco2, curEco2)})
                      </span>
                    </div>
                  </div>
                </div>

                {/* Sensor 7: PMS5003 (PM2.5 & PM10) */}
                <div className="p-4 rounded-2xl bg-[#f8f9ff] border border-[#eaedff] flex flex-col justify-between gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-bold text-[#004ac6]">7. PMS5003 (Laser Dust)</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                        curPm25 < 15 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {curPm25 < 15 ? (isThai ? 'เกต < 15 ผ่าน' : 'Gate < 15 OK') : (isThai ? 'ฝุ่นยังค้าง' : '> 15 µg/m³')}
                    </span>
                  </div>
                  <div className="text-[12px] font-mono space-y-1 text-[#131b2e]">
                    <div className="flex justify-between">
                      <span>PM2.5:</span>
                      <span>
                        <b>{curPm25} µg/m³</b> (Peak: {Math.max(peakData.pm25, curPm25)})
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>PM10:</span>
                      <span>
                        <b>{curPm10} µg/m³</b> (Peak: {Math.max(peakData.pm10, curPm10)})
                      </span>
                    </div>
                  </div>
                </div>

                {/* Sensor 8: DHT22 */}
                <div className="p-4 rounded-2xl bg-[#f8f9ff] border border-[#eaedff] flex flex-col justify-between gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-bold text-[#004ac6]">8. DHT22 (Temp / RH)</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      {isThai ? 'นิ่ง' : 'Stable'}
                    </span>
                  </div>
                  <div className="text-[12px] font-mono space-y-1 text-[#131b2e]">
                    <div className="flex justify-between">
                      <span>{isThai ? 'อุณหภูมิ (T):' : 'Temp (T):'}</span>
                      <b>{curTemp} °C</b>
                    </div>
                    <div className="flex justify-between">
                      <span>{isThai ? 'ความชื้น (RH):' : 'Humidity (RH):'}</span>
                      <b>{curRh} %RH</b>
                    </div>
                  </div>
                </div>
              </div>

              {/* Page 12 Calculation Helper Box */}
              <div className="p-4 rounded-2xl bg-[#f2f3ff]/70 border border-[#eaedff] grid grid-cols-1 md:grid-cols-2 gap-4 text-[12px]">
                <div className="space-y-1">
                  <span className="font-semibold text-[#004ac6] block">
                    {isThai
                      ? `ตัวอย่างการคำนวณหน้า 12 — MQ-3 (RL_board=${(MQ_BOARD_RL_OHMS.mq3 / 1000).toFixed(2)}kΩ || 25kΩ → RL_eff=${Math.round(MQ_EFFECTIVE_RL_OHMS.mq3).toLocaleString()}Ω):`
                      : `Page 12 Calculation — MQ-3 (RL_board=${(MQ_BOARD_RL_OHMS.mq3 / 1000).toFixed(2)}kΩ || 25kΩ → RL_eff=${Math.round(MQ_EFFECTIVE_RL_OHMS.mq3).toLocaleString()}Ω):`}
                  </span>
                  <p className="font-mono text-[#131b2e]">
                    R0 = {mqRows[0].rClean.toLocaleString()} / 60.0 = <b>{mqRows[0].r0.toLocaleString()} Ω</b>
                  </p>
                  <p className="font-mono text-[#131b2e]">
                    Rs @ Peak = {Math.round(MQ_EFFECTIVE_RL_OHMS.mq3)} × (5.0 - {adcToVout(mqRows[0].peakAdc).toFixed(2)}) / {adcToVout(mqRows[0].peakAdc).toFixed(2)} = <b>{mqRows[0].rsPeak.toLocaleString()} Ω</b>
                  </p>
                  <p className="font-mono text-[#131b2e]">
                    Rs / R_clean = <b>{mqRows[0].rsOverRclean}</b> &nbsp;|&nbsp; Rs / R0 = <b>{mqRows[0].rsOverR0}</b>
                  </p>
                </div>
                <div className="space-y-1">
                  <span className="font-semibold text-[#004ac6] block">
                    {isThai
                      ? `ตัวอย่างการคำนวณหน้า 12 — MQ-135 (RL_board=${(MQ_BOARD_RL_OHMS.mq135 / 1000).toFixed(2)}kΩ || 25kΩ → RL_eff=${Math.round(MQ_EFFECTIVE_RL_OHMS.mq135).toLocaleString()}Ω):`
                      : `Page 12 Calculation — MQ-135 (RL_board=${(MQ_BOARD_RL_OHMS.mq135 / 1000).toFixed(2)}kΩ || 25kΩ → RL_eff=${Math.round(MQ_EFFECTIVE_RL_OHMS.mq135).toLocaleString()}Ω):`}
                  </span>
                  <p className="font-mono text-[#131b2e]">
                    R0 = {mqRows[1].rClean.toLocaleString()} / 3.6 = <b>{mqRows[1].r0.toLocaleString()} Ω</b>
                  </p>
                  <p className="font-mono text-[#131b2e]">
                    Rs @ Peak = {Math.round(MQ_EFFECTIVE_RL_OHMS.mq135)} × (5.0 - {adcToVout(mqRows[1].peakAdc).toFixed(2)}) / {adcToVout(mqRows[1].peakAdc).toFixed(2)} = <b>{mqRows[1].rsPeak.toLocaleString()} Ω</b>
                  </p>
                  <p className="font-mono text-[#131b2e]">
                    Rs / R_clean = <b>{mqRows[1].rsOverRclean}</b> &nbsp;|&nbsp; Rs / R0 = <b>{mqRows[1].rsOverR0}</b>
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Accordion 3: Paper & ML Research Workbook Tables */}
        <div className="bg-white rounded-3xl shadow-xs border border-[#eaedff] overflow-hidden">
          <button
            type="button"
            aria-expanded={showPaperTables}
            onClick={() => setShowPaperTables((prev) => !prev)}
            className="w-full px-5 sm:px-6 py-4 flex items-center justify-between gap-3 text-left hover:bg-[#f8f9ff] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-xl bg-[#e2e7ff] flex items-center justify-center text-[#004ac6]">
                <Table2 size={17} />
              </div>
              <span className="text-[14px] font-semibold text-[#131b2e]">
                {t('dcAccordionPaperTitle', 'Paper & ML Research Workbook Tables')}
              </span>
            </div>
            {showPaperTables ? (
              <ChevronUp size={18} className="text-[#505f76]" />
            ) : (
              <ChevronDown size={18} className="text-[#505f76]" />
            )}
          </button>

          {showPaperTables && (
            <div className="px-4 sm:px-6 pb-6 pt-3 border-t border-[#f2f3ff]">
              <ExperimentPaperTables
                isThai={isThai}
                baselineData={baselineData}
                mqRows={mqRows}
                liveEnv={liveEnv}
                liveSen={liveSen}
                peakData={peakData}
                fans={fans}
                onToast={showToast}
              />
            </div>
          )}
        </div>
      </div>

      {/* Toast Alert */}
      {toastMsg && (
        <div
          className={`fixed bottom-6 right-6 px-5 py-3 rounded-2xl shadow-xl flex items-center gap-2 text-[14px] z-50 ${
            toastIsError ? 'bg-rose-700 text-white' : 'bg-[#131b2e] text-white'
          }`}
        >
          {toastIsError ? <AlertTriangle size={18} /> : <Check size={18} className="text-[#00CC66]" />}
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
