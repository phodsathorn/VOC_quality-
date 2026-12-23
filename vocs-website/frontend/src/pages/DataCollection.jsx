import { useState, useEffect, useRef } from 'react';
import {
  ChevronDown, ChevronUp, Check, AlertTriangle, Table2, Wrench
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useLive } from '../context/LiveContext';
import { saveBaseline } from '../utils/ppmConverter';
import { normalizeSampleTag } from '../utils/sampleTag';
import { buildDosePayload, DEFAULT_CHAMBER_L, initialChamberL } from '../utils/experimentDose';
import ExperimentPaperTables from './ExperimentPaperTables';
import ModelTrainingCard from '../components/ModelTrainingCard';
import { adcToVout, voutToResistance } from './data-collection/resistance';
import useFanControl from './data-collection/useFanControl';
import useTrainingSessions from './data-collection/useTrainingSessions';
import useAutoTestProtocol from './data-collection/useAutoTestProtocol';
import AcquisitionCard from './data-collection/AcquisitionCard';
import TelemetryCard from './data-collection/TelemetryCard';
import FanRelayAccordion from './data-collection/FanRelayAccordion';
import SensorDatasheetAccordion from './data-collection/SensorDatasheetAccordion';

export default function DataCollection() {
  const { user } = useAuth();
  const { t, lang } = useLanguage();
  const { liveData: liveTelemetry } = useLive();
  const liveTelemetryRef = useRef(liveTelemetry);
  liveTelemetryRef.current = liveTelemetry;
  const isThai = lang === 'TH';
  const defaultOperatorName = user?.full_name || user?.username || 'Operator';
  const liveTempC = liveTelemetry?.environment?.temp;
  const currentTempC = typeof liveTempC === 'number' && liveTempC > -40 ? liveTempC : 25;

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
  // Liquid volume (ml) and chamber size (L) go to their own DB columns; never into the compound name.
  const [liquidMl, setLiquidMl] = useState(() => {
    try { return JSON.parse(localStorage.getItem('voc_exp_form_v1'))?.liquidMl ?? ''; } catch { return ''; }
  });
  const [chamberL, setChamberL] = useState(() => {
    try { return initialChamberL(JSON.parse(localStorage.getItem('voc_exp_form_v1'))); } catch { return DEFAULT_CHAMBER_L; }
  });
  const [sampleId, setSampleId] = useState(() => {
    // User's own run label (e.g. "pilot"). Never replaced by the DB session id.
    try { return normalizeSampleTag(JSON.parse(localStorage.getItem('voc_exp_form_v1'))?.sampleId); } catch { return ''; }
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

  const [activeTab, setActiveTab] = useState('live'); // 'live' | 'past'
  const [toastMsg, setToastMsg] = useState(null);
  const [toastIsError, setToastIsError] = useState(false);

  // ─── Live Telemetry & Fan State (GPIO 26, GPIO 4) ───
  const [transientHistory, setTransientHistory] = useState([]);
  const {
    fans,
    handleSetFans,
    isUpdatingFans,
    lastManualFanChangeRef,
    setFans,
  } = useFanControl({
    isThai,
    showToast,
  });

  // Save experiment form inputs automatically on change
  useEffect(() => {
    try {
      localStorage.setItem(
        'voc_exp_form_v1',
        JSON.stringify({ compound, concentration, liquidMl, chamberL, chamberDefault: DEFAULT_CHAMBER_L, sampleId, operator, note })
      );
    } catch { /* ignore */ }
  }, [compound, concentration, liquidMl, chamberL, sampleId, operator, note]);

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

  const dosePreview = buildDosePayload({ compound, concentration, liquidMl, chamberL, tempC: currentTempC });

  const compounds = [
    { id: 'Powder_Dust', labelEn: '1. Powder Coating Dust', labelTh: '1. ผงสีฝุ่น (Powder Dust)' },
    { id: 'Alcohol', labelEn: '2. Alcohol 70%', labelTh: '2. แอลกอฮอล์ 70%' },
    { id: 'Thinner', labelEn: '3. Industrial Thinner', labelTh: '3. ทินเนอร์ผสมสี' },
    { id: 'Ammonia', labelEn: '4. Diluted Ammonia 10%', labelTh: '4. แอมโมเนียเจือจาง 10%' },
    { id: 'Turpentine', labelEn: '5. Turpentine', labelTh: '5. น้ำมันสน' },
    { id: 'Mix_Dust_Thinner', labelEn: 'Mix 1: Powder Dust + Thinner', labelTh: 'สารผสม 1: สีฝุ่น + ทินเนอร์' },
    { id: 'Mix_Thinner_Alcohol', labelEn: 'Mix 2: Thinner + Alcohol', labelTh: 'สารผสม 2: ทินเนอร์ + แอลกอฮอล์' },
    { id: 'Ambient', labelEn: 'Clean Ambient Air (R0 Baseline)', labelTh: 'อากาศสะอาดบริสุทธิ์ (วัดค่าเริ่มต้น R0)' },
  ];

  const {
    handleDelete,
    handleExportCsv,
    handleFlag,
    handleRelabel,
    loadSessions,
    pastSessions,
    toggleSampling,
  } = useTrainingSessions({
    activeSessionId,
    chamberL,
    currentTempC,
    liquidMl,
    compound,
    concentration,
    defaultOperatorName,
    isSampling,
    lang,
    note,
    operator,
    sampleId,
    setActiveSessionId,
    setIsSampling,
    setSampleId,
    setTimerSeconds,
    showToast,
  });

  function showToast(msg, isErr = false) {
    setToastIsError(isErr);
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  }

  // ─── Sync Live Telemetry & Fan State from LiveContext ───
  useEffect(() => {
    if (!liveTelemetry) return;
    const d = liveTelemetry;
    const msSinceManualToggle = Date.now() - lastManualFanChangeRef.current;
    if (d.fans && msSinceManualToggle > 15000 && d.fans.updated_at) {
      setFans((prev) => {
        const nextFanState = {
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
        mics_co: sen.mics_co != null && baselineData.mics_co > 0
          ? Number((sen.mics_co / baselineData.mics_co).toFixed(3))
          : 1.0,
        no2: sen.no2 != null && baselineData.no2 > 0
          ? Number((sen.no2 / baselineData.no2).toFixed(3))
          : 1.0,
      },
    ]);
  }, [liveTelemetry, baselineData, setFans, lastManualFanChangeRef]);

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

  const formatTimer = (totalSec) => {
    const s = Math.max(0, Math.floor(Number(totalSec) || 0));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };

  const {
    abortAutoProtocol,
    autoDurations,
    autoPreset,
    autoSkipPurgeRef,
    autoTest,
    requireAiClean,
    selectAutoPreset,
    setAutoDurations,
    setAutoPreset,
    setRequireAiClean,
    setShowAutoConfig,
    setSmartPurge,
    setSmartPurgeMaxSec,
    setSmartPurgeTargetPct,
    showAutoConfig,
    smartPurge,
    smartPurgeMaxSec,
    smartPurgeTargetPct,
    startAutoProtocol,
  } = useAutoTestProtocol({
    activeSessionId,
    chamberL,
    currentTempC,
    liquidMl,
    compound,
    concentration,
    defaultOperatorName,
    handleCaptureBaseline,
    handleResetPeaks,
    handleSetFans,
    isSampling,
    lang,
    liveTelemetryRef,
    loadSessions,
    note,
    operator,
    sampleId,
    setActiveSessionId,
    setIsSampling,
    setTimerSeconds,
    showToast,
  });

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
        <AcquisitionCard
          chamberL={chamberL}
          dosePreview={dosePreview}
          liquidMl={liquidMl}
          setChamberL={setChamberL}
          setLiquidMl={setLiquidMl}
          abortAutoProtocol={abortAutoProtocol}
          activeSessionId={activeSessionId}
          autoDurations={autoDurations}
          autoPreset={autoPreset}
          autoSkipPurgeRef={autoSkipPurgeRef}
          autoTest={autoTest}
          compound={compound}
          compoundDropdownOpen={compoundDropdownOpen}
          compoundFiltering={compoundFiltering}
          compounds={compounds}
          concentration={concentration}
          curRh={curRh}
          curTemp={curTemp}
          formatTimer={formatTimer}
          isSampling={isSampling}
          lang={lang}
          liveEnv={liveEnv}
          note={note}
          operator={operator}
          pastSessions={pastSessions}
          requireAiClean={requireAiClean}
          sampleId={sampleId}
          selectAutoPreset={selectAutoPreset}
          setAutoDurations={setAutoDurations}
          setAutoPreset={setAutoPreset}
          setCompound={setCompound}
          setCompoundDropdownOpen={setCompoundDropdownOpen}
          setCompoundFiltering={setCompoundFiltering}
          setConcentration={setConcentration}
          setNote={setNote}
          setOperator={setOperator}
          setRequireAiClean={setRequireAiClean}
          setSampleId={setSampleId}
          setShowAutoConfig={setShowAutoConfig}
          setSmartPurge={setSmartPurge}
          setSmartPurgeMaxSec={setSmartPurgeMaxSec}
          setSmartPurgeTargetPct={setSmartPurgeTargetPct}
          showAutoConfig={showAutoConfig}
          smartPurge={smartPurge}
          smartPurgeMaxSec={smartPurgeMaxSec}
          smartPurgeTargetPct={smartPurgeTargetPct}
          startAutoProtocol={startAutoProtocol}
          t={t}
          toggleSampling={toggleSampling}
        />

        {/* RIGHT CARD: Dynamic Sensor Response Telemetry (8 cols) */}
        <TelemetryCard
          activeTab={activeTab}
          handleDelete={handleDelete}
          handleExportCsv={handleExportCsv}
          handleFlag={handleFlag}
          handleRelabel={handleRelabel}
          isSampling={isSampling}
          lang={lang}
          pastSessions={pastSessions}
          setActiveTab={setActiveTab}
          t={t}
          timerSeconds={timerSeconds}
          transientHistory={transientHistory}
        />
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

        {/* Accordion 1: 2-Fan Relay Controller */}
        <FanRelayAccordion
          fans={fans}
          handleSetFans={handleSetFans}
          isThai={isThai}
          isUpdatingFans={isUpdatingFans}
          setShowFanControls={setShowFanControls}
          showFanControls={showFanControls}
          t={t}
        />

        {/* Accordion 2: 8-Sensor Live Datasheet & R0 Calculator */}
        <SensorDatasheetAccordion
          baselineData={baselineData}
          curEco2={curEco2}
          curPm10={curPm10}
          curPm25={curPm25}
          curRh={curRh}
          curTemp={curTemp}
          curTvoc={curTvoc}
          handleCaptureBaseline={handleCaptureBaseline}
          handleResetPeaks={handleResetPeaks}
          isThai={isThai}
          liveSen={liveSen}
          mqRows={mqRows}
          peakData={peakData}
          setShowSensorDatasheet={setShowSensorDatasheet}
          showSensorDatasheet={showSensorDatasheet}
          t={t}
        />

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
