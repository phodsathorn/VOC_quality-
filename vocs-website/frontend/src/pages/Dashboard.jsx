import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import DashboardSkeleton from '../components/DashboardSkeleton';
import { AQI_LEVELS, aqiScalePercent, calculatePm25Aqi, getAqiCategory } from '../components/ui';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useLive } from '../context/LiveContext';
import { useSettings } from '../context/SettingsContext';
import apiClient from '../services/apiClient';
import {
  formatOfflineAlertMessage,
  isOfflineAlert,
  isOpenAlertStatus,
} from '../utils/offlineAlertFormat';
import { countActiveFans, INSTALLED_FAN_COUNT } from '../utils/fanState';
import { buildProbe } from '../utils/probeStatus';
import { convertAllToPpm, formatPpm } from '../utils/ppmConverter';

import TelemetryDrawer from './dashboard/TelemetryDrawer';
import SolventRadarModal from './dashboard/SolventRadarModal';

const HISTORY_POLL_MS = 60000;

export default function Dashboard() {
  const { t, isThai } = useLanguage();
  const { user } = useAuth();
  const { liveData, alerts: liveAlerts, isDeviceOnline, loading: liveLoading, refreshLive } = useLive();
  const { thresholds: settingsThresholds } = useSettings();
  const userRole = user?.role || 'viewer';
  const canControlFans = ['admin', 'engineer', 'operator'].includes(userRole);
  const canViewAlerts = userRole !== 'viewer';
  const [chartMetric, setChartMetric] = useState('tvoc');
  const [fanError, setFanError] = useState(null);
  const [fanBusy, setFanBusy] = useState(false);
  const [history, setHistory] = useState([]);
  const [isColdStarting, setIsColdStarting] = useState(false);
  const coldStartTimerRef = useRef(null);
  const [alertNowMs, setAlertNowMs] = useState(() => Date.now());

  const data = liveData;
  const alerts = Array.isArray(liveAlerts) ? liveAlerts : [];

  const hasLiveOfflineAlert = useMemo(
    () =>
      Array.isArray(alerts) &&
      alerts.slice(0, 3).some((a) => isOfflineAlert(a) && isOpenAlertStatus(a.status)),
    [alerts]
  );

  useEffect(() => {
    if (!hasLiveOfflineAlert) return undefined;
    const id = setInterval(() => setAlertNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [hasLiveOfflineAlert]);

  // Sub-states: Drawer & Modal (Closed by default)
  const [isTelemetryDrawerOpen, setIsTelemetryDrawerOpen] = useState(() => {
    try {
      const saved = localStorage.getItem('voc_drawer_open');
      return saved !== null ? saved === 'true' : false;
    } catch {
      return false;
    }
  });
  const [isRadarModalOpen, setIsRadarModalOpen] = useState(false);

  const toggleTelemetryDrawer = (open) => {
    setIsTelemetryDrawerOpen(open);
    try {
      localStorage.setItem('voc_drawer_open', String(open));
    } catch {
      // ignore
    }
  };

  const boxId = 'BOX-001';

  useEffect(() => {
    if (!data && liveLoading) {
      coldStartTimerRef.current = setTimeout(() => {
        setIsColdStarting(true);
      }, 2500);
    } else {
      if (coldStartTimerRef.current) clearTimeout(coldStartTimerRef.current);
      setIsColdStarting(false);
    }
    return () => {
      if (coldStartTimerRef.current) clearTimeout(coldStartTimerRef.current);
    };
  }, [data, liveLoading]);

  const fetchHistory = useCallback(async () => {
    try {
      const res = await apiClient.get(`/api/dashboard/history?box_id=${boxId}&range=24h`);
      if (Array.isArray(res)) {
        setHistory(res);
      }
    } catch (err) {
      console.warn('Dashboard 24h history fetch issue:', err);
    }
  }, [boxId]);

  useEffect(() => {
    fetchHistory();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchHistory();
      }
    }, HISTORY_POLL_MS);
    return () => clearInterval(timer);
  }, [fetchHistory]);

  // Extract core metrics (Safe optional chaining before any early return)
  const reading = useMemo(() => {
    const env = data?.environment || {};
    const sensors = data?.sensors || {};
    return {
      ...(data?.latest_reading || {}),
      ...env,
      ...sensors,
      tvoc: env.tvoc ?? data?.latest_reading?.tvoc,
      eco2: env.eco2 ?? data?.latest_reading?.eco2,
      pm25: env.pm25 ?? data?.latest_reading?.pm25,
      temp: env.temp ?? data?.latest_reading?.temp,
      rh: env.rh ?? data?.latest_reading?.rh,
      mq3: sensors.mq3 ?? data?.latest_reading?.mq3,
      mq2: sensors.mq2 ?? data?.latest_reading?.mq2,
      mq135: sensors.mq135 ?? data?.latest_reading?.mq135,
      mq8: sensors.mq8 ?? data?.latest_reading?.mq8,
      mics_co: sensors.mics_co ?? data?.latest_reading?.mics_co,
      no2: sensors.no2 ?? data?.latest_reading?.no2,
      nh3: sensors.nh3 ?? data?.latest_reading?.nh3,
      recorded_at:
        data?.latest_reading?.recorded_at ||
        data?.recorded_at ||
        (data?.sensor_health?.checked_at
          ? new Date(data.sensor_health.checked_at * 1000).toISOString()
          : null),
    };
  }, [data]);

  const isOnline = isDeviceOnline;
  const isStale = data?.is_stale ?? !isOnline;
  // Old values stay visible, but must not be shown with a current status.
  const notLive = !isOnline || isStale;
  const staleLabel = isThai ? 'ข้อมูลค้าง' : 'Stale';
  const dataAgeSec = data?.data_age_seconds;

  const fansState = data?.fans || data?.fan || { fan2: false, fan3: false };
  const activeFanCount = countActiveFans(fansState);

  async function handleQuickToggleFan(fanKey) {
    if (!canControlFans || fanBusy) return;
    setFanBusy(true);
    setFanError(null);
    const nextFans = {
      fan2: fanKey === 'fan2' ? !fansState.fan2 : Boolean(fansState.fan2),
      fan3: fanKey === 'fan3' ? !fansState.fan3 : Boolean(fansState.fan3),
      auto_mode: false,
      preset: 'DASHBOARD_TOGGLE',
    };
    try {
      await apiClient.post('/api/devices/BOX-001/fans', nextFans);
      await refreshLive();
    } catch (err) {
      console.warn('Quick fan toggle notice:', err);
      setFanError(
        err?.message || (isThai ? 'ไม่สามารถสั่งงานพัดลมได้' : 'Failed to toggle fan')
      );
      setTimeout(() => setFanError(null), 4000);
    } finally {
      setFanBusy(false);
    }
  }

  const formattedDataAge = useMemo(() => {
    if (dataAgeSec == null) return null;
    if (dataAgeSec < 60) return isThai ? `${Math.round(dataAgeSec)} วินาทีที่แล้ว` : `${Math.round(dataAgeSec)}s ago`;
    if (dataAgeSec < 3600) return isThai ? `${Math.round(dataAgeSec / 60)} นาทีที่แล้ว` : `${Math.round(dataAgeSec / 60)}m ago`;
    if (dataAgeSec < 86400) return isThai ? `${Math.round(dataAgeSec / 3600)} ชั่วโมงที่แล้ว` : `${Math.round(dataAgeSec / 3600)}h ago`;
    return isThai ? `${Math.round(dataAgeSec / 86400)} วันที่แล้ว` : `${Math.round(dataAgeSec / 86400)}d ago`;
  }, [dataAgeSec, isThai]);

  const rawPm25 = reading.pm25;
  const isPm25Fault = rawPm25 != null && rawPm25 < 0;
  const pm25Value = isPm25Fault ? null : (rawPm25 != null ? rawPm25 : null);
  const backendAqi = data?.aqi;
  const currentAqi = isPm25Fault
    ? null
    : (backendAqi?.value ?? calculatePm25Aqi(pm25Value));
  const aqiCategory = getAqiCategory(currentAqi);

  const tvocValue = reading.tvoc != null ? Math.round(reading.tvoc) : null;

  // Real AI prediction from backend (no fabricated fallback percentages)
  const detectedLabel = data?.ai_detection?.prediction
    ? String(data.ai_detection.prediction).toUpperCase()
    : null;
  const solventMatch =
    data?.ai_detection?.confidence != null
      ? Math.round(Number(data.ai_detection.confidence))
      : null;

  // Dynamic 6-channel sensor radar from backend radar_points (empty when offline/unavailable)
  const sensorRadarPoints = useMemo(() => {
    const pts = Array.isArray(data?.radar_points) ? data.radar_points : [];
    if (pts.length === 0) return [];
    const maxR = 55;
    const cx = 80;
    const cy = 80;
    return pts.map((p, i) => {
      const norm = Math.min(0.95, Math.max(0.15, (Number(p?.normalized ?? 0) || 0) / 100));
      const angle = -Math.PI / 2 + (i * Math.PI) / 3;
      return {
        x: (cx + maxR * norm * Math.cos(angle)).toFixed(1),
        y: (cy + maxR * norm * Math.sin(angle)).toFixed(1),
        label: p?.label || p?.channel || '',
      };
    });
  }, [data]);

  // Real compound distribution from backend (empty when offline/unavailable)
  const compoundDistribution = useMemo(() => {
    const dist = Array.isArray(data?.compound_distribution) ? data.compound_distribution : [];
    if (dist.length === 0) return [];
    const nameThMap = {
      'Alcohol / Solvent': 'แอลกอฮอล์ / ตัวทำละลาย',
      'Ammonia / VOC': 'แอมโมเนีย / สารระเหย',
      'Combustibles / Smoke': 'ก๊าซไวไฟ / ควัน',
      'Hydrogen (H2)': 'ก๊าซไฮโดรเจน (H₂)',
      'CO / NO2 / NH3': 'CO / NO₂ / NH₃',
    };
    const colors = ['bg-[#004ac6]', 'bg-[#3b82f6]', 'bg-[#8faee0]', 'bg-[#b7c8e1]', 'bg-[#c3c6d7]'];
    return dist.slice(0, 3).map((item, idx) => ({
      nameEn: item.compound,
      nameTh: nameThMap[item.compound] || item.compound,
      pct: Math.round(Number(item.percentage ?? 0)),
      color: colors[idx % colors.length],
    }));
  }, [data]);

  const aqiPipPercent = aqiScalePercent(currentAqi);

  const getLimit = useCallback(
    (key, fallbackWarn, fallbackCrit) => {
      const ps = data?.probe_statuses?.[key];
      const st = settingsThresholds?.[key];
      const warn = ps?.warn ?? st?.warn ?? fallbackWarn;
      const crit = ps?.critical ?? st?.crit ?? fallbackCrit;
      return { warn, crit };
    },
    [data?.probe_statuses, settingsThresholds]
  );

  const tvocLimits = getLimit('tvoc', 220, 660);
  const eco2Limits = getLimit('eco2', 1000, 2000);
  const pm25Limits = getLimit('pm25', 37.5, 75);
  const mq135Limits = getLimit('mq135', 900, 1450);
  const mq3Limits = getLimit('mq3', 1000, 1700);
  const mq2Limits = getLimit('mq2', 1050, 1650);
  const mq8Limits = getLimit('mq8', 1350, 2000);
  const micsCoLimits = getLimit('mics', 2250, 1600);
  const no2Limits = getLimit('no2', 2750, 2980);
  const nh3Limits = getLimit('nh3', 1000, 520);

  // Estimated ppm conversion for all 7 analog gas channels (MQ-2/3/8/135 & MiCS-6814 CO/NO2/NH3)
  const ppmEstimates = useMemo(
    () =>
      convertAllToPpm({
        mq2: reading.mq2,
        mq3: reading.mq3,
        mq8: reading.mq8,
        mq135: reading.mq135,
        mics_co: reading.mics_co,
        no2: reading.no2,
        nh3: reading.nh3,
      }),
    [reading.mq2, reading.mq3, reading.mq8, reading.mq135, reading.mics_co, reading.no2, reading.nh3]
  );

  // Real-time sensor probes array (All 12 sensor channels from 8 physical hardware modules in BOX-001)
  const allProbes = useMemo(() => {
    const makeProbe = (opts) => buildProbe({ ...opts, isThai });
    const fmtEstPpm = (key) =>
      ppmEstimates?.[key]?.ppm != null ? `~${formatPpm(ppmEstimates[key].ppm)} ppm` : null;

    return [
      makeProbe({
        id: 'CCS811 (TVOC)',
        name: 'VOC MEMS',
        target: isThai ? 'สารระเหยรวม (TVOC)' : 'Total VOCs (TVOC)',
        raw: reading.tvoc,
        unit: 'ppb',
        warn: tvocLimits.warn,
        crit: tvocLimits.crit,
        minValid: 0,
        maxValid: 2000,
        type: 'VOC MEMS',
      }),
      makeProbe({
        id: 'CCS811 (eCO₂)',
        name: 'Equivalent CO₂',
        target: isThai ? 'คาร์บอนไดออกไซด์เทียบเท่า' : 'Equivalent CO₂ (eCO₂)',
        raw: reading.eco2,
        unit: 'ppm',
        warn: eco2Limits.warn,
        crit: eco2Limits.crit,
        minValid: 400,
        maxValid: 8192,
        type: 'CO₂ Equiv',
      }),
      makeProbe({
        id: 'MQ-135',
        name: 'MOS Gas Sensor',
        target: isThai ? 'เบนซีน, ควัน, แอมโมเนีย' : 'Benzene, Smoke, Ammonia',
        raw: reading.mq135,
        unit: 'ADC',
        warn: mq135Limits.warn,
        crit: mq135Limits.crit,
        minValid: 5,
        maxValid: 4090,
        type: 'MOS Gas',
        ppmVal: fmtEstPpm('mq135'),
        ppmThresh: '50 ppm',
      }),
      makeProbe({
        id: 'MQ-3',
        name: 'MOS Gas Sensor',
        target: isThai ? 'แอลกอฮอล์, ทินเนอร์, ไอระเหย' : 'Alcohol, Thinner, Solvents',
        raw: reading.mq3,
        unit: 'ADC',
        warn: mq3Limits.warn,
        crit: mq3Limits.crit,
        minValid: 5,
        maxValid: 4090,
        type: 'MOS Gas',
        ppmVal: fmtEstPpm('mq3'),
        ppmThresh: '200 ppm',
      }),
      makeProbe({
        id: 'MQ-2',
        name: 'MOS Gas Sensor',
        target: isThai ? 'ก๊าซไวไฟ, LPG, โพรเพน, มีเทน' : 'Combustible Gas, LPG, Methane',
        raw: reading.mq2,
        unit: 'ADC',
        warn: mq2Limits.warn,
        crit: mq2Limits.crit,
        minValid: 5,
        maxValid: 4090,
        type: 'MOS Gas',
        ppmVal: fmtEstPpm('mq2'),
        ppmThresh: '1,000 ppm',
      }),
      makeProbe({
        id: 'MQ-8',
        name: 'MOS Gas Sensor',
        target: isThai ? 'ก๊าซไฮโดรเจน (H₂)' : 'Hydrogen Gas (H₂)',
        raw: reading.mq8,
        unit: 'ADC',
        warn: mq8Limits.warn,
        crit: mq8Limits.crit,
        minValid: 5,
        maxValid: 4090,
        type: 'MOS Gas',
        ppmVal: fmtEstPpm('mq8'),
        ppmThresh: '300 ppm',
      }),
      makeProbe({
        id: 'MiCS-6814 (CO)',
        name: 'Multi-Channel MEMS',
        target: isThai ? 'คาร์บอนมอนอกไซด์ (CO)' : 'Carbon Monoxide (CO)',
        raw: reading.mics_co,
        unit: 'mV',
        warn: micsCoLimits.warn,
        crit: micsCoLimits.crit,
        minValid: 5,
        maxValid: 3300,
        type: 'Multi-MEMS',
        ppmVal: fmtEstPpm('mics_co'),
        ppmThresh: '25 ppm',
      }),
      makeProbe({
        id: 'MiCS-6814 (NO₂)',
        name: 'Multi-Channel MEMS',
        target: isThai ? 'ไนโตรเจนไดออกไซด์ (NO₂)' : 'Nitrogen Dioxide (NO₂)',
        raw: reading.no2,
        unit: 'mV',
        warn: no2Limits.warn,
        crit: no2Limits.crit,
        minValid: 5,
        maxValid: 3300,
        type: 'Multi-MEMS',
        ppmVal: fmtEstPpm('no2'),
        ppmThresh: '0.25 ppm',
      }),
      makeProbe({
        id: 'MiCS-6814 (NH₃)',
        name: 'Multi-Channel MEMS',
        target: isThai ? 'แอมโมเนีย (NH₃)' : 'Ammonia (NH₃)',
        raw: reading.nh3,
        unit: 'mV',
        warn: nh3Limits.warn,
        crit: nh3Limits.crit,
        minValid: 5,
        maxValid: 3300,
        type: 'Multi-MEMS',
        ppmVal: fmtEstPpm('nh3'),
        ppmThresh: '25 ppm',
      }),
      makeProbe({
        id: 'PMS5003',
        name: 'Optical Laser Sensor',
        target: isThai ? 'ฝุ่นละอองอนุภาค (PM2.5 / PM10)' : 'Particulate Matter (PM2.5)',
        raw: reading.pm25,
        unit: 'µg/m³',
        decimals: 1,
        warn: pm25Limits.warn,
        crit: pm25Limits.crit,
        minValid: 0,
        maxValid: 1000,
        type: 'Optical Laser',
      }),
      makeProbe({
        id: 'DHT22 (Temp)',
        name: 'Capacitive / RTD',
        target: isThai ? 'อุณหภูมิในห้องเซนเซอร์' : 'Sensor Chamber Temperature',
        raw: reading.temp,
        unit: '°C',
        decimals: 1,
        warn: 38,
        crit: 45,
        minValid: -40,
        maxValid: 80,
        type: 'Capacitive/RTD',
      }),
      makeProbe({
        id: 'DHT22 (Humidity)',
        name: 'Capacitive / RTD',
        target: isThai ? 'ความชื้นสัมพัทธ์ในบรรยากาศ' : 'Relative Humidity (%RH)',
        raw: reading.rh,
        unit: '%RH',
        decimals: 1,
        warn: 75,
        crit: 85,
        minValid: 0,
        maxValid: 100,
        type: 'Capacitive/RTD',
      }),
    ];
  }, [
    reading.tvoc, reading.eco2, reading.mq135, reading.mq3,
    reading.mq2, reading.mq8, reading.mics_co, reading.no2,
    reading.nh3, reading.pm25, reading.temp, reading.rh, isThai,
    tvocLimits.warn, tvocLimits.crit, eco2Limits.warn, eco2Limits.crit,
    pm25Limits.warn, pm25Limits.crit, mq135Limits.warn, mq135Limits.crit,
    mq3Limits.warn, mq3Limits.crit, mq2Limits.warn, mq2Limits.crit,
    mq8Limits.warn, mq8Limits.crit, micsCoLimits.warn, micsCoLimits.crit,
    no2Limits.warn, no2Limits.crit, nh3Limits.warn, nh3Limits.crit, ppmEstimates,
  ]);

  const hasWarning = allProbes.some((p) => p.isWarning);
  const hasFault = allProbes.some((p) => p.isFault);

  // Build real 24h trend chart geometry from API history
  const trendChart = useMemo(() => {
    const isPm = chartMetric === 'pm25';
    const warnVal = isPm ? pm25Limits.warn : tvocLimits.warn;
    const critVal = isPm ? pm25Limits.crit : tvocLimits.crit;
    const validPoints = (Array.isArray(history) ? history : [])
      .map((item) => {
        const rawVal = isPm ? item?.pm25 : item?.tvoc;
        const val = rawVal != null ? Number(rawVal) : NaN;
        const ts = item?.recorded_at || item?.timestamp || item?.time || null;
        return Number.isFinite(val) && val >= 0 ? { val, ts } : null;
      })
      .filter(Boolean);

    const width = 700;
    const height = 160;
    const padTop = 12;
    const padBottom = 8;
    const usableH = height - padTop - padBottom;

    if (validPoints.length === 0) {
      return {
        hasData: false,
        warnVal,
        critVal,
        linePath: '',
        areaPath: '',
        lastPoint: null,
        warnY: 76,
        critY: 36,
        axisLabels: [],
      };
    }

    const maxDataVal = validPoints.reduce((mx, p) => Math.max(mx, p.val), 0);
    const yMax = Math.max(critVal * 1.25, maxDataVal * 1.15, 10);
    const toY = (v) => Number((padTop + usableH * (1 - Math.min(v, yMax) / yMax)).toFixed(1));

    const coords =
      validPoints.length === 1
        ? [
            { x: 0, y: toY(validPoints[0].val) },
            { x: width, y: toY(validPoints[0].val) },
          ]
        : validPoints.map((p, i) => ({
            x: Number(((i / (validPoints.length - 1)) * width).toFixed(1)),
            y: toY(p.val),
          }));

    const linePath = coords
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x},${pt.y}`)
      .join(' ');
    const lastPoint = coords[coords.length - 1];
    const areaPath = `${linePath} L ${lastPoint.x},${height} L ${coords[0].x},${height} Z`;

    // Build 5 evenly spaced axis labels
    const formatTick = (ts) => {
      if (!ts) return '';
      const d = new Date(ts);
      if (isNaN(d.getTime())) return String(ts).slice(0, 5);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    };
    const idxs = [0, 0.25, 0.5, 0.75].map((f) =>
      Math.min(validPoints.length - 1, Math.floor(f * (validPoints.length - 1)))
    );
    const axisLabels = idxs.map((i) => formatTick(validPoints[i]?.ts) || '—');

    return {
      hasData: true,
      warnVal,
      critVal,
      linePath,
      areaPath,
      lastPoint,
      warnY: toY(warnVal),
      critY: toY(critVal),
      axisLabels,
    };
  }, [history, chartMetric, pm25Limits.warn, pm25Limits.crit, tvocLimits.warn, tvocLimits.crit]);

  if (!data) {
    return <DashboardSkeleton isColdStarting={isColdStarting} onRetry={() => refreshLive()} />;
  }

  // Safe alert time parser without fabricating "Today" for older dates
  const formatAlertTime = (rawTime) => {
    if (!rawTime) return '—';
    if (typeof rawTime === 'string' && /^\d{2}:\d{2}(:\d{2})?$/.test(rawTime.trim())) {
      return rawTime.trim().slice(0, 5);
    }
    const d = new Date(rawTime);
    if (isNaN(d.getTime())) return '—';
    const now = new Date();
    const isToday =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (isToday) {
      return isThai ? `${timeStr} วันนี้` : `${timeStr} Today`;
    }
    return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${timeStr}`;
  };

  // Recent alerts formatted (No fake fallback alerts when live alerts list is empty)
  const displayAlerts = alerts && alerts.length > 0
    ? alerts.slice(0, 3).map((a, idx) => ({
        id: a.id || idx,
        color: a.level === 'Critical' ? '#ba1a1a' : a.level === 'High' ? '#F59E0B' : '#00CC66',
        text: formatOfflineAlertMessage(a, { nowMs: alertNowMs, isThai }) || a.title || (isThai ? 'เหตุการณ์แจ้งเตือนระบบ' : 'System alert event'),
        time: formatAlertTime(a.created_at || a.time || a.timestamp),
      }))
    : [];

  const hasEco2 = Number.isFinite(reading.eco2);
  const eco2AboveTarget = hasEco2 && reading.eco2 >= eco2Limits.warn;

  return (
    <div className="flex flex-col gap-5 sm:gap-6 2xl:gap-8 w-full">
      {/* ── Offline / Stale Telemetry Warning Banner (Phase 5A) ── */}
      {(!isOnline || isStale) && (
        <div className="w-full bg-amber-50 border-2 border-amber-300 text-amber-900 rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start sm:items-center gap-3">
            <span className="flex h-3.5 w-3.5 relative mt-1 sm:mt-0">
              <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-amber-500" />
            </span>
            <div>
              <div className="font-bold text-[15px] sm:text-[16px] flex items-center gap-2 flex-wrap">
                <span>{isThai ? '⚠️ กล่องเซนเซอร์ออฟไลน์ — ข้อมูลที่แสดงไม่ใช่ข้อมูลสด' : '⚠️ Device Offline — Stale Telemetry Displayed'}</span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-200 text-amber-900">
                  {isOnline ? (isThai ? 'ข้อมูลค้าง' : 'STALE') : (isThai ? 'ออฟไลน์' : 'OFFLINE')}
                </span>
              </div>
              <p className="text-[12px] sm:text-[13px] text-amber-800 mt-0.5">
                {isThai
                  ? `กล่อง ${boxId} ขาดการส่งสัญญาณ ${formattedDataAge ? `(ข้อมูลล่าสุดเมื่อ ${formattedDataAge})` : ''} กรุณาตรวจสอบไฟเลี้ยงและสัญญาณ Wi-Fi หน้างาน`
                  : `Gateway ${boxId} has not transmitted telemetry ${formattedDataAge ? `(last recorded ${formattedDataAge})` : ''}. Please inspect hardware power and network connectivity.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => refreshLive()}
            className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-[12px] font-bold shrink-0 transition shadow-xs cursor-pointer"
          >
            {isThai ? 'ดึงข้อมูลใหม่' : 'Refresh'}
          </button>
        </div>
      )}

      {/* ── Block 1: 4-Metric Primary Telemetry Row (Matching Stitch AI 1:1) ── */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 sm:gap-6">
        {/* Card 1: Air Quality Index */}
        <div
          onClick={() => toggleTelemetryDrawer(true)}
          className="min-w-0 bg-white rounded-3xl 2xl:rounded-[2rem] p-5 2xl:p-7 flex flex-col justify-between gap-4 min-h-[210px] 2xl:min-h-[230px] relative overflow-hidden cursor-pointer hover:shadow-md transition-all group"
        >
          {/* Top Row: Label + Badge */}
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold text-[#505f76] uppercase tracking-wider">
                {t('airQuality', 'Air Quality')}
              </span>
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] font-semibold ${
                isPm25Fault
                  ? 'bg-rose-100 text-rose-700'
                  : (!isOnline || isStale)
                    ? 'bg-amber-100 text-amber-800'
                    : 'text-[#131b2e] bg-[#eaedff]'
              }`}>
                <span
                  className={`w-2 h-2 rounded-full ${isPm25Fault ? 'bg-rose-600' : (!isOnline || isStale) ? 'bg-amber-500' : 'bg-slate-400'}`}
                  style={!isPm25Fault && isOnline && !isStale && aqiCategory ? { backgroundColor: aqiCategory.color } : undefined}
                />
                {isPm25Fault
                  ? (isThai ? 'เซนเซอร์มีปัญหา' : 'Sensor Fault')
                  : (!isOnline || isStale)
                    ? (isThai ? 'ข้อมูลค้าง' : 'Stale')
                    : currentAqi != null
                      ? (isThai ? aqiCategory?.labelTh : aqiCategory?.labelEn)
                      : (isThai ? 'ไม่มีข้อมูล' : 'No data')}
              </span>
            </div>
            <span className="text-[11px] text-[#505f76]">
              {isThai
                ? 'AQI ไทย (โดยประมาณ) จากค่า PM2.5 ล่าสุด ไม่ใช่ค่าเฉลี่ย 24 ชม.'
                : 'Thai AQI (estimate) from the latest PM2.5 reading, not a 24 h average'}
            </span>
          </div>

          {/* Center Metric */}
          <div className="flex items-baseline">
            <span className={`text-[56px] font-bold leading-none tracking-tight ${isPm25Fault ? 'text-rose-600' : 'text-[#131b2e]'}`}>
              {isPm25Fault ? (isThai ? 'ผิดปกติ' : 'FAULT') : (currentAqi ?? '—')}
            </span>
          </div>

          {/* Thai AQI scale: five equal segments */}
          <div className="flex flex-col gap-1.5">
            <div className="relative w-full h-1.5 rounded-full bg-[#eaedff] overflow-visible">
              <div className="absolute inset-0 rounded-full overflow-hidden flex">
                {AQI_LEVELS.map((l) => (
                  <div key={l.level} className="h-full flex-1" style={{ backgroundColor: l.color }} />
                ))}
              </div>
              {aqiPipPercent != null && (
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 bg-white rounded-full shadow-md flex items-center justify-center"
                  style={{ left: `${aqiPipPercent}%` }}
                >
                  <div className="w-1.5 h-1.5 rounded-full bg-[#131b2e]" />
                </div>
              )}
            </div>
            <div className="relative h-4 text-[11px] text-[#505f76] font-medium tracking-wide">
              <span className="absolute left-0">0</span>
              {[25, 50, 100, 200].map((edge, i) => (
                <span key={edge} className="absolute -translate-x-1/2" style={{ left: `${(i + 1) * 20}%` }}>{edge}</span>
              ))}
            </div>
            <div className="flex items-center justify-between text-[11px] text-[#505f76] pt-0.5">
              <span>
                PM2.5 {isPm25Fault ? (isThai ? 'อ่านค่าผิดพลาด' : 'Read Error') : (pm25Value != null ? `${Math.round(pm25Value)} µg/m³` : '—')}
              </span>
              <span className={`inline-flex items-center gap-1 font-medium ${
                isPm25Fault ? 'text-rose-600' : (!isOnline || isStale) ? 'text-amber-700' : 'text-[#505f76]'
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${isPm25Fault ? 'bg-rose-500' : (!isOnline || isStale) ? 'bg-amber-500' : 'bg-[#004ac6]'}`} />
                {isPm25Fault
                  ? (isThai ? 'เซนเซอร์เสีย' : 'Fault')
                  : (!isOnline || isStale)
                    ? (isThai ? 'ไม่เป็นปัจจุบัน' : 'Unverified')
                    : (isThai ? 'ค่าล่าสุด' : 'Latest')}
              </span>
            </div>
          </div>
        </div>

        {/* Card 2: TVOC Real-time Concentration */}
        <div
          onClick={() => toggleTelemetryDrawer(true)}
          className="min-w-0 bg-white rounded-3xl 2xl:rounded-[2rem] p-5 2xl:p-7 flex flex-col justify-between gap-4 min-h-[210px] 2xl:min-h-[230px] relative overflow-hidden cursor-pointer hover:shadow-md transition-all group"
          id="tvocCard"
        >
          {/* Top Row: Label + Sensor Icon */}
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold text-[#505f76] uppercase tracking-wider">
                {t('tvoc', 'TVOC')}
              </span>
              <svg className="w-[18px] h-[18px] text-[#505f76]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 18h.01M7.8 14.5a6 6 0 0 1 8.4 0M4.93 11.64a10 10 0 0 1 14.14 0" />
              </svg>
            </div>
            <span className="text-[11px] text-[#505f76]">
              {isThai ? 'แหล่งข้อมูล: CCS811 (TVOC)' : 'Source: CCS811 (TVOC)'}
              {notLive && <span className="text-amber-700 font-semibold"> · {staleLabel}</span>}
            </span>
          </div>

          {/* Center Metric */}
          <div className="flex items-baseline gap-2">
            <span className="text-[44px] sm:text-[52px] xl:text-[56px] font-bold text-[#131b2e] leading-none tracking-tight">
              {tvocValue ?? '—'}
            </span>
            <span className="text-[18px] sm:text-[20px] font-semibold text-[#505f76]">ppb</span>
          </div>

          {/* Bottom Descriptor */}
          <div>
            <span className="text-[14px] text-[#505f76]">
              {isThai ? `เกณฑ์ปกติ: ต่ำกว่า ${tvocLimits.warn} ppb` : `Normal range under ${tvocLimits.warn} ppb`}
            </span>
          </div>
        </div>

        {/* Card 3: Fan State & Control (GPIO 26 exhaust, GPIO 4 intake) */}
        <div className="min-w-0 bg-white rounded-3xl 2xl:rounded-[2rem] p-5 2xl:p-7 flex flex-col justify-between gap-3 min-h-[210px] 2xl:min-h-[230px] relative overflow-hidden">
          {/* Top Row: Label + Glowing Active Indicator */}
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold text-[#505f76] uppercase tracking-wider">
                {isThai ? 'ระบบพัดลมระบายอากาศ' : 'VENTILATION FANS'}
              </span>
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  notLive
                    ? 'bg-slate-400'
                    : activeFanCount > 0
                    ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.6)]'
                    : 'bg-rose-500'
                }`}
              />
            </div>
            <span className="text-[11px] text-[#505f76]">
              {canControlFans
                ? (isThai ? 'แตะปุ่มด้านล่างเพื่อเปิด-ปิดพัดลมแต่ละตัว' : 'Tap below to control each ventilation fan')
                : (isThai ? 'โหมดอ่านอย่างเดียว (ไม่มีสิทธิ์ควบคุมพัดลม)' : 'Read-only view (fan control restricted)')}
            </span>
          </div>

          {/* Center Metric */}
          <div className="flex items-baseline gap-2.5">
            <span className="text-[44px] 2xl:text-[52px] font-bold text-[#131b2e] leading-none tracking-tight">
              {notLive ? '—' : activeFanCount > 0 ? (isThai ? 'เปิด' : 'ON') : (isThai ? 'ปิด' : 'OFF')}
            </span>
            <span className="text-[15px] font-semibold text-[#505f76]">
              {notLive
                ? (isThai ? 'ไม่ทราบสถานะ' : 'Status unknown')
                : `(${activeFanCount}/${INSTALLED_FAN_COUNT} ${isThai ? 'ตัว' : 'active'})`}
            </span>
          </div>

          {fanError && (
            <p className="text-[11px] text-[#ba1a1a] font-medium leading-tight">{fanError}</p>
          )}

          {/* Bottom Interactive Fan Toggle Pills (Plain-language labels for general users; pin info in tooltip) */}
          <div className="grid grid-cols-2 gap-1.5 pt-1">
            {[
              {
                key: 'fan2',
                shortLabel: isThai ? 'ระบายออก' : 'Exhaust',
                subLabel: isThai ? 'เป่าทิ้ง' : 'Vent out',
                techLabel: 'IN2 · GPIO 26',
                active: !notLive && fansState.fan2,
              },
              {
                key: 'fan3',
                shortLabel: isThai ? 'ดูดเข้า' : 'Intake',
                subLabel: isThai ? 'จากห้องวางสาร' : 'From Chamber 1',
                techLabel: 'IN3 · GPIO 4',
                active: !notLive && fansState.fan3,
              },
            ].map((f) => (
              <button
                key={f.key}
                type="button"
                aria-pressed={Boolean(f.active)}
                disabled={!canControlFans || fanBusy}
                onClick={() => handleQuickToggleFan(f.key)}
                className={`px-1.5 py-1.5 rounded-xl text-[11px] font-semibold border transition-all flex flex-col items-center justify-center gap-0.5 ${
                  canControlFans ? 'cursor-pointer' : 'cursor-not-allowed opacity-75'
                } ${
                  f.active
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80 hover:bg-emerald-100'
                    : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                }`}
                title={
                  canControlFans
                    ? (isThai ? `คลิกเพื่อเปิด-ปิด พัดลม${f.shortLabel} (${f.techLabel})` : `Toggle ${f.shortLabel} fan (${f.techLabel})`)
                    : (isThai ? `พัดลม${f.shortLabel} (${f.techLabel}) — อ่านอย่างเดียว` : `${f.shortLabel} fan (${f.techLabel}) — read-only`)
                }
              >
                <span className="flex items-center gap-1 leading-tight">
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${f.active ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                  <span>{f.shortLabel}</span>
                </span>
                <span className="text-[9.5px] opacity-75 leading-tight">{f.subLabel}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Card 4: eCO2 Estimated Concentration (Harmonized with Cards 1-3) */}
        <div className="min-w-0 bg-white rounded-3xl 2xl:rounded-[2rem] p-5 2xl:p-7 flex flex-col justify-between gap-4 min-h-[210px] 2xl:min-h-[230px] relative overflow-hidden">
          {/* Top Row: Label + Status Badge */}
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold text-[#505f76] tracking-wider">
                {isThai ? 'ก๊าซคาร์บอนไดออกไซด์ (eCO₂)' : 'eCO₂ (Estimated)'}
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] font-semibold text-[#505f76] bg-[#eaedff]">
                <span className={`w-1.5 h-1.5 shrink-0 rounded-full ${!hasEco2 ? 'bg-slate-400' : notLive ? 'bg-amber-500' : eco2AboveTarget ? 'bg-amber-500' : 'bg-emerald-500'}`} />
                {!hasEco2 ? (isThai ? 'ไม่มีข้อมูล' : 'No reading') : notLive ? staleLabel : eco2AboveTarget ? (isThai ? 'เกินเกณฑ์' : 'Above target') : (isThai ? 'ปกติ' : 'Nominal')}
              </span>
            </div>
            <span className="text-[11px] text-[#505f76]">
              {isThai ? 'แหล่งข้อมูล: CCS811 (eCO₂)' : 'Source: CCS811 (eCO₂)'}
            </span>
          </div>

          {/* Center Metric */}
          <div className="flex items-baseline gap-2">
            <span className="text-[44px] sm:text-[52px] xl:text-[56px] font-bold text-[#131b2e] leading-none tracking-tight">
              {hasEco2 ? Math.round(reading.eco2) : '--'}
            </span>
            <span className="text-[18px] sm:text-[20px] font-semibold text-[#505f76]">ppm</span>
          </div>

          {/* Bottom Descriptor */}
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${notLive || !hasEco2 ? 'bg-slate-400' : 'bg-[#00CC66]'}`} />
            <span className="text-[14px] text-[#505f76]">
              {isThai ? `เกณฑ์เป้าหมายต่ำกว่า ${eco2Limits.warn.toLocaleString()} ppm` : `Target below ${eco2Limits.warn.toLocaleString()} ppm`}
            </span>
          </div>
        </div>
      </section>

      {/* ── Block 2 & 3: Combined Analytics Grid (Trend Line + Chemical Fingerprint) ── */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Block 2: Line Chart (col-span-8) */}
        <div className="lg:col-span-8 min-w-0 bg-white rounded-3xl 2xl:rounded-[2rem] p-5 sm:p-7 2xl:p-9 flex flex-col justify-between min-h-[320px] lg:min-h-[390px] 2xl:min-h-[470px]">
          {/* Header */}
          <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
            <span className="text-[13px] font-semibold text-[#505f76] uppercase tracking-wider">
              {chartMetric === 'tvoc'
                ? t('tvocLast24h', 'TVOC, last 24 hours')
                : (isThai ? 'PM2.5 ย้อนหลัง 24 ชั่วโมง' : 'PM2.5, last 24 hours')}
            </span>
            <div className="flex items-center gap-4 flex-wrap">
              <div className="flex items-center gap-3 text-[11px] font-medium">
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#F59E0B]" />
                  <span className="text-[#F59E0B]">
                    {chartMetric === 'tvoc'
                      ? (isThai ? `เฝ้าระวัง ${tvocLimits.warn} ppb` : `Warning ${tvocLimits.warn} ppb`)
                      : (isThai ? `เฝ้าระวัง ${pm25Limits.warn} µg/m³` : `Warning ${pm25Limits.warn} µg/m³`)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#ba1a1a]" />
                  <span className="text-[#ba1a1a]">
                    {chartMetric === 'tvoc'
                      ? (isThai ? `วิกฤต ${tvocLimits.crit} ppb` : `Critical ${tvocLimits.crit} ppb`)
                      : (isThai ? `วิกฤต ${pm25Limits.crit} µg/m³` : `Critical ${pm25Limits.crit} µg/m³`)}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setChartMetric((m) => (m === 'tvoc' ? 'pm25' : 'tvoc'))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#eaedff] text-[#131b2e] text-[12px] font-medium cursor-pointer hover:bg-[#dbe1ff] transition-colors"
                title={isThai ? 'คลิกเพื่อสลับระหว่าง TVOC และ PM2.5' : 'Click to toggle between TVOC and PM2.5'}
              >
                <span>
                  {isThai
                    ? `ตัวชี้วัด: ${chartMetric === 'tvoc' ? 'TVOC' : 'PM2.5'}`
                    : `Metric: ${chartMetric === 'tvoc' ? 'TVOC' : 'PM2.5'}`}
                </span>
                <ChevronRight size={14} className="rotate-90 text-[#505f76]" />
              </button>
            </div>
          </div>

          {/* Dynamic 24h SVG Line Chart driven by live API history */}
          <div className="w-full flex-1 flex flex-col justify-end">
            {trendChart.hasData ? (
              <>
                <div className="relative w-full h-44 lg:h-56 2xl:h-64">
                  <svg className="w-full h-full overflow-visible" preserveAspectRatio="none" viewBox="0 0 700 160">
                    <defs>
                      <linearGradient id="tvocAreaGradient" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor="#2563EB" stopOpacity={0.14} />
                        <stop offset="100%" stopColor="#2563EB" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <line
                      stroke="#F59E0B"
                      strokeDasharray="4 4"
                      strokeOpacity={0.8}
                      strokeWidth={1.2}
                      x1="0"
                      x2="700"
                      y1={trendChart.warnY}
                      y2={trendChart.warnY}
                    />
                    <line
                      stroke="#EF4444"
                      strokeDasharray="4 4"
                      strokeOpacity={0.8}
                      strokeWidth={1.5}
                      x1="0"
                      x2="700"
                      y1={trendChart.critY}
                      y2={trendChart.critY}
                    />
                    <path d={trendChart.areaPath} fill="url(#tvocAreaGradient)" />
                    <path
                      d={trendChart.linePath}
                      fill="none"
                      stroke="#2563EB"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                    />
                    {trendChart.lastPoint && (
                      <>
                        <circle cx={trendChart.lastPoint.x} cy={trendChart.lastPoint.y} fill="#2563EB" r="4" />
                        <circle cx={trendChart.lastPoint.x} cy={trendChart.lastPoint.y} fill="#2563EB" opacity={0.25} r="8" />
                      </>
                    )}
                  </svg>
                </div>

                {/* Bottom Axis Time Labels from real history timestamps */}
                <div className="flex justify-between items-center pt-4 text-[12px] font-medium text-[#505f76] tabular-nums">
                  {trendChart.axisLabels.map((lbl, idx) => (
                    <span key={idx}>{lbl}</span>
                  ))}
                  <span className="text-[#004ac6] font-semibold">{isThai ? 'ตอนนี้' : 'Now'}</span>
                </div>
              </>
            ) : (
              <div className="h-44 lg:h-56 2xl:h-64 rounded-2xl bg-[#f8f9ff] border border-dashed border-[#dbe1ff] flex flex-col items-center justify-center text-center px-4">
                <p className="text-[14px] font-medium text-[#505f76]">
                  {isThai ? 'ยังไม่มีข้อมูลประวัติย้อนหลัง 24 ชั่วโมง' : 'No 24-hour history data available yet'}
                </p>
                <p className="text-[12px] text-[#8492a6] mt-1">
                  {isThai ? 'กราฟจะแสดงอัตโนมัติเมื่อกล่องเซนเซอร์ส่งข้อมูลเข้ามา' : 'Trend line will populate automatically once telemetry is recorded'}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Block 3: Fingerprint / Detected Solvent (col-span-4 matching dashboard_2) */}
        <div
          onClick={() => setIsRadarModalOpen(true)}
          className="lg:col-span-4 min-w-0 bg-white rounded-3xl 2xl:rounded-[2rem] p-5 sm:p-7 2xl:p-9 flex flex-col justify-between min-h-[320px] cursor-pointer hover:shadow-md transition-all group"
        >
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[13px] font-semibold text-[#505f76] uppercase tracking-wider">
                {isThai ? 'สารที่จำแนกได้ (ML Classifier)' : 'DETECTED SUBSTANCE'}
              </span>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[12px] font-semibold text-[#004ac6] bg-[#004ac6]/10">
                {notLive && solventMatch != null
                  ? (isThai ? `ผลก่อนออฟไลน์ ${solventMatch}%` : `Before offline: ${solventMatch}%`)
                  : solventMatch != null
                  ? (isThai ? `ความตรงกัน ${solventMatch}%` : `${solventMatch}% match`)
                  : (isThai ? 'ไม่มีข้อมูล' : 'No data')}
              </span>
            </div>
            <div className={`text-[34px] md:text-[40px] font-semibold leading-tight tracking-tight ${notLive ? 'text-[#94a3b8]' : 'text-[#131b2e]'}`}>
              {!detectedLabel
                ? '—'
                : isThai
                  ? (detectedLabel === 'ALCOHOL'
                      ? 'ไอแอลกอฮอล์'
                      : detectedLabel === 'THINNER'
                      ? 'ไอทินเนอร์'
                      : detectedLabel === 'TURPENTINE'
                      ? 'ไอน้ำมันสน'
                      : detectedLabel === 'SMOKE'
                      ? 'ควัน / การเผาไหม้'
                      : detectedLabel === 'AMBIENT'
                      ? 'บรรยากาศบริสุทธิ์'
                      : detectedLabel)
                  : (detectedLabel === 'ALCOHOL'
                      ? 'Alcohol Vapor'
                      : detectedLabel === 'THINNER'
                      ? 'Thinner Vapor'
                      : detectedLabel === 'TURPENTINE'
                      ? 'Turpentine Vapor'
                      : detectedLabel === 'SMOKE'
                      ? 'Smoke / Combustion'
                      : detectedLabel === 'AMBIENT'
                      ? 'Clean Ambient Air'
                      : detectedLabel)}
            </div>
          </div>

          {/* Clean 6-channel E-Nose Sensor Radar based on Live Hardware Readings */}
          <div className="flex items-center justify-center py-2">
            <div className="w-40 h-40">
              <svg className="w-full h-full overflow-visible" viewBox="0 0 160 160">
                {/* Concentric Hexagon Reference Grids */}
                <polygon fill="none" points="80,25 127.6,52.5 127.6,107.5 80,135 32.4,107.5 32.4,52.5" stroke="#E2E8F0" strokeWidth="1" />
                <polygon fill="none" points="80,45 110.3,62.5 110.3,97.5 80,115 49.7,97.5 49.7,62.5" stroke="#E2E8F0" strokeWidth="1" />
                <polygon fill="none" points="80,62 95.6,71 95.6,89 80,98 64.4,89 64.4,71" stroke="#E2E8F0" strokeWidth="1" />
                {/* 6 Sensor Channel Axes */}
                <line stroke="#E2E8F0" strokeWidth="1" x1="80" x2="80" y1="80" y2="25" />
                <line stroke="#E2E8F0" strokeWidth="1" x1="80" x2="127.6" y1="80" y2="52.5" />
                <line stroke="#E2E8F0" strokeWidth="1" x1="80" x2="127.6" y1="80" y2="107.5" />
                <line stroke="#E2E8F0" strokeWidth="1" x1="80" x2="80" y1="80" y2="135" />
                <line stroke="#E2E8F0" strokeWidth="1" x1="80" x2="32.4" y1="80" y2="107.5" />
                <line stroke="#E2E8F0" strokeWidth="1" x1="80" x2="32.4" y1="80" y2="52.5" />
                {sensorRadarPoints.length > 0 ? (
                  <>
                    {/* Dynamic Real Sensor Radar Profile Overlay */}
                    <polygon
                      fill="#2563EB"
                      fillOpacity="0.18"
                      points={sensorRadarPoints.map((p) => `${p.x},${p.y}`).join(' ')}
                      stroke="#2563EB"
                      strokeWidth="2"
                    />
                    {/* Dynamic Vertex Accent Points */}
                    {sensorRadarPoints.map((p, idx) => (
                      <circle key={idx} cx={p.x} cy={p.y} fill="#2563EB" r="2.5" />
                    ))}
                  </>
                ) : (
                  <text
                    x="80"
                    y="84"
                    textAnchor="middle"
                    className="fill-[#64748b] text-[10px] font-medium"
                  >
                    {isThai ? 'ไม่มีข้อมูลสด' : 'Offline'}
                  </text>
                )}
                {/* Real Hardware Sensor Axis Labels matching backend _compute_radar_points order */}
                <text className="fill-[#505f76] text-[9px] font-medium" textAnchor="middle" x="80" y="16">MQ-2</text>
                <text className="fill-[#505f76] text-[9px] font-medium" textAnchor="start" x="132" y="52">MQ-3</text>
                <text className="fill-[#505f76] text-[9px] font-medium" textAnchor="start" x="132" y="114">MQ-135</text>
                <text className="fill-[#505f76] text-[9px] font-medium" textAnchor="middle" x="80" y="147">MQ-8</text>
                <text className="fill-[#505f76] text-[9px] font-medium" textAnchor="end" x="28" y="114">MiCS-CO</text>
                <text className="fill-[#505f76] text-[9px] font-medium" textAnchor="end" x="28" y="52">MiCS-NO₂</text>
              </svg>
            </div>
          </div>

          {/* 3 Real Chemical Breakdown Progress Bars from backend compound_distribution */}
          <div className="flex flex-col gap-2.5 pt-1">
            {compoundDistribution.length > 0 ? (
              compoundDistribution.map((item, idx) => (
                <div key={idx} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className={`font-medium ${idx === 0 ? 'text-[#131b2e]' : 'text-[#434655]'}`}>
                      {isThai ? item.nameTh : item.nameEn}
                    </span>
                    <span className={`font-semibold ${idx === 0 ? 'text-[#004ac6]' : 'text-[#505f76]'}`}>
                      {item.pct}%
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#eaedff]">
                    <div
                      className={`h-full rounded-full ${item.color}`}
                      style={{ width: `${item.pct}%` }}
                    />
                  </div>
                </div>
              ))
            ) : (
              <div className="py-3 text-center text-[12px] text-[#505f76] bg-[#f8f9ff] rounded-xl border border-dashed border-[#dbe1ff]">
                {isThai ? 'ยังไม่มีข้อมูลการจำแนกสาร' : 'No compound breakdown available'}
              </div>
            )}
            <div className="flex justify-between items-center text-[11px] text-[#505f76] pt-1 border-t border-[#eaedff]">
              <span>{liveData?.ai_detection?.model || (isThai ? 'โมเดล Random Forest (เซิร์ฟเวอร์)' : 'Random Forest (Server)')}</span>
              <span className="text-[#434655] font-medium">{isThai ? 'กล่องเซนเซอร์ BOX-001' : 'Node BOX-001'}</span>
            </div>
          </div>
        </div>
      </section>

      {/* ── Block 4: Recent Alerts ── */}
      <section className="bg-white rounded-3xl 2xl:rounded-[2rem] p-5 sm:p-7 2xl:p-9">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-[20px] font-semibold text-[#131b2e]">{t('recentAlerts', 'Recent alerts')}</h2>
          {canViewAlerts && (
            <Link to="/alerts" className="text-[13px] font-semibold text-[#004ac6] hover:underline inline-flex items-center gap-1">
              <span>{t('viewAllAlerts', 'View all alerts')}</span>
              <span>→</span>
            </Link>
          )}
        </div>

        {displayAlerts.length > 0 ? (
          <div className="flex flex-col">
            {displayAlerts.map((alert, index) => (
              <div
                key={alert.id || index}
                className={`flex items-center justify-between py-3.5 ${
                  index < displayAlerts.length - 1 ? 'border-b border-[#eaedff]' : ''
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: alert.color }}
                  />
                  <span className="text-[14px] text-[#131b2e] wrap-anywhere">{alert.text}</span>
                </div>
                <span className="text-[12px] text-[#505f76] font-medium shrink-0 ml-4">
                  {alert.time}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-6 text-center text-[13px] text-[#505f76] bg-[#f8f9ff] rounded-2xl border border-dashed border-[#dbe1ff]">
            {isThai ? 'ไม่มีรายการแจ้งเตือนล่าสุด — ระบบอยู่ในสถานะปกติ' : 'No recent alerts — all channels nominal'}
          </div>
        )}
      </section>

      {/* Sub-State Right-side Drawer: Live sensor telemetry */}
      <TelemetryDrawer
        isOpen={isTelemetryDrawerOpen}
        onClose={() => toggleTelemetryDrawer(false)}
        hasWarning={hasWarning}
        hasFault={hasFault}
        allProbes={allProbes}
        reading={reading}
        boxId={boxId}
      />

      {/* Sub-State Solvent 8-Channel Radar Modal Dialog */}
      <SolventRadarModal
        isOpen={isRadarModalOpen}
        onClose={() => setIsRadarModalOpen(false)}
        solventMatch={solventMatch}
        detectedLabel={detectedLabel}
        sensors={reading}
        isOnline={isOnline}
      />
    </div>
  );
}
