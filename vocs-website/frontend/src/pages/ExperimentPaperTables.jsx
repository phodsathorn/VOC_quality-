import { useState, useMemo, useEffect, useRef } from 'react';
import { Download, FileSpreadsheet, PlusCircle, Sparkles, CheckCircle2, Table as TableIcon, RotateCcw } from 'lucide-react';
import { API } from '../config';
import apiClient from '../services/apiClient';
import { mqAdcToVaout, mqAdcToRs } from '../utils/ppmConverter';
import { experimentStage } from '../utils/fanState';
import { refreshUnusedRunDoses, RUN_DOSES } from '../utils/experimentDose';
import { mergeFrames, mergeRuns, nextFrameId } from '../utils/experimentMerge';
import { loadErrorText } from '../utils/loadError';

function adcToVout(adc) {
  if (!adc || adc <= 0) return 0.01;
  return Number(mqAdcToVaout(adc).toFixed(3));
}

// Rs from the raw ADC value (Vout is rounded only for display, never before Rs).
function adcToRs(adc, channelOrLabel) {
  if (!adc || adc <= 0) return 0;
  return Number(mqAdcToRs(adc, channelOrLabel).toFixed(1));
}

const EMPTY_SINGLE_RUNS = [
  {
    runId: 'Run 1',
    substanceTh: 'สีฝุ่น (Powder Dust)',
    substanceEn: 'Powder Coating Dust',
    dose: RUN_DOSES['Run 1'].dose,
    doseEn: RUN_DOSES['Run 1'].doseEn,
    aiPred: '—',
    sensors: [
      { id: '1. MQ-3', base: null, peak: null, unit: 'ADC counts', t90: '-', t10: '-', cleanRatio: 60.0 },
      { id: '2. MQ-135', base: null, peak: null, unit: 'ADC counts', t90: '-', t10: '-', cleanRatio: 3.6 },
      { id: '3. MQ-2', base: null, peak: null, unit: 'ADC counts', t90: '-', t10: '-', cleanRatio: 9.83 },
      { id: '4. MQ-8', base: null, peak: null, unit: 'ADC counts', t90: '-', t10: '-', cleanRatio: 70.0 },
      { id: '5. MiCS-6814', base: null, peak: null, unit: 'mV', t90: '-', t10: '-', ratioStr: '-' },
      { id: '6. CCS811', base: null, peak: null, unit: 'ppb / ppm', t90: '-', t10: '-', ratioStr: '-' },
      { id: '7. PMS5003', base: null, peak: null, unit: 'µg/m³', t90: '-', t10: '-', ratioStr: '-' },
      { id: '8. DHT22', base: null, peak: null, unit: '°C / %RH', t90: '-', t10: '-', ratioStr: '-' },
    ],
  },
  {
    runId: 'Run 2',
    substanceTh: 'แอลกอฮอล์ (Alcohol 70%)',
    substanceEn: 'Alcohol 70%',
    dose: RUN_DOSES['Run 2'].dose,
    doseEn: RUN_DOSES['Run 2'].doseEn,
    aiPred: '—',
    sensors: [
      { id: '1. MQ-3', base: null, peak: null, unit: 'ADC counts', t90: '-', t10: '-', cleanRatio: 60.0 },
      { id: '2. MQ-135', base: null, peak: null, unit: 'ADC counts', t90: '-', t10: '-', cleanRatio: 3.6 },
      { id: '3. MQ-2', base: null, peak: null, unit: 'ADC counts', t90: '-', t10: '-', cleanRatio: 9.83 },
      { id: '4. MQ-8', base: null, peak: null, unit: 'ADC counts', t90: '-', t10: '-', cleanRatio: 70.0 },
      { id: '5. MiCS-6814', base: null, peak: null, unit: 'mV', t90: '-', t10: '-', ratioStr: '-' },
      { id: '6. CCS811', base: null, peak: null, unit: 'ppb / ppm', t90: '-', t10: '-', ratioStr: '-' },
      { id: '7. PMS5003', base: null, peak: null, unit: 'µg/m³', t90: '-', t10: '-', ratioStr: '-' },
      { id: '8. DHT22', base: null, peak: null, unit: '°C / %RH', t90: '-', t10: '-', ratioStr: '-' },
    ],
  },
  {
    runId: 'Run 3',
    substanceTh: 'ทินเนอร์ (Thinner VOC)',
    substanceEn: 'Industrial Thinner',
    dose: RUN_DOSES['Run 3'].dose,
    doseEn: RUN_DOSES['Run 3'].doseEn,
    aiPred: '—',
    sensors: [
      { id: '1. MQ-3', base: null, peak: null, unit: 'ADC counts', t90: '-', t10: '-', cleanRatio: 60.0 },
      { id: '2. MQ-135', base: null, peak: null, unit: 'ADC counts', t90: '-', t10: '-', cleanRatio: 3.6 },
      { id: '3. MQ-2', base: null, peak: null, unit: 'ADC counts', t90: '-', t10: '-', cleanRatio: 9.83 },
      { id: '4. MQ-8', base: null, peak: null, unit: 'ADC counts', t90: '-', t10: '-', cleanRatio: 70.0 },
      { id: '5. MiCS-6814', base: null, peak: null, unit: 'mV', t90: '-', t10: '-', ratioStr: '-' },
      { id: '6. CCS811', base: null, peak: null, unit: 'ppb / ppm', t90: '-', t10: '-', ratioStr: '-' },
      { id: '7. PMS5003', base: null, peak: null, unit: 'µg/m³', t90: '-', t10: '-', ratioStr: '-' },
      { id: '8. DHT22', base: null, peak: null, unit: '°C / %RH', t90: '-', t10: '-', ratioStr: '-' },
    ],
  },
  {
    runId: 'Run 4',
    substanceTh: 'แอมโมเนีย (Ammonia 10%)',
    substanceEn: 'Diluted Ammonia 10%',
    dose: RUN_DOSES['Run 4'].dose,
    doseEn: RUN_DOSES['Run 4'].doseEn,
    aiPred: '—',
    sensors: [
      { id: '1. MQ-3', base: null, peak: null, unit: 'ADC counts', t90: '-', t10: '-', cleanRatio: 60.0 },
      { id: '2. MQ-135', base: null, peak: null, unit: 'ADC counts', t90: '-', t10: '-', cleanRatio: 3.6 },
      { id: '3. MQ-2', base: null, peak: null, unit: 'ADC counts', t90: '-', t10: '-', cleanRatio: 9.83 },
      { id: '4. MQ-8', base: null, peak: null, unit: 'ADC counts', t90: '-', t10: '-', cleanRatio: 70.0 },
      { id: '5. MiCS-6814', base: null, peak: null, unit: 'mV', t90: '-', t10: '-', ratioStr: '-' },
      { id: '6. CCS811', base: null, peak: null, unit: 'ppb / ppm', t90: '-', t10: '-', ratioStr: '-' },
      { id: '7. PMS5003', base: null, peak: null, unit: 'µg/m³', t90: '-', t10: '-', ratioStr: '-' },
      { id: '8. DHT22', base: null, peak: null, unit: '°C / %RH', t90: '-', t10: '-', ratioStr: '-' },
    ],
  },
];

function fmtVal(v, suffix = '') {
  return v != null && v !== '' ? `${v}${suffix}` : '—';
}

export default function ExperimentPaperTables({
  isThai,
  baselineData,
  mqRows,
  liveEnv,
  liveSen,
  peakData,
  fans,
  onToast,
}) {
  const [activeSheet, setActiveSheet] = useState(() => {
    try { return localStorage.getItem('voc_paper_active_sheet') || 'table2'; } catch { return 'table2'; }
  });
  const [selectedRunToRecord, setSelectedRunToRecord] = useState(() => {
    try { return localStorage.getItem('voc_paper_selected_run') || 'Run 2'; } catch { return 'Run 2'; }
  });

  // ─── ตารางที่ 2: ข้อมูลสารเดี่ยว 4 ชนิด (โหลดจาก Backend DB / localStorage; ไม่มีค่า mock) ───
  const [singleRuns, setSingleRuns] = useState(() => {
    try {
      const saved = localStorage.getItem('voc_paper_single_runs_v2');
      if (saved) return refreshUnusedRunDoses(JSON.parse(saved));
    } catch { /* ignore */ }
    return EMPTY_SINGLE_RUNS;
  });

  // ─── ตารางที่ 3: สารผสมจำลองโรงงาน (โหลดจาก Backend DB เท่านั้น) ───
  const [mixRuns, setMixRuns] = useState([]);

  // ─── ตารางที่ 5: ชุดข้อมูล Time-Series พร้อมเทรนโมเดล AI (ML Training Dataset) ───
  const [customMlFrames, setCustomMlFrames] = useState(() => {
    try {
      const saved = localStorage.getItem('voc_paper_ml_frames_v2');
      if (saved) return JSON.parse(saved);
    } catch { /* ignore */ }
    return [];
  });

  const hasHydratedRef = useRef(false);

  // 'loading' | 'ready' | 'error'. Nothing is sent to the server before its tables were read:
  // a save built on tables that failed to load would replace the stored ones with blanks.
  const [serverState, setServerState] = useState({ phase: 'loading' });
  const serverReadyRef = useRef(false);
  const unsentRef = useRef(false);
  const savedBaselineRef = useRef(null);
  const latestRef = useRef({ singleRuns, customMlFrames });
  useEffect(() => { latestRef.current = { singleRuns, customMlFrames }; }, [singleRuns, customMlFrames]);

  // Sync local changes to localStorage only after initial backend hydration completes
  useEffect(() => {
    try { localStorage.setItem('voc_paper_active_sheet', activeSheet); } catch { /* ignore */ }
  }, [activeSheet]);

  useEffect(() => {
    try { localStorage.setItem('voc_paper_selected_run', selectedRunToRecord); } catch { /* ignore */ }
  }, [selectedRunToRecord]);

  useEffect(() => {
    if (!hasHydratedRef.current) return;
    try { localStorage.setItem('voc_paper_single_runs_v2', JSON.stringify(singleRuns)); } catch { /* ignore */ }
  }, [singleRuns]);

  useEffect(() => {
    if (!hasHydratedRef.current) return;
    try { localStorage.setItem('voc_paper_ml_frames_v2', JSON.stringify(customMlFrames)); } catch { /* ignore */ }
  }, [customMlFrames]);

  async function loadFromBackend() {
    setServerState({ phase: 'loading' });
    try {
      const data = await apiClient.get('/api/experiment/persisted-state');
      const saved = data?.state || {};
      const runs = refreshUnusedRunDoses(mergeRuns(latestRef.current.singleRuns, saved.singleRuns));
      const frames = mergeFrames(latestRef.current.customMlFrames, saved.customMlFrames);
      const mixes = Array.isArray(saved.mixRuns) ? saved.mixRuns : [];
      setSingleRuns(runs);
      setCustomMlFrames(frames);
      setMixRuns(mixes);
      savedBaselineRef.current = saved.baselineData ?? null;
      serverReadyRef.current = true;
      setServerState({ phase: 'ready' });
      if (unsentRef.current) syncExperimentTablesToBackend(runs, frames, mixes);
    } catch (err) {
      setServerState({ phase: 'error', status: err?.status });
    } finally {
      hasHydratedRef.current = true;
    }
  }

  // Load persisted state from Backend DB on mount (before localStorage write effects fire)
  useEffect(() => {
    loadFromBackend();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function syncExperimentTablesToBackend(nextRuns, nextFrames, nextMixes = mixRuns) {
    unsentRef.current = true;
    if (!serverReadyRef.current) return;
    try {
      await apiClient.put('/api/experiment/persisted-state', {
        // A device without its own baseline must not blank the stored one.
        baselineData: Object.values(baselineData || {}).some((v) => typeof v === 'number') ? baselineData : savedBaselineRef.current ?? baselineData,
        singleRuns: nextRuns,
        customMlFrames: nextFrames,
        mixRuns: nextMixes,
        updatedAt: new Date().toISOString(),
      });
      unsentRef.current = false;
    } catch {
      onToast?.(
        isThai
          ? 'บันทึกตารางลงเซิร์ฟเวอร์ไม่สำเร็จ ข้อมูลอยู่ในเครื่องนี้เท่านั้น'
          : 'The tables were not saved on the server. They are kept on this device only.',
        true
      );
    }
  }

  /** Success message, or a warning that only this device has the data when the server tables were not read. */
  function reportDone(textTh, textEn) {
    if (!onToast) return;
    if (serverReadyRef.current) onToast(isThai ? textTh : textEn);
    else {
      onToast(
        isThai
          ? 'ใช้ได้เฉพาะข้อมูลในเครื่องนี้ เพราะยังโหลดตารางจากเซิร์ฟเวอร์ไม่ได้'
          : 'Only the data on this device was used: the tables on the server could not be loaded.',
        true
      );
    }
  }

  function handleResetDefaultTables() {
    if (!serverReadyRef.current) {
      onToast?.(loadErrorText(serverState.status, isThai), true);
      return;
    }
    setSingleRuns(EMPTY_SINGLE_RUNS);
    setCustomMlFrames([]);
    try {
      localStorage.removeItem('voc_paper_single_runs_v2');
      localStorage.removeItem('voc_paper_ml_frames_v2');
    } catch { /* ignore */ }
    syncExperimentTablesToBackend(EMPTY_SINGLE_RUNS, []);
    if (onToast) {
      onToast(isThai ? 'ล้างข้อมูลตารางบันทึกผลการทดลองเรียบร้อยแล้ว ✓' : 'Cleared experiment tables ✓');
    }
  }

  // ─── ตารางที่ 4 & 4.1: คำนวณเมทริกซ์ตรวจสอบการคืนตัวจาก Baseline + Runs จริง ───
  const gateMatrix = useMemo(() => {
    const getRunSensorPeak = (runIdx, sensorIdx) => {
      const val = singleRuns[runIdx]?.sensors?.[sensorIdx]?.peak;
      return val != null && val !== '' && val !== '—' ? val : '—';
    };
    const buildMqRow = (idx, name, key, sensorIdx) => {
      const t0 = baselineData?.[key];
      const hasT0 = t0 != null && Number.isFinite(Number(t0)) && Number(t0) > 0;
      const limitStr = hasT0
        ? `${Math.round(Number(t0) * 0.95)} – ${Math.round(Number(t0) * 1.05)} (±5%)`
        : '±5% of t0';
      const r1 = getRunSensorPeak(0, sensorIdx);
      const r2 = getRunSensorPeak(1, sensorIdx);
      const r3 = getRunSensorPeak(2, sensorIdx);
      const r4 = getRunSensorPeak(3, sensorIdx);
      const hasAnyRun = [r1, r2, r3, r4].some((v) => v !== '—');
      return {
        idx,
        name,
        unit: 'ADC counts',
        t0: hasT0 ? Number(t0) : '—',
        r1,
        r2,
        r3,
        r4,
        limit: limitStr,
        limitEn: limitStr,
        hasData: hasT0 && hasAnyRun,
        status: hasT0 && hasAnyRun ? 'บันทึกแล้ว (Recorded)' : 'รอเก็บค่าจริง',
        statusEn: hasT0 && hasAnyRun ? 'Recorded' : 'Pending',
      };
    };

    const micsT0 = baselineData?.nh3 != null || baselineData?.mics_co != null || baselineData?.no2 != null
      ? `${fmtVal(baselineData?.nh3)} / ${fmtVal(baselineData?.mics_co)} / ${fmtVal(baselineData?.no2)}`
      : '—';
    const ccsT0 = baselineData?.tvoc != null || baselineData?.eco2 != null
      ? `${fmtVal(baselineData?.tvoc)} / ${fmtVal(baselineData?.eco2)}`
      : '—';
    const pmsT0 = baselineData?.pm25 != null || baselineData?.pm10 != null
      ? `${fmtVal(baselineData?.pm25)} / ${fmtVal(baselineData?.pm10)}`
      : '—';
    const dhtT0 = baselineData?.temp != null || baselineData?.rh != null
      ? `${fmtVal(baselineData?.temp)} / ${fmtVal(baselineData?.rh)}`
      : '—';

    return [
      buildMqRow(1, 'MQ-3 (Alcohol)', 'mq3', 0),
      buildMqRow(2, 'MQ-135 (NH3/VOC)', 'mq135', 1),
      buildMqRow(3, 'MQ-2 (Combustibles)', 'mq2', 2),
      buildMqRow(4, 'MQ-8 (Hydrogen)', 'mq8', 3),
      {
        idx: 5,
        name: 'MiCS-6814 (NH3/CO/NO2)',
        unit: 'mV',
        t0: micsT0,
        r1: getRunSensorPeak(0, 4),
        r2: getRunSensorPeak(1, 4),
        r3: getRunSensorPeak(2, 4),
        r4: getRunSensorPeak(3, 4),
        limit: '±5% ของ V0',
        limitEn: '±5% of V0',
        hasData: micsT0 !== '—',
        status: micsT0 !== '—' ? 'มี Baseline' : 'รอเก็บค่าจริง',
        statusEn: micsT0 !== '—' ? 'Baseline Set' : 'Pending',
      },
      {
        idx: 6,
        name: 'CCS811 (TVOC / eCO2)',
        unit: 'ppb / ppm',
        t0: ccsT0,
        r1: getRunSensorPeak(0, 5),
        r2: getRunSensorPeak(1, 5),
        r3: getRunSensorPeak(2, 5),
        r4: getRunSensorPeak(3, 5),
        limit: 'TVOC < 50 ppb',
        limitEn: 'TVOC < 50 ppb',
        hasData: ccsT0 !== '—',
        status: ccsT0 !== '—' ? 'มี Baseline' : 'รอเก็บค่าจริง',
        statusEn: ccsT0 !== '—' ? 'Baseline Set' : 'Pending',
      },
      {
        idx: 7,
        name: 'PMS5003 (PM2.5 / PM10)',
        unit: 'µg/m³',
        t0: pmsT0,
        r1: getRunSensorPeak(0, 6),
        r2: getRunSensorPeak(1, 6),
        r3: getRunSensorPeak(2, 6),
        r4: getRunSensorPeak(3, 6),
        limit: 'PM2.5 < 15 µg/m³',
        limitEn: 'PM2.5 < 15 µg/m³',
        hasData: pmsT0 !== '—',
        status: pmsT0 !== '—' ? 'มี Baseline' : 'รอเก็บค่าจริง',
        statusEn: pmsT0 !== '—' ? 'Baseline Set' : 'Pending',
      },
      {
        idx: 8,
        name: 'DHT22 (Temp / RH)',
        unit: '°C / %RH',
        t0: dhtT0,
        r1: getRunSensorPeak(0, 7),
        r2: getRunSensorPeak(1, 7),
        r3: getRunSensorPeak(2, 7),
        r4: getRunSensorPeak(3, 7),
        limit: 'T ±1.5°C, RH ±5%',
        limitEn: 'T ±1.5°C, RH ±5%',
        hasData: dhtT0 !== '—',
        status: dhtT0 !== '—' ? 'มี Baseline' : 'รอเก็บค่าจริง',
        statusEn: dhtT0 !== '—' ? 'Baseline Set' : 'Pending',
      },
    ];
  }, [baselineData, singleRuns]);

  const mlRows = customMlFrames;

  // ─── บันทึกค่าสดปัจจุบันลงใน Run ที่เลือก (ตารางที่ 2) ───
  function handleRecordLiveToRun() {
    const hasAnyLive =
      liveSen?.mq3 != null ||
      liveSen?.mq135 != null ||
      liveSen?.mq2 != null ||
      liveSen?.mq8 != null ||
      liveEnv?.tvoc != null ||
      liveEnv?.pm25 != null;
    if (!hasAnyLive) {
      if (onToast) {
        onToast(
          isThai ? 'ยังไม่มีข้อมูลสดจากเซนเซอร์สำหรับบันทึก' : 'No live sensor data available to record',
          true
        );
      }
      return;
    }

    setSingleRuns((prev) => {
      const next = prev.map((r) => {
        if (r.runId !== selectedRunToRecord) return r;
        const p3 = peakData?.mq3 ?? liveSen?.mq3 ?? baselineData?.mq3 ?? null;
        const p135 = peakData?.mq135 ?? liveSen?.mq135 ?? baselineData?.mq135 ?? null;
        const p2 = peakData?.mq2 ?? liveSen?.mq2 ?? baselineData?.mq2 ?? null;
        const p8 = peakData?.mq8 ?? liveSen?.mq8 ?? baselineData?.mq8 ?? null;
        const pTvoc = peakData?.tvoc ?? liveEnv?.tvoc ?? null;
        const pEco2 = peakData?.eco2 ?? liveEnv?.eco2 ?? null;
        const pPm25 = peakData?.pm25 ?? liveEnv?.pm25 ?? null;
        const pPm10 = peakData?.pm10 ?? liveEnv?.pm10 ?? null;
        const nh3Val = peakData?.nh3_min ?? liveSen?.nh3 ?? baselineData?.nh3 ?? null;
        const coVal = peakData?.mics_co_min ?? liveSen?.mics_co ?? baselineData?.mics_co ?? null;
        const no2Val = peakData?.no2_max ?? liveSen?.no2 ?? baselineData?.no2 ?? null;
        return {
          ...r,
          sensors: [
            { ...r.sensors[0], base: baselineData?.mq3 ?? null, peak: p3 },
            { ...r.sensors[1], base: baselineData?.mq135 ?? null, peak: p135 },
            { ...r.sensors[2], base: baselineData?.mq2 ?? null, peak: p2 },
            { ...r.sensors[3], base: baselineData?.mq8 ?? null, peak: p8 },
            {
              ...r.sensors[4],
              base: `NH3:${fmtVal(baselineData?.nh3)} / CO:${fmtVal(baselineData?.mics_co)} / NO2:${fmtVal(baselineData?.no2)}`,
              peak: `NH3:${fmtVal(nh3Val)} / CO:${fmtVal(coVal)} / NO2:${fmtVal(no2Val)}`,
            },
            {
              ...r.sensors[5],
              base: `TVOC:${fmtVal(baselineData?.tvoc)} / eCO2:${fmtVal(baselineData?.eco2)}`,
              peak: `TVOC:${pTvoc != null ? Math.round(pTvoc) : '—'} ppb / eCO2:${pEco2 != null ? Math.round(pEco2) : '—'} ppm`,
            },
            {
              ...r.sensors[6],
              base: `PM2.5:${fmtVal(baselineData?.pm25)} / PM10:${fmtVal(baselineData?.pm10)}`,
              peak: `PM2.5: ${pPm25 != null ? Math.round(pPm25) : '—'} / PM10: ${pPm10 != null ? Math.round(pPm10) : '—'}`,
            },
            {
              ...r.sensors[7],
              base: `${fmtVal(baselineData?.temp)}°C / ${fmtVal(baselineData?.rh)}%`,
              peak: `${liveEnv?.temp != null ? Number(liveEnv.temp).toFixed(1) : '—'}°C / ${liveEnv?.rh != null ? Number(liveEnv.rh).toFixed(1) : '—'}%`,
            },
          ],
        };
      });
      syncExperimentTablesToBackend(next, customMlFrames);
      return next;
    });
    reportDone(`บันทึกค่าพีคสดลงใน ${selectedRunToRecord} (ตารางที่ 2) แล้ว ✓`, `Recorded live peaks to ${selectedRunToRecord} ✓`);
  }

  // ─── เพิ่มเฟรมข้อมูลสดเข้าตาราง ML Dataset ───
  function handleCaptureLiveMlFrame() {
    const hasAnyLive =
      liveSen?.mq3 != null ||
      liveSen?.mq135 != null ||
      liveSen?.mq2 != null ||
      liveSen?.mq8 != null ||
      liveEnv?.tvoc != null ||
      liveEnv?.pm25 != null;
    if (!hasAnyLive) {
      if (onToast) {
        onToast(
          isThai ? 'ยังไม่มีข้อมูลสดจากเซนเซอร์สำหรับเพิ่มเฟรม ML' : 'No live sensor data available for ML frame',
          true
        );
      }
      return;
    }

    const mq3 = liveSen?.mq3 ?? null;
    const mq135 = liveSen?.mq135 ?? null;
    const mq2 = liveSen?.mq2 ?? null;
    const mq8 = liveSen?.mq8 ?? null;
    const v3 = mq3 != null ? adcToVout(mq3) : null;
    const v135 = mq135 != null ? adcToVout(mq135) : null;
    const v2 = mq2 != null ? adcToVout(mq2) : null;
    const v8 = mq8 != null ? adcToVout(mq8) : null;
    const rs3 = mq3 != null ? adcToRs(mq3, 'mq3') : null;
    const rs135 = mq135 != null ? adcToRs(mq135, 'mq135') : null;
    const rs2 = mq2 != null ? adcToRs(mq2, 'mq2') : null;
    const rs8 = mq8 != null ? adcToRs(mq8, 'mq8') : null;
    const rClean3 = baselineData?.mq3 > 0 ? adcToRs(baselineData.mq3, 'mq3') : null;
    const rClean135 = baselineData?.mq135 > 0 ? adcToRs(baselineData.mq135, 'mq135') : null;
    const rClean2 = baselineData?.mq2 > 0 ? adcToRs(baselineData.mq2, 'mq2') : null;
    const rClean8 = baselineData?.mq8 > 0 ? adcToRs(baselineData.mq8, 'mq8') : null;

    const newRow = {
      sample_id: nextFrameId(customMlFrames),
      timestamp: new Date().toISOString(),
      run_id: selectedRunToRecord.replace(' ', ''),
      label: selectedRunToRecord === 'Run 1' ? 'POWDER_DUST' : selectedRunToRecord === 'Run 2' ? 'ALCOHOL' : selectedRunToRecord === 'Run 3' ? 'THINNER' : 'AMMONIA',
      stage: experimentStage(fans),
      elapsed_sec: 0,
      temp: liveEnv?.temp ?? null,
      rh: liveEnv?.rh ?? null,
      pm25: liveEnv?.pm25 ?? null,
      pm10: liveEnv?.pm10 ?? null,
      tvoc: liveEnv?.tvoc ?? null,
      eco2: liveEnv?.eco2 ?? null,
      mq2,
      mq3,
      mq135,
      mq8,
      mics_co: liveSen?.mics_co ?? null,
      no2: liveSen?.no2 ?? null,
      nh3: liveSen?.nh3 ?? null,
      mq3_vout: v3,
      mq135_vout: v135,
      mq2_vout: v2,
      mq8_vout: v8,
      mq3_rs_rclean: rs3 != null && rClean3 ? Number((rs3 / rClean3).toFixed(4)) : null,
      mq135_rs_rclean: rs135 != null && rClean135 ? Number((rs135 / rClean135).toFixed(4)) : null,
      mq2_rs_rclean: rs2 != null && rClean2 ? Number((rs2 / rClean2).toFixed(4)) : null,
      mq8_rs_rclean: rs8 != null && rClean8 ? Number((rs8 / rClean8).toFixed(4)) : null,
      mq3_rs_r0: rs3 != null && rClean3 ? Number(((rs3 / rClean3) * 60.0).toFixed(2)) : null,
      mq135_rs_r0: rs135 != null && rClean135 ? Number(((rs135 / rClean135) * 3.6).toFixed(2)) : null,
      mq2_rs_r0: rs2 != null && rClean2 ? Number(((rs2 / rClean2) * 9.83).toFixed(2)) : null,
      mq8_rs_r0: rs8 != null && rClean8 ? Number(((rs8 / rClean8) * 70.0).toFixed(2)) : null,
      fan1_gpio25: 0, // fan removed 2026-12-23; column kept so old and new tables line up
      fan2_gpio26: fans?.fan2 ? 1 : 0,
      fan3_gpio4: fans?.fan3 ? 1 : 0,
    };
    setCustomMlFrames((prev) => {
      const next = [newRow, ...prev];
      syncExperimentTablesToBackend(singleRuns, next);
      return next;
    });
    setActiveSheet('ml');
    reportDone('เพิ่มเฟรมข้อมูลสดลงในชุดข้อมูลเทรน AI (ML Dataset) แล้ว ✓', 'Added live frame to ML Dataset ✓');
  }

  // ─── 1. ดาวน์โหลดไฟล์ Excel (.xlsx ครบ 5 ชีต) ───
  async function handleDownloadExcelWorkbook() {
    try {
      const authToken = localStorage.getItem('voc_auth_token') || '';
      const res = await fetch(`${API}/api/experiment/export/xlsx`, {
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('voc:auth-expired'));
      }
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'VOC_Experiment_And_ML_Dataset.xlsx';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        if (onToast) onToast(isThai ? 'ดาวน์โหลดไฟล์ Excel (.xlsx ครบ 5 ชีต) สำเร็จแล้ว ✓' : 'Downloaded 5-Sheet Excel Workbook (.xlsx) ✓');
        return;
      }
      if (res.status === 503) {
        onToast?.(loadErrorText(503, isThai), true);
        return;
      }
      const errData = await res.json().catch(() => ({}));
      const detail = Array.isArray(errData.detail)
        ? errData.detail.map((d) => d?.msg || JSON.stringify(d)).join(', ')
        : errData.detail;
      if (onToast) {
        onToast(
          isThai
            ? `ดาวน์โหลด .xlsx ไม่สำเร็จ (${detail || res.status})`
            : `Failed to download .xlsx (${detail || res.status})`
        );
      }
      return;
    } catch {
      if (onToast) {
        onToast(
          isThai
            ? 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ — ส่งออกเป็น ML CSV สำรองแทน'
            : 'Backend unreachable — falling back to local ML CSV export'
        );
      }
      handleExportMlDatasetCsv();
    }
  }

  // ─── 2. Export CSV สำหรับนำไปเทรนโมเดล AI (34 คอลัมน์) ───
  function handleExportMlDatasetCsv() {
    const headers = [
      'sample_id', 'timestamp', 'run_id', 'label', 'stage', 'elapsed_sec',
      'temp', 'rh', 'pm25', 'pm10', 'tvoc', 'eco2',
      'mq2', 'mq3', 'mq135', 'mq8', 'mics_co', 'no2', 'nh3',
      'mq3_vout', 'mq135_vout', 'mq2_vout', 'mq8_vout',
      'mq3_rs_rclean', 'mq135_rs_rclean', 'mq2_rs_rclean', 'mq8_rs_rclean',
      'mq3_rs_r0', 'mq135_rs_r0', 'mq2_rs_r0', 'mq8_rs_r0',
      'fan1_gpio25', 'fan2_gpio26', 'fan3_gpio4',
    ];
    const csvRows = [
      headers.join(','),
      ...mlRows.map((r) => headers.map((h) => `"${String(r[h] ?? '').replace(/"/g, '""')}"`).join(',')),
    ];
    const blob = new Blob(['\uFEFF' + csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'VOC_ML_Training_Ready_Dataset.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    reportDone('ส่งออกไฟล์ CSV สำหรับเทรนโมเดล AI สำเร็จแล้ว ✓', 'Exported ML Training Dataset CSV ✓');
  }

  // ─── 3. Export CSV ตารางบันทึกผลการทดลอง (ตารางที่ 1–4.1 สำหรับใส่ Paper วิจัย) ───
  function handleExportPaperReportCsv() {
    const lines = [];
    lines.push('"=== ตารางที่ 1: บันทึกค่าอากาศสะอาดพื้นฐาน (R0 Baseline in Clean Air) ==="');
    lines.push('"เซ็นเซอร์","แรงดัน Vout (V)","ค่าดิจิทัล Raw ADC","ความต้านทาน R_clean (Ω)","Clean Ratio (Datasheet)","ค่าอ้างอิง R0 (Ω)","สถานะสัญญาณ"');
    mqRows.forEach((m) => {
      lines.push(`"${m.name}","${fmtVal(m.voutBase)}","${fmtVal(m.baseAdc)}","${fmtVal(m.rClean)}","${m.cleanRatio}","${fmtVal(m.r0)}","${m.r0 != null ? 'บันทึกแล้ว (Recorded)' : 'รอข้อมูล'}"`);
    });
    lines.push(`"5. CCS811 (I2C)","-","-","-","Digital I2C","TVOC=${fmtVal(baselineData?.tvoc)} ppb, eCO2=${fmtVal(baselineData?.eco2)} ppm","${baselineData?.tvoc != null ? 'บันทึกแล้ว (Recorded)' : 'รอข้อมูล'}"`);
    lines.push(`"6. MiCS-6814 (ADS1115)","${fmtVal(baselineData?.nh3, ' mV')}","-","-","V/V0 Ratio","V0(NH3)=${fmtVal(baselineData?.nh3)}, V0(CO)=${fmtVal(baselineData?.mics_co)}, V0(NO2)=${fmtVal(baselineData?.no2)} mV","${baselineData?.nh3 != null ? 'บันทึกแล้ว (Recorded)' : 'รอข้อมูล'}"`);
    lines.push(`"7. PMS5003 (Laser)","-","-","-","Laser Particle","PM2.5=${fmtVal(baselineData?.pm25)} µg/m³, PM10=${fmtVal(baselineData?.pm10)} µg/m³","${baselineData?.pm25 != null ? 'บันทึกแล้ว (Recorded)' : 'รอข้อมูล'}"`);
    lines.push(`"8. DHT22 (Temp/RH)","-","-","-","Temp / Humidity","${fmtVal(baselineData?.temp)} °C / ${fmtVal(baselineData?.rh)} %RH","${baselineData?.temp != null ? 'บันทึกแล้ว (Recorded)' : 'รอข้อมูล'}"`);
    lines.push('');

    lines.push('"=== ตารางที่ 2: บันทึกผลการตอบสนองต่อสารเดี่ยว 4 ชนิด (ครบทั้ง 8 เซ็นเซอร์) ==="');
    lines.push('"การทดลอง","ชนิดสารทดสอบ","ปริมาณที่ใช้","เซ็นเซอร์","ค่าเริ่มต้น (t0)","ค่าพีคสูงสุด (Peak)","หน่วย","Vout ณ จุดพีค (V)","Rs ณ จุดพีค (Ω)","เวลาตอบสนอง t90 (s)","เวลาคืนตัว t10 (min)","อัตราส่วน Rs/R_clean","อัตราส่วน Rs/R0","ผลทำนาย AI"');
    singleRuns.forEach((run) => {
      run.sensors.forEach((s) => {
        const hasPeak = s.peak != null && s.peak !== '' && s.peak !== '—';
        if (s.cleanRatio && hasPeak && Number.isFinite(Number(s.peak))) {
          const vp = adcToVout(Number(s.peak));
          const rsp = adcToRs(Number(s.peak), s.id);
          const hasBase = s.base != null && Number.isFinite(Number(s.base)) && Number(s.base) > 0;
          const rc = hasBase ? adcToRs(Number(s.base), s.id) : 0;
          const r0 = rc > 0 ? rc / s.cleanRatio : 0;
          const rsRclean = rc > 0 ? (rsp / rc).toFixed(3) : '—';
          const rsR0 = r0 > 0 ? (rsp / r0).toFixed(2) : '—';
          lines.push(`"${run.runId}","${run.substanceTh}","${run.dose}","${s.id}","${fmtVal(s.base)}","${s.peak}","${s.unit}","${vp}","${rsp}","${s.t90}","${s.t10}","${rsRclean}","${rsR0}","${run.aiPred}"`);
        } else {
          lines.push(`"${run.runId}","${run.substanceTh}","${run.dose}","${s.id}","${fmtVal(s.base)}","${fmtVal(s.peak)}","${s.unit}","-","-","${s.t90}","${s.t10}","${s.ratioStr || '-'}","-","${run.aiPred}"`);
        }
      });
    });
    lines.push('');

    lines.push('"=== ตารางที่ 3: บันทึกผลการทดสอบสารผสมจำลองโรงงาน ==="');
    lines.push('"การทดลอง","ชนิดสารผสม","สัดส่วนที่ใช้","PMS5003 (ฝุ่น)","CCS811 (TVOC/eCO2)","MQ Sensors (ADC)","MiCS-6814 (mV)","DHT22","ผลการเปรียบเทียบกับสารเดี่ยว","ผลการแจ้งเตือน"');
    mixRuns.forEach((m) => {
      lines.push(`"${m.mixId}","${m.nameTh}","${m.dose}","${m.pms}","${m.ccs}","${m.mqs}","${m.mics}","${m.dht}","${m.compare}","${m.alert}"`);
    });
    lines.push('');

    lines.push('"=== ตารางที่ 4 & 4.1: เมทริกซ์ตรวจสอบการคืนตัวของเซ็นเซอร์ทั้ง 8 ตัว (Dynamic Baseline Gate ±5%) ==="');
    lines.push('"ลำดับ","เซ็นเซอร์","หน่วยวัด","Baseline เริ่มต้น (t0)","หลัง Run 1 (สีฝุ่น)","หลัง Run 2 (แอลกอฮอล์)","หลัง Run 3 (ทินเนอร์)","หลัง Run 4 (แอมโมเนีย)","เกณฑ์ตัดสิน","สถานะเกต"');
    gateMatrix.forEach((g) => {
      lines.push(`"${g.idx}","${g.name}","${g.unit}","${g.t0}","${g.r1}","${g.r2}","${g.r3}","${g.r4}","${g.limit}","${g.status}"`);
    });

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'VOC_Paper_Experiment_Tables_1_to_4.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    reportDone('ส่งออกไฟล์ CSV ตารางบันทึกผลการทดลอง (ตารางที่ 1–4.1) สำเร็จแล้ว ✓', 'Exported Paper Experiment Tables CSV ✓');
  }

  return (
    <div className="bg-white rounded-3xl p-5 sm:p-7 shadow-xs border border-[#eaedff] flex flex-col gap-5">
      {serverState.phase === 'error' && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-[13px]">
          <span>
            {loadErrorText(serverState.status, isThai)}{' '}
            {isThai
              ? 'ตารางด้านล่างแสดงเฉพาะข้อมูลในเครื่องนี้ และยังไม่บันทึกลงเซิร์ฟเวอร์'
              : 'The tables below show only the data on this device, and nothing is saved on the server yet.'}
          </span>
          <button type="button" onClick={loadFromBackend} className="px-3 py-1.5 rounded-xl bg-white border border-rose-200 font-semibold cursor-pointer hover:bg-rose-100">
            {isThai ? 'โหลดใหม่' : 'Retry'}
          </button>
        </div>
      )}
      {/* Header & Export Actions Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#f2f3ff] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold uppercase tracking-wider flex items-center gap-1">
              <Sparkles size={12} />
              <span>{isThai ? 'พร้อมใส่ Paper วิจัย & เทรนโมเดล AI' : 'Research Paper & ML Training Ready'}</span>
            </span>
          </div>
          <h2 className="text-[17px] font-semibold text-[#131b2e] mt-1">
            {isThai
              ? 'สมุดตารางบันทึกผลการทดลองมาตรฐาน (ตารางที่ 1–4.1) และชุดข้อมูลเทรน AI (Excel / CSV)'
              : 'Standardized Experiment Record Workbook (Tables 1–4.1) & ML Training Dataset'}
          </h2>
          <p className="text-[12px] text-[#505f76] mt-0.5">
            {isThai
              ? 'รูปแบบตารางตรงตามใบงานบันทึกผลการทดลอง 12 หน้าทุกคอลัมน์ สามารถดูผ่านเว็บ บันทึกค่าสด และส่งออกเป็นไฟล์ Excel (.xlsx) หรือ CSV ได้ทันที'
              : 'Matches the 12-page experiment record sheet 1:1. View online, record live sensor peaks, or export to Excel (.xlsx) and CSV.'}
          </p>
        </div>

        {/* 3 Export Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadExcelWorkbook}
            className="px-4 py-2.5 rounded-2xl bg-emerald-600 text-white hover:bg-emerald-700 text-[12px] font-semibold flex items-center gap-1.5 shadow-xs cursor-pointer transition-all"
          >
            <FileSpreadsheet size={16} />
            <span>{isThai ? 'ดาวน์โหลด Excel (.xlsx ครบ 5 ชีต)' : 'Download Excel (.xlsx 5 Sheets)'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportPaperReportCsv}
            className="px-3.5 py-2.5 rounded-2xl bg-[#004ac6] text-white hover:bg-[#003ea8] text-[12px] font-semibold flex items-center gap-1.5 shadow-xs cursor-pointer transition-all"
          >
            <Download size={15} />
            <span>{isThai ? 'Export CSV (ตารางใส่ Paper 1–4.1)' : 'Export Paper Tables CSV'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportMlDatasetCsv}
            className="px-3.5 py-2.5 rounded-2xl bg-[#f2f3ff] text-[#004ac6] hover:bg-[#eaedff] border border-[#c3c6d7] text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer transition-all"
          >
            <TableIcon size={15} />
            <span>{isThai ? 'Export CSV (ชุดข้อมูลเทรน AI 34 คอลัมน์)' : 'Export ML Training CSV'}</span>
          </button>
        </div>
      </div>

      {/* Sheet Switcher Tabs + Live Capture Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 bg-[#f2f3ff] p-1.5 rounded-2xl">
          {[
            { id: 'table1', labelTh: 'ตารางที่ 1: ค่าเริ่มต้น R0', labelEn: 'Table 1: R0 Baseline' },
            { id: 'table2', labelTh: 'ตารางที่ 2: สารเดี่ยว 4 ชนิด (8 เซนเซอร์)', labelEn: 'Table 2: Single-Substance (4 Runs)' },
            { id: 'table3', labelTh: 'ตารางที่ 3: สารผสมโรงงาน', labelEn: 'Table 3: Mixtures' },
            { id: 'table4', labelTh: 'ตารางที่ 4 & 4.1: เกตคืนตัว ±5%', labelEn: 'Table 4 & 4.1: Baseline Gate' },
            { id: 'ml', labelTh: `ตารางที่ 5: ชุดข้อมูลเทรน AI (${mlRows.length} แถว)`, labelEn: `Table 5: ML Dataset (${mlRows.length} rows)` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSheet(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-[12px] font-semibold transition-all cursor-pointer ${
                activeSheet === tab.id
                  ? 'bg-white text-[#004ac6] shadow-xs'
                  : 'text-[#505f76] hover:text-[#131b2e]'
              }`}
            >
              {isThai ? tab.labelTh : tab.labelEn}
            </button>
          ))}
        </div>

        {/* Live Recording Action into Selected Run */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedRunToRecord}
            onChange={(e) => setSelectedRunToRecord(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-[#f2f3ff] border border-[#c3c6d7] text-[12px] font-semibold text-[#131b2e] cursor-pointer"
          >
            <option value="Run 1">{isThai ? 'Run 1: สีฝุ่น' : 'Run 1: Powder Dust'}</option>
            <option value="Run 2">{isThai ? 'Run 2: แอลกอฮอล์ (30 µL)' : 'Run 2: Alcohol 70% (30 µL)'}</option>
            <option value="Run 3">{isThai ? 'Run 3: ทินเนอร์ (15 µL)' : 'Run 3: Thinner (15 µL)'}</option>
            <option value="Run 4">{isThai ? 'Run 4: แอมโมเนีย (10 µL)' : 'Run 4: Ammonia 10% (10 µL)'}</option>
          </select>
          <button
            type="button"
            onClick={handleRecordLiveToRun}
            className="px-3 py-1.5 rounded-xl bg-white border border-[#004ac6] text-[#004ac6] hover:bg-[#f2f3ff] text-[12px] font-semibold flex items-center gap-1 cursor-pointer"
          >
            <PlusCircle size={14} />
            <span>{isThai ? `บันทึกค่าสดลง ${selectedRunToRecord}` : `Save Live to ${selectedRunToRecord}`}</span>
          </button>
          <button
            type="button"
            onClick={handleCaptureLiveMlFrame}
            className="px-3 py-1.5 rounded-xl bg-white border border-emerald-600 text-emerald-700 hover:bg-emerald-50 text-[12px] font-semibold flex items-center gap-1 cursor-pointer"
          >
            <PlusCircle size={14} />
            <span>{isThai ? '+ เฟรมเทรน AI' : '+ ML Frame'}</span>
          </button>
          <button
            type="button"
            onClick={handleResetDefaultTables}
            title={isThai ? 'รีเซ็ตตารางที่ 2 และ 5 กลับเป็นค่าเริ่มต้น' : 'Reset tables to defaults'}
            className="px-2.5 py-1.5 rounded-xl bg-white border border-[#c3c6d7] text-[#505f76] hover:text-rose-600 hover:border-rose-300 text-[12px] font-semibold flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw size={13} />
            <span>{isThai ? 'รีเซ็ตตาราง' : 'Reset'}</span>
          </button>
        </div>
      </div>

      {/* ─── SHEET 1: ตารางที่ 1 บันทึกค่าอากาศสะอาดพื้นฐาน (R0 Baseline) ─── */}
      {activeSheet === 'table1' && (
        <div className="overflow-x-auto rounded-2xl border border-[#eaedff]">
          <table className="w-full text-left text-[12px] border-collapse">
            <thead className="bg-[#004ac6] text-white [&_th]:!text-white font-semibold text-[11px]">
              <tr>
                <th style={{ color: '#ffffff' }} className="py-3 px-4 !text-white">{isThai ? 'เซ็นเซอร์ (Sensor)' : 'Sensor'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'แรงดันไฟฟ้า (Vout)' : 'Vout (V)'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'ค่าดิจิทัล (Raw ADC) counts' : 'Raw ADC counts'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'ความต้านทาน R_clean (Ω)' : 'R_clean (Ω)'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'Clean Ratio จาก Datasheet' : 'Datasheet Clean Ratio'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'ค่าความต้านทานอ้างอิง (R0)' : 'Reference R0 (Ω)'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-4 text-center !text-white">{isThai ? 'สถานะสัญญาณ' : 'Signal Status'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eaedff] text-[#131b2e] font-mono">
              {mqRows.map((m) => (
                <tr key={m.key} className="hover:bg-[#f8f9ff]">
                  <td className="py-3 px-4 font-sans font-semibold text-[#004ac6]">{m.name}</td>
                  <td className="py-3 px-3">{fmtVal(m.voutBase, ' V')}</td>
                  <td className="py-3 px-3 font-bold">{fmtVal(m.baseAdc)}</td>
                  <td className="py-3 px-3">{fmtVal(m.rClean?.toLocaleString(), ' Ω')}</td>
                  <td className="py-3 px-3 text-[#505f76]">{m.cleanRatio} ({isThai ? 'ค่าคงที่มาตรฐาน' : 'Datasheet'})</td>
                  <td className="py-3 px-3 font-bold text-[#004ac6]">{fmtVal(m.r0?.toLocaleString(), ' Ω')}</td>
                  <td className="py-3 px-4 text-center font-sans">
                    <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${m.r0 != null ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                      {m.r0 != null ? (isThai ? '[✓] บันทึกแล้ว' : '[✓] Recorded') : (isThai ? 'รอข้อมูล' : 'Pending')}
                    </span>
                  </td>
                </tr>
              ))}
              <tr className="hover:bg-[#f8f9ff]">
                <td className="py-3 px-4 font-sans font-semibold text-[#004ac6]">5. CCS811</td>
                <td className="py-3 px-3">-</td>
                <td className="py-3 px-3">-</td>
                <td className="py-3 px-3">-</td>
                <td className="py-3 px-3 text-[#505f76]">(Digital I2C)</td>
                <td className="py-3 px-3 font-bold">TVOC: {fmtVal(baselineData?.tvoc)} ppb | eCO2: {fmtVal(baselineData?.eco2)} ppm</td>
                <td className="py-3 px-4 text-center font-sans">
                  <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${baselineData?.tvoc != null ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                    {baselineData?.tvoc != null ? (isThai ? '[✓] บันทึกแล้ว' : '[✓] Recorded') : (isThai ? 'รอข้อมูล' : 'Pending')}
                  </span>
                </td>
              </tr>
              <tr className="hover:bg-[#f8f9ff]">
                <td className="py-3 px-4 font-sans font-semibold text-[#004ac6]">6. MiCS-6814</td>
                <td className="py-3 px-3">{fmtVal(baselineData?.nh3, ' mV')}</td>
                <td className="py-3 px-3">ADS1115 (16-bit)</td>
                <td className="py-3 px-3">-</td>
                <td className="py-3 px-3 text-[#505f76]">{isThai ? '(ใช้อัตราส่วนแรงดัน V/V0)' : '(Voltage Ratio V/V0)'}</td>
                <td className="py-3 px-3 font-bold">V0(NH3)={fmtVal(baselineData?.nh3)}, V0(CO)={fmtVal(baselineData?.mics_co)}, V0(NO2)={fmtVal(baselineData?.no2)} mV</td>
                <td className="py-3 px-4 text-center font-sans">
                  <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${baselineData?.nh3 != null ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                    {baselineData?.nh3 != null ? (isThai ? '[✓] บันทึกแล้ว' : '[✓] Recorded') : (isThai ? 'รอข้อมูล' : 'Pending')}
                  </span>
                </td>
              </tr>
              <tr className="hover:bg-[#f8f9ff]">
                <td className="py-3 px-4 font-sans font-semibold text-[#004ac6]">7. PMS5003</td>
                <td className="py-3 px-3">-</td>
                <td className="py-3 px-3">-</td>
                <td className="py-3 px-3">-</td>
                <td className="py-3 px-3 text-[#505f76]">(Laser Particle)</td>
                <td className="py-3 px-3 font-bold">PM2.5: {fmtVal(baselineData?.pm25)} µg/m³ | PM10: {fmtVal(baselineData?.pm10)} µg/m³</td>
                <td className="py-3 px-4 text-center font-sans">
                  <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${baselineData?.pm25 != null ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                    {baselineData?.pm25 != null ? (isThai ? '[✓] บันทึกแล้ว' : '[✓] Recorded') : (isThai ? 'รอข้อมูล' : 'Pending')}
                  </span>
                </td>
              </tr>
              <tr className="hover:bg-[#f8f9ff]">
                <td className="py-3 px-4 font-sans font-semibold text-[#004ac6]">8. DHT22</td>
                <td className="py-3 px-3">-</td>
                <td className="py-3 px-3">-</td>
                <td className="py-3 px-3">-</td>
                <td className="py-3 px-3 text-[#505f76]">{isThai ? '(อุณหภูมิ/ความชื้น)' : '(Temp / Humidity)'}</td>
                <td className="py-3 px-3 font-bold">{fmtVal(baselineData?.temp)} °C / {fmtVal(baselineData?.rh)} %RH</td>
                <td className="py-3 px-4 text-center font-sans">
                  <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${baselineData?.temp != null ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                    {baselineData?.temp != null ? (isThai ? '[✓] บันทึกแล้ว' : '[✓] Recorded') : (isThai ? 'รอข้อมูล' : 'Pending')}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* ─── SHEET 2: ตารางที่ 2 บันทึกผลการตอบสนองต่อสารเดี่ยว 4 ชนิด (ครบ 8 เซนเซอร์) ─── */}
      {activeSheet === 'table2' && (
        <div className="overflow-x-auto rounded-2xl border border-[#eaedff] max-h-[540px] overflow-y-auto">
          <table className="w-full text-left text-[12px] border-collapse">
            <thead className="bg-[#004ac6] text-white [&_th]:!text-white font-semibold text-[11px] sticky top-0 z-10">
              <tr>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'การทดลอง' : 'Run'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'ชนิดสารทดสอบ' : 'Substance'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'ปริมาณที่ใช้' : 'Dose'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'เซ็นเซอร์ (1–8)' : 'Sensor'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'ค่าพีคสูงสุด (Peak Value)' : 'Peak Value'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'เวลาตอบสนอง t90' : 't90 (s)'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'เวลาคืนตัว t10' : 't10 (min)'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'Rs/R_clean (เทียบ=1.0)' : 'Rs/R_clean'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'อัตราส่วน Rs/R0 ณ จุดพีค' : 'Rs/R0 at Peak'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eaedff] text-[#131b2e] font-mono">
              {singleRuns.map((run) =>
                run.sensors.map((s, sIdx) => {
                  let rsRclean = s.ratioStr || '-';
                  let rsR0 = '-';
                  const hasPeak = s.peak != null && s.peak !== '' && s.peak !== '—';
                  const hasBase = s.base != null && Number.isFinite(Number(s.base)) && Number(s.base) > 0;
                  if (s.cleanRatio && hasPeak && Number.isFinite(Number(s.peak))) {
                    const rsp = adcToRs(Number(s.peak), s.id);
                    const rc = hasBase ? adcToRs(Number(s.base), s.id) : 0;
                    const r0 = rc > 0 ? rc / s.cleanRatio : 0;
                    rsRclean = rc > 0 ? (rsp / rc).toFixed(3) : '—';
                    rsR0 = r0 > 0 ? (rsp / r0).toFixed(2) : '—';
                  }
                  return (
                    <tr
                      key={`${run.runId}-${s.id}`}
                      className={`${sIdx === 0 ? 'border-t-2 border-[#004ac6]/30' : ''} hover:bg-[#f8f9ff]`}
                    >
                      <td className="py-2.5 px-3 font-sans font-bold text-[#004ac6]">{sIdx === 0 ? run.runId : ''}</td>
                      <td className="py-2.5 px-3 font-sans font-semibold">{sIdx === 0 ? (isThai ? run.substanceTh : run.substanceEn) : ''}</td>
                      <td className="py-2.5 px-3 font-sans text-[#505f76]">{sIdx === 0 ? (isThai ? run.dose : (run.doseEn || run.dose)) : ''}</td>
                      <td className="py-2.5 px-3 font-sans font-semibold text-[#131b2e]">{s.id}</td>
                      <td className="py-2.5 px-3 font-bold text-[#ba1a1a]">
                        {!hasPeak ? '—' : (s.cleanRatio ? `ADC = ${s.peak}` : s.peak)}
                      </td>
                      <td className="py-2.5 px-3">{s.t90 !== '-' ? (isThai ? `${s.t90} วินาที` : `${s.t90} s`) : '-'}</td>
                      <td className="py-2.5 px-3">{s.t10 !== '-' ? (isThai ? `${s.t10} นาที` : `${s.t10} min`) : '-'}</td>
                      <td className="py-2.5 px-3 font-bold text-[#004ac6]">{rsRclean}</td>
                      <td className="py-2.5 px-3 font-semibold">{rsR0}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* ─── SHEET 3: ตารางที่ 3 บันทึกผลการทดสอบสารผสมจำลองโรงงาน ─── */}
      {activeSheet === 'table3' && (
        <div className="overflow-x-auto rounded-2xl border border-[#eaedff]">
          <table className="w-full text-left text-[12px] border-collapse">
            <thead className="bg-[#004ac6] text-white [&_th]:!text-white font-semibold text-[11px]">
              <tr>
                <th style={{ color: '#ffffff' }} className="py-3 px-3.5 !text-white">{isThai ? 'การทดลอง' : 'Mix'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3.5 !text-white">{isThai ? 'ชนิดสารผสม' : 'Mixture'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3.5 !text-white">{isThai ? 'สัดส่วนที่ใช้' : 'Ratio'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-4 !text-white">{isThai ? 'พฤติกรรมการตอบสนองของเซ็นเซอร์ (ครบ 8 ตัว)' : '8-Sensor Response Behavior'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3.5 !text-white">{isThai ? 'ผลการเปรียบเทียบกับสารเดี่ยว' : 'Comparison vs Single'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3.5 !text-white">{isThai ? 'ผลการแจ้งเตือนของระบบ' : 'Alert Trigger'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eaedff] text-[#131b2e]">
              {mixRuns.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-[#505f76] text-[13px]">
                    {isThai ? 'ยังไม่มีข้อมูลการทดสอบสารผสมที่บันทึกจากเซนเซอร์จริง' : 'No recorded mixture experiments from live sensors yet'}
                  </td>
                </tr>
              ) : mixRuns.map((m) => (
                <tr key={m.mixId} className="hover:bg-[#f8f9ff] align-top">
                  <td className="py-3.5 px-3.5 font-bold text-[#004ac6]">{m.mixId}</td>
                  <td className="py-3.5 px-3.5 font-semibold">{isThai ? m.nameTh : m.nameEn}</td>
                  <td className="py-3.5 px-3.5 font-mono text-xs">{isThai ? m.dose : m.doseEn}</td>
                  <td className="py-3.5 px-4 font-mono text-xs space-y-1">
                    <div>• <b>PMS5003:</b> {m.pms}</div>
                    <div>• <b>CCS811:</b> {m.ccs}</div>
                    <div>• <b>MQ Array:</b> {m.mqs}</div>
                    <div>• <b>MiCS-6814:</b> {m.mics}</div>
                    <div>• <b>DHT22:</b> {m.dht}</div>
                  </td>
                  <td className="py-3.5 px-3.5 text-xs font-medium text-emerald-800">{isThai ? m.compare : m.compareEn}</td>
                  <td className="py-3.5 px-3.5">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold">
                      {isThai ? m.alert : m.alertEn}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ─── SHEET 4: ตารางที่ 4 & 4.1 เมทริกซ์ตรวจสอบการคืนตัวของเซนเซอร์ทั้ง 8 ตัว ─── */}
      {activeSheet === 'table4' && (
        <div className="overflow-x-auto rounded-2xl border border-[#eaedff]">
          <table className="w-full text-left text-[12px] border-collapse">
            <thead className="bg-[#004ac6] text-white [&_th]:!text-white font-semibold text-[11px]">
              <tr>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'ลำดับ' : '#'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3.5 !text-white">{isThai ? 'เซ็นเซอร์ (Sensor 1–8)' : 'Sensor'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'หน่วยวัด' : 'Unit'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'ค่า Baseline เริ่มต้น (t0 ตารางที่ 1)' : 'Initial Baseline (t0)'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'ค่าหลัง Run 1 (สีฝุ่น)' : 'After Run 1 (Dust)'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'ค่าหลัง Run 2 (แอลกอฮอล์)' : 'After Run 2 (Alcohol)'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'ค่าหลัง Run 3 (ทินเนอร์)' : 'After Run 3 (Thinner)'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'ค่าหลัง Run 4 (แอมโมเนีย)' : 'After Run 4 (Ammonia)'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3 !text-white">{isThai ? 'เกณฑ์ ±5%' : 'Criteria'}</th>
                <th style={{ color: '#ffffff' }} className="py-3 px-3.5 text-center !text-white">{isThai ? 'สถานะเกต' : 'Gate Status'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eaedff] text-[#131b2e] font-mono">
              {gateMatrix.map((g) => (
                <tr key={g.idx} className="hover:bg-[#f8f9ff]">
                  <td className="py-3 px-3 font-bold">{g.idx}</td>
                  <td className="py-3 px-3.5 font-sans font-semibold text-[#004ac6]">{g.name}</td>
                  <td className="py-3 px-3 text-[#505f76]">{g.unit}</td>
                  <td className="py-3 px-3 font-bold">{g.t0}</td>
                  <td className="py-3 px-3">{g.r1}</td>
                  <td className="py-3 px-3">{g.r2}</td>
                  <td className="py-3 px-3 text-amber-800 font-semibold">{g.r3}</td>
                  <td className="py-3 px-3">{g.r4}</td>
                  <td className="py-3 px-3 text-xs text-[#505f76]">{isThai ? g.limit : g.limitEn}</td>
                  <td className="py-3 px-3.5 text-center font-sans">
                    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${
                      g.hasData
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}>
                      <CheckCircle2 size={12} />
                      <span>{isThai ? g.status : g.statusEn}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ─── SHEET 5: ตารางชุดข้อมูล Time-Series พร้อมเทรนโมเดล AI (ML Training Dataset) ─── */}
      {activeSheet === 'ml' && (
        <div className="overflow-x-auto rounded-2xl border border-[#eaedff] max-h-[460px] overflow-y-auto">
          <table className="w-full text-left text-[11px] border-collapse font-mono">
            <thead className="bg-[#004ac6] text-white [&_th]:!text-white font-semibold sticky top-0 z-10">
              <tr>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2.5 !text-white">sample_id</th>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2.5 !text-white">label</th>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2.5 !text-white">stage</th>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2 !text-white">t(s)</th>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2 !text-white">temp</th>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2 !text-white">rh</th>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2 !text-white">pm25</th>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2 !text-white">pm10</th>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2 !text-white">tvoc</th>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2 !text-white">eco2</th>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2 !text-white">mq3</th>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2 !text-white">mq135</th>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2 !text-white">mq2</th>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2 !text-white">mq8</th>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2 !text-white">mics_co</th>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2 !text-white">no2</th>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2 !text-white">nh3</th>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2 !text-white">mq3_Rs/R0</th>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2 !text-white">mq135_Rs/R0</th>
                <th style={{ color: '#ffffff' }} className="py-2.5 px-2 !text-white">Fans(G26/4)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eaedff] text-[#131b2e]">
              {mlRows.length === 0 ? (
                <tr>
                  <td colSpan={20} className="py-8 px-4 text-center font-sans text-[#505f76] text-[13px]">
                    {isThai
                      ? 'ยังไม่มีเฟรมข้อมูล ML ที่บันทึกจากเซนเซอร์จริง กดปุ่ม "+ เฟรมเทรน AI" ด้านบนเพื่อบันทึกค่าสด'
                      : 'No live ML frames captured yet. Click "+ ML Frame" above to capture live sensor telemetry.'}
                  </td>
                </tr>
              ) : mlRows.map((r) => (
                <tr key={r.sample_id} className="hover:bg-[#f8f9ff]">
                  <td className="py-2 px-2.5 font-bold text-[#004ac6]">{r.sample_id}</td>
                  <td className="py-2 px-2.5">
                    <span className="px-2 py-0.5 rounded-md bg-[#e2e7ff] text-[#004ac6] font-bold text-[10px]">
                      {r.label}
                    </span>
                  </td>
                  <td className="py-2 px-2.5 text-[#505f76]">{r.stage}</td>
                  <td className="py-2 px-2">{r.elapsed_sec}s</td>
                  <td className="py-2 px-2">{r.temp}</td>
                  <td className="py-2 px-2">{r.rh}</td>
                  <td className="py-2 px-2 font-bold">{r.pm25}</td>
                  <td className="py-2 px-2">{r.pm10}</td>
                  <td className="py-2 px-2 font-bold">{r.tvoc}</td>
                  <td className="py-2 px-2">{r.eco2}</td>
                  <td className="py-2 px-2 font-bold text-[#ba1a1a]">{r.mq3}</td>
                  <td className="py-2 px-2 font-bold text-[#ba1a1a]">{r.mq135}</td>
                  <td className="py-2 px-2">{r.mq2}</td>
                  <td className="py-2 px-2">{r.mq8}</td>
                  <td className="py-2 px-2">{r.mics_co}</td>
                  <td className="py-2 px-2">{r.no2}</td>
                  <td className="py-2 px-2">{r.nh3}</td>
                  <td className="py-2 px-2 text-[#004ac6] font-semibold">{r.mq3_rs_r0}</td>
                  <td className="py-2 px-2 text-[#004ac6] font-semibold">{r.mq135_rs_r0}</td>
                  <td className="py-2 px-2">
                    {r.fan2_gpio26}/{r.fan3_gpio4}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
