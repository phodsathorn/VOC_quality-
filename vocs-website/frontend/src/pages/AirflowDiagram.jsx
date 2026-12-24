import CarbonScrubberDrawer from './airflow/CarbonScrubberDrawer';
import SensorBoxTelemetryDrawer from './airflow/SensorBoxTelemetryDrawer';
import { useState } from 'react';
import {
  Wind, ArrowRight, Radio, Thermometer, Factory, Fan, Filter, Cloud,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useLive } from '../context/LiveContext';
import { useSettings } from '../context/SettingsContext';
import { countActiveFans, INSTALLED_FAN_COUNT } from '../utils/fanState';

export default function AirflowDiagram() {
  const { isThai } = useLanguage();
  const { liveData, maintenance, isDeviceOnline, lastUpdated } = useLive();
  const { thresholds: settingsThresholds } = useSettings();

  const [viewMode, setViewMode] = useState('factory'); // 'factory' | 'sensorbox'
  const [isScrubberDrawerOpen, setIsScrubberDrawerOpen] = useState(false);
  const [showExhaustPopover, setShowExhaustPopover] = useState(true);
  const [activeTooltipDot, setActiveTooltipDot] = useState(null);
  const [isSensorBoxTelemetryOpen, setIsSensorBoxTelemetryOpen] = useState(false);

  const env = liveData?.environment || {};
  const sensors = liveData?.sensors || {};
  const fansState = liveData?.fans || liveData?.fan || { fan2: false, fan3: false };
  const activeFanCount = countActiveFans(fansState);
  const fanCountText = isDeviceOnline ? `${activeFanCount}/${INSTALLED_FAN_COUNT}` : `—/${INSTALLED_FAN_COUNT}`;
  const staleLabel = isThai ? 'ข้อมูลค้าง' : 'Stale';

  const bedTemp = env.temp != null ? Number(env.temp).toFixed(1) : null;
  const filterData = maintenance?.filter?.fiberglass ?? maintenance?.filter ?? null;
  const rawFilterHi = filterData?.hi ?? maintenance?.filter?.hi ?? null;
  const mediaPercent = rawFilterHi != null ? Math.round(Number(rawFilterHi)) : null;
  const tvocVal = env.tvoc != null ? Math.round(Number(env.tvoc)) : null;

  const tvocWarn = liveData?.probe_statuses?.tvoc?.warn ?? settingsThresholds?.tvoc?.warn ?? 200;
  const mq3Warn = liveData?.probe_statuses?.mq3?.warn ?? settingsThresholds?.mq3?.warn ?? 1200;
  const mq135Warn = liveData?.probe_statuses?.mq135?.warn ?? settingsThresholds?.mq135?.warn ?? 1200;
  const micsWarn = liveData?.probe_statuses?.mics?.warn ?? settingsThresholds?.mics?.warn ?? 450;
  const micsCrit = liveData?.probe_statuses?.mics?.critical ?? settingsThresholds?.mics?.crit ?? 300;
  const pm25Warn = liveData?.probe_statuses?.pm25?.warn ?? settingsThresholds?.pm25?.warn ?? 35;

  const sensorBoxStages = [
    {
      id: 'intake',
      name: isThai ? 'ท่อดักอากาศตัวอย่าง' : 'Intake',
      role: isThai ? 'หัววัดอากาศเข้า' : 'Sample Probe',
      value: isDeviceOnline ? (isThai ? 'เปิดรับ' : 'Active') : '—',
      metric: isThai ? 'สถานะการดูดอากาศ' : 'Aspiration Status',
      bgIcon: 'bg-[#dbe1ff] text-[#00174b]',
    },
    {
      id: 'hepa',
      name: isThai ? 'แผงกรองใยแก้ว (Paint Arrestor)' : 'Fiberglass Paint Arrestor',
      role: isThai ? 'ดักจับละอองสีและฝุ่น' : 'Overspray & PM Trap',
      value: mediaPercent != null ? `${mediaPercent}%` : '—',
      metric: isThai ? 'สุขภาพแผงกรองใยแก้ว' : 'Filter Health',
      bgIcon: 'bg-[#d3e4fe] text-[#0b1c30]',
    },
    {
      id: 'chamber',
      name: isThai ? 'ห้องตรวจวัดก๊าซ' : 'Sensor Chamber',
      role: isThai ? 'เซลล์ก๊าซ' : 'Gas Cell',
      value: isDeviceOnline ? (isThai ? 'ออนไลน์' : 'Online') : (isThai ? 'ออฟไลน์' : 'Offline'),
      metric: isThai ? 'แผงเซนเซอร์ตรวจจับ' : 'Active Matrix',
      bgIcon: 'bg-[#dbe1ff] text-[#004ac6]',
      chips: [
        `MQ-135 ${sensors.mq135 != null ? Math.round(sensors.mq135) : '—'}`,
        `MQ-3 ${sensors.mq3 != null ? Math.round(sensors.mq3) : '—'}`,
        `PM2.5 ${env.pm25 != null ? Number(env.pm25).toFixed(1) : '—'}`,
        `NO₂ ${sensors.no2 != null ? Math.round(sensors.no2) : '—'}`,
      ],
    },
    {
      id: 'mcu',
      name: isThai ? 'ไมโครคอนโทรลเลอร์' : 'Microcontroller',
      role: isThai ? 'แกนประมวลผล ESP32' : 'ESP32 Core',
      value: liveData?.firmware && liveData.firmware !== 'Unknown' ? liveData.firmware : '—',
      metric: isThai ? 'เวอร์ชันเฟิร์มแวร์' : 'Firmware',
      bgIcon: 'bg-[#d3e4fe] text-[#0b1c30]',
    },
    {
      id: 'exhaust',
      name: isThai ? 'ช่องระบายอากาศย่อย' : 'Exhaust',
      role: isThai ? 'พัดลมกล่องตรวจวัด' : 'Sensor-box fans',
      value: isDeviceOnline ? `${fanCountText} ${isThai ? 'เปิด' : 'ON'}` : '—',
      metric: isThai ? 'สถานะพัดลม' : 'Fan Channels',
      bgIcon: 'bg-[#e2e7ff] text-[#131b2e]',
    },
  ];

  // Telemetry drawer probes wired to real /api/dashboard/latest & SettingsContext thresholds
  const micsIsActiveLow = micsCrit < micsWarn;
  const probeRows = [
    {
      id: 'CCS811',
      target: isThai ? 'สารระเหยรวม (TVOC)' : 'Total VOCs (TVOC)',
      val: env.tvoc != null ? `${Math.round(Number(env.tvoc))} ppb` : '—',
      thresh: `${tvocWarn} ppb`,
      status: env.tvoc == null
        ? (isThai ? 'ไม่มีข้อมูล' : 'No data')
        : Number(env.tvoc) >= tvocWarn
          ? (isThai ? 'สูง' : 'Elevated')
          : (isThai ? 'ปกติ' : 'Normal'),
    },
    {
      id: 'MQ-3',
      target: isThai ? 'แอลกอฮอล์ และไอระเหยทินเนอร์' : 'Alcohol & Thinner Vapors',
      val: sensors.mq3 != null ? `${Math.round(Number(sensors.mq3))} ADC` : '—',
      thresh: `${mq3Warn} ADC`,
      status: sensors.mq3 == null
        ? (isThai ? 'ไม่มีข้อมูล' : 'No data')
        : Number(sensors.mq3) >= mq3Warn
          ? (isThai ? 'สูง' : 'Elevated')
          : (isThai ? 'ปกติ' : 'Normal'),
    },
    {
      id: 'MQ-135',
      target: isThai ? 'เบนซีน, ควัน, แอมโมเนีย' : 'Benzene, Smoke, NH₃',
      val: sensors.mq135 != null ? `${Math.round(Number(sensors.mq135))} ADC` : '—',
      thresh: `${mq135Warn} ADC`,
      status: sensors.mq135 == null
        ? (isThai ? 'ไม่มีข้อมูล' : 'No data')
        : Number(sensors.mq135) >= mq135Warn
          ? (isThai ? 'สูง' : 'Elevated')
          : (isThai ? 'ปกติ' : 'Normal'),
    },
    {
      id: 'MiCS-6814',
      target: isThai ? 'คาร์บอนมอนอกไซด์ (CO) และ NO₂' : 'Carbon Monoxide & NO₂',
      val: sensors.mics_co != null ? `${Math.round(Number(sensors.mics_co))} mV` : '—',
      thresh: `${micsIsActiveLow ? '≤ ' : ''}${micsWarn} mV`,
      status: sensors.mics_co == null
        ? (isThai ? 'ไม่มีข้อมูล' : 'No data')
        : (micsIsActiveLow ? Number(sensors.mics_co) <= micsWarn : Number(sensors.mics_co) >= micsWarn)
          ? (isThai ? 'สูง' : 'Elevated')
          : (isThai ? 'ปกติ' : 'Normal'),
    },
    {
      id: 'PMS5003',
      target: isThai ? 'ฝุ่นละอองอนุภาคขนาดเล็ก (PM2.5)' : 'Particulate Matter (PM2.5)',
      val: env.pm25 != null && Number(env.pm25) >= 0 ? `${Number(env.pm25).toFixed(1)} µg/m³` : '—',
      thresh: `${pm25Warn} µg/m³`,
      status: env.pm25 == null || Number(env.pm25) < 0
        ? (isThai ? 'ไม่มีข้อมูล' : 'No data')
        : Number(env.pm25) >= pm25Warn
          ? (isThai ? 'สูง' : 'Elevated')
          : (isThai ? 'ปกติ' : 'Normal'),
    },
  ];

  return (
    <div className="flex flex-col w-full max-w-7xl mx-auto gap-8">
      {/* ── Header with Mode Switcher ── */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="flex flex-col">
          <div className="flex items-center gap-1.5 text-[#434655] text-[13px] uppercase tracking-widest font-semibold mb-1">
            <span>{isThai ? 'ห้องพ่นสี 01' : 'Booth 01'}</span>
            <span>/</span>
            <span>{isThai ? 'ระบบระบายอากาศไอเสีย' : 'Aero Exhaust'}</span>
          </div>
          <h1 className="text-[28px] md:text-[36px] font-bold text-[#131b2e] tracking-tight">
            {isThai ? 'แผนผังการไหลของลมและไอระเหย' : 'Airflow Telemetry'}
          </h1>
        </div>

        <div className="flex items-center gap-3">
          <div className="inline-flex items-center bg-[#eaedff] p-1 rounded-full shadow-2xs border border-[#dae2fd]">
            <button
              type="button"
              onClick={() => setViewMode('factory')}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'factory'
                  ? 'bg-[#004ac6] text-white shadow-xs'
                  : 'text-[#434655] hover:text-[#131b2e]'
              }`}
            >
              {isThai ? 'ระบบระบายอากาศโรงงาน' : 'Factory ventilation'}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('sensorbox')}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'sensorbox'
                  ? 'bg-[#004ac6] text-white shadow-xs'
                  : 'text-[#434655] hover:text-[#131b2e]'
              }`}
            >
              {isThai ? 'วงจรนิวเมติกส์กล่องเซนเซอร์' : 'Sensor box'}
            </button>
          </div>

          <div className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full shadow-xs ${isDeviceOnline ? 'bg-[#f2f3ff]' : 'bg-amber-50 border border-amber-200'}`}>
            <span className="relative flex h-2 w-2">
              {isDeviceOnline && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#004ac6] opacity-75" />
              )}
              <span className={`relative inline-flex rounded-full h-2 w-2 ${isDeviceOnline ? 'bg-[#004ac6]' : 'bg-amber-500'}`} />
            </span>
            <span className="text-[12px] font-bold text-[#131b2e]">
              {isDeviceOnline
                ? (isThai ? 'เชื่อมต่อข้อมูลสด' : 'Live Sync Active')
                : (isThai ? 'อุปกรณ์ออฟไลน์' : 'Device Offline')}
            </span>
          </div>
        </div>
      </div>

      {/* ── Mode 1: Factory Ventilation View ── */}
      {viewMode === 'factory' && (
        <>
          <div className="relative bg-white rounded-3xl p-4 sm:p-6 md:p-8 shadow-sm overflow-hidden border border-[#eaedff]">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-5 sm:mb-8">
              <span className="text-[13px] font-semibold text-[#434655] uppercase tracking-wider">
                {isThai ? 'เส้นทางการระบายไอระเหย' : 'Airstream Pathway'}
              </span>
              <div className="flex items-center gap-1.5 text-[#434655] text-[12px] font-semibold">
                <Wind size={16} className="text-[#004ac6]" />
                <span>
                  {isThai
                    ? `พัดลมกล่องตรวจวัด ${fanCountText} ตัว`
                    : `Sensor-box fans ${fanCountText}`}
                </span>
              </div>
            </div>

            {/* 4 Pipeline Stages */}
            <div className="relative w-full py-4 sm:py-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-6 relative z-10 items-start">
                {/* 1. Spray Booth */}
                <div className="group flex flex-col items-center text-center">
                  <div className="w-full bg-[#faf8ff] rounded-2xl p-6 flex flex-col items-center justify-center transition-all duration-300 hover:bg-[#f2f3ff] hover:shadow-md min-h-[140px] border border-[#f1f5f9]">
                    <div className="w-12 h-12 rounded-full bg-[#dbe1ff] flex items-center justify-center text-[#00174b] mb-3 transition-transform duration-300 group-hover:scale-110">
                      <Factory size={22} />
                    </div>
                    <span className="text-[14px] font-bold text-[#131b2e]">{isThai ? 'ห้องพ่นสี' : 'Spray Booth'}</span>
                    <span className="text-[12px] text-[#434655] mt-0.5 font-medium">{isThai ? 'จุดดึงอากาศต้นทาง' : 'Source Intake'}</span>
                  </div>
                  <div className="mt-4 flex flex-col items-center">
                    <span className="text-[28px] font-bold text-[#131b2e] leading-tight">
                      {tvocVal != null ? tvocVal : '—'}{' '}
                      {tvocVal != null && <span className="text-[14px] font-normal text-[#434655]">ppb</span>}
                    </span>
                    <span className="text-[13px] text-[#434655]">{isThai ? 'ค่า TVOC ในห้องพ่น' : 'Chamber TVOC'}</span>
                  </div>
                </div>

                {/* 2. Duct Transit Line A */}
                <div className="group flex flex-col items-center text-center relative">
                  <div className="w-full bg-[#faf8ff] rounded-2xl p-6 flex flex-col items-center justify-center transition-all duration-300 hover:bg-[#f2f3ff] hover:shadow-md min-h-[140px] border border-[#f1f5f9]">
                    <div className="w-12 h-12 rounded-full bg-[#d3e4fe] flex items-center justify-center text-[#0b1c30] mb-3 transition-transform duration-300 group-hover:scale-110">
                      <Fan size={22} />
                    </div>
                    <span className="text-[14px] font-bold text-[#131b2e]">{isThai ? 'ท่อส่งลมไอเสีย' : 'Duct'}</span>
                    <span className="text-[12px] text-[#434655] mt-0.5 font-medium">{isThai ? 'แนวท่อส่งลมสาย A' : 'Transit Line A'}</span>
                  </div>
                  <div className="mt-4 flex flex-col items-center">
                    <span className="text-[28px] font-bold text-[#131b2e] leading-tight">
                      {!isDeviceOnline ? '—' : activeFanCount > 0 ? (isThai ? 'เปิด' : 'ON') : (isThai ? 'ปิด' : 'OFF')}
                    </span>
                    <span className="text-[13px] text-[#434655]">
                      {isThai ? `พัดลมกล่องตรวจวัด ${fanCountText}` : `Sensor-box fans ${fanCountText}`}
                    </span>
                  </div>
                </div>

                {/* 3. Fiberglass Paint Arrestor (Clickable with active drawer trigger) */}
                <div className="group flex flex-col items-center text-center">
                  <button
                    type="button"
                    onClick={() => setIsScrubberDrawerOpen(true)}
                    className={`w-full cursor-pointer bg-[#faf8ff] hover:bg-[#f2f3ff] rounded-2xl p-6 flex flex-col items-center justify-center transition-all duration-300 shadow-sm min-h-[140px] text-center border ${
                      isScrubberDrawerOpen
                        ? 'ring-2 ring-[#004ac6] ring-offset-2 border-[#004ac6] shadow-md'
                        : 'border-[#f1f5f9] hover:shadow-md'
                    }`}
                  >
                    <div className="w-12 h-12 rounded-full bg-[#004ac6] flex items-center justify-center text-white mb-3 transition-transform duration-300 group-hover:scale-110 shadow-sm">
                      <Filter size={22} />
                    </div>
                    <span className="text-[14px] font-bold text-[#131b2e]">{isThai ? 'แผงกรองใยแก้ว (Paint Arrestor)' : 'Fiberglass Paint Arrestor'}</span>
                    <span className="text-[12px] text-[#004ac6] font-semibold mt-0.5 flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#004ac6] inline-block" />
                      {isThai ? 'ดูสถานะแผงกรอง' : 'Inspect Filter'}
                    </span>
                  </button>
                  <div className="mt-4 flex flex-col items-center">
                    <span className="text-[28px] font-bold text-[#131b2e] leading-tight">
                      {mediaPercent != null ? `${mediaPercent}%` : '—'}
                    </span>
                    <span className="text-[13px] text-[#434655]">{isThai ? 'สุขภาพแผงกรองใยแก้ว' : 'Filter Health'}</span>
                  </div>
                </div>

                {/* 4. Exhaust Stack with Popover */}
                <div className="group flex flex-col items-center text-center relative">
                  <button
                    type="button"
                    onClick={() => setShowExhaustPopover(!showExhaustPopover)}
                    className="w-full cursor-pointer bg-[#faf8ff] rounded-2xl p-6 flex flex-col items-center justify-center transition-all duration-300 hover:bg-[#f2f3ff] hover:shadow-md min-h-[140px] text-center border border-[#f1f5f9]"
                  >
                    <div className="w-12 h-12 rounded-full bg-[#e2e7ff] flex items-center justify-center text-[#131b2e] mb-3 transition-transform duration-300 group-hover:scale-110">
                      <Cloud size={22} />
                    </div>
                    <span className="text-[14px] font-bold text-[#131b2e]">{isThai ? 'ปล่องระบายอากาศ' : 'Exhaust Stack'}</span>
                    <span className="text-[12px] text-[#434655] mt-0.5 font-medium">{isThai ? 'ช่องระบายออกสู่บรรยากาศ' : 'Atmospheric Port'}</span>
                  </button>

                  {/* Popover */}
                  {showExhaustPopover && (
                    <div className="absolute -top-11 z-30 transition-all duration-200">
                      <div className="bg-[#283044] text-[#eef0ff] px-3 py-1.5 rounded-full shadow-lg flex items-center gap-2 border border-[#737686]/20">
                        <span className="w-2 h-2 rounded-full bg-[#b4c5ff] inline-block" />
                        <span className="text-[11px] font-medium tracking-wide whitespace-nowrap">
                          {isThai ? 'ค่า TVOC ล่าสุด: ' : 'Latest TVOC: '}
                          <strong className="text-[#b4c5ff] font-bold">
                            {tvocVal != null ? `${tvocVal} ppb` : '—'}
                          </strong>
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowExhaustPopover(false);
                          }}
                          className="text-[#eef0ff]/70 hover:text-white ml-0.5 text-[14px] leading-none cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                      <div className="w-2.5 h-2.5 bg-[#283044] rotate-45 mx-auto -mt-1 border-r border-b border-[#737686]/20" />
                    </div>
                  )}

                  <div className="mt-4 flex flex-col items-center">
                    <span className="text-[28px] font-bold text-[#131b2e] leading-tight">
                      {env.pm25 != null && Number(env.pm25) >= 0 ? Number(env.pm25).toFixed(1) : '—'}{' '}
                      {env.pm25 != null && Number(env.pm25) >= 0 && (
                        <span className="text-[14px] font-normal text-[#434655]">µg/m³</span>
                      )}
                    </span>
                    <span className="text-[13px] text-[#434655] font-medium">{isThai ? 'ฝุ่น PM2.5' : 'PM2.5 Level'}</span>
                  </div>
                </div>
              </div>

              {/* SVG Animated Connector Line for Desktop */}
              <div className="hidden lg:block absolute top-[94px] left-0 w-full px-12 z-0 pointer-events-none">
                <svg className="w-full h-8 overflow-visible" fill="none" preserveAspectRatio="none" viewBox="0 0 1000 32">
                  <line stroke="#dae2fd" strokeLinecap="round" strokeWidth="2" x1="120" x2="880" y1="16" y2="16" />
                  <line className={isDeviceOnline ? 'airflow-pulse' : undefined} stroke="#2563eb" strokeDasharray="14 18" strokeLinecap="round" strokeWidth="3" x1="120" x2="880" y1="16" y2="16" />
                  <circle cx="375" cy="16" fill="#2563eb" r="4" />
                  <polygon fill="#2563eb" points="383,16 377,13 377,19" />
                  <circle cx="625" cy="16" fill="#2563eb" r="4" />
                  <polygon fill="#2563eb" points="633,16 627,13 627,19" />
                  <circle cx="875" cy="16" fill="#2563eb" r="4" />
                  <polygon fill="#2563eb" points="883,16 877,13 877,19" />
                </svg>
              </div>
            </div>

            <div className="pt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setIsScrubberDrawerOpen(true)}
                className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#004ac6] hover:underline cursor-pointer group"
              >
                <span>{isThai ? 'รายละเอียดแผงกรองใยแก้ว' : 'Fiberglass paint-arrestor details'}</span>
                <ArrowRight size={16} className="transition-transform duration-200 group-hover:translate-x-1" />
              </button>
            </div>
          </div>

          {/* Backed Metric Cards for Factory (Unbacked Pressure/RPM mock cards removed) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
            <div className="bg-white rounded-3xl p-5 sm:p-8 shadow-sm flex flex-col justify-between border border-[#eaedff]">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <span className="text-[13px] font-semibold text-[#434655] uppercase tracking-wider">
                  {isThai ? 'อุณหภูมิห้องพ่นสี (DHT22)' : 'Chamber Temperature (DHT22)'}
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#eaedff] text-[12px] font-semibold text-[#004ac6]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#004ac6]" />
                  {bedTemp != null && !isDeviceOnline ? staleLabel : bedTemp != null ? (isThai ? 'ข้อมูลจริง' : 'Live') : (isThai ? 'ไม่มีข้อมูล' : 'No data')}
                </span>
              </div>
              <div className="my-2">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[40px] sm:text-[48px] md:text-[56px] font-bold text-[#131b2e] tracking-tight leading-none tabular-nums">
                    {bedTemp ?? '—'}
                  </span>
                  {bedTemp != null && <span className="text-[18px] sm:text-[20px] font-normal text-[#434655]">°C</span>}
                </div>
                <span className="text-[13px] sm:text-[14px] text-[#434655] mt-1 block">
                  {isThai ? 'วัดจากเซนเซอร์ DHT22 ภายในกล่อง BOX-001' : 'Measured by DHT22 sensor in BOX-001'}
                </span>
              </div>
              <div className="pt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#f1f5f9]">
                <span className="text-[12px] text-[#434655]">
                  {isThai ? 'เกณฑ์ปลอดภัย: 18 - 38°C' : 'Safe range: 18 - 38°C'}
                </span>
                <button
                  type="button"
                  onClick={() => setIsSensorBoxTelemetryOpen(true)}
                  className="text-[13px] font-bold text-[#004ac6] hover:underline cursor-pointer inline-flex items-center gap-1"
                >
                  {isThai ? 'ดูรายละเอียด →' : 'View details →'}
                </button>
              </div>
            </div>

            <div className="bg-white rounded-3xl p-5 sm:p-8 shadow-sm flex flex-col justify-between border border-[#eaedff]">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <span className="text-[13px] font-semibold text-[#434655] uppercase tracking-wider">
                  {isThai ? 'สุขภาพแผงกรองใยแก้ว (Paint Arrestor)' : 'Fiberglass Filter Health'}
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#eaedff] text-[12px] font-semibold text-[#004ac6]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#004ac6]" />
                  {mediaPercent != null
                    ? (filterData?.data_source === 'REAL_PM_AND_CALENDAR'
                      ? (isThai ? 'PMS5003 + ปฏิทิน' : 'PMS5003 + Calendar')
                      : (isThai ? 'รอบปฏิทิน' : 'Calendar'))
                    : (isThai ? 'ยังไม่บันทึกวันเปลี่ยน' : 'Not recorded')}
                </span>
              </div>
              <div className="my-2">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[40px] sm:text-[48px] md:text-[56px] font-bold text-[#131b2e] tracking-tight leading-none tabular-nums">
                    {mediaPercent != null ? mediaPercent : '—'}
                  </span>
                  {mediaPercent != null && <span className="text-[18px] sm:text-[20px] font-normal text-[#434655]">%</span>}
                </div>
                <span className="text-[13px] sm:text-[14px] text-[#434655] mt-1 block">
                  {mediaPercent != null
                    ? (isThai
                      ? `เปลี่ยนล่าสุด ${filterData?.replacedDate || '—'} · คงเหลือประมาณ ${filterData?.rul ?? '—'} วัน`
                      : `Replaced ${filterData?.replacedDate || '—'} · Est. ${filterData?.rul ?? '—'} days left`)
                    : (isThai
                      ? 'ยังไม่ได้บันทึกวันเปลี่ยนแผงกรองใยแก้ว (ตั้งค่าได้ที่หน้าซ่อมบำรุง)'
                      : 'Record filter replacement date on Maintenance page to start tracking')}
                </span>
              </div>
              <div className="pt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#f1f5f9]">
                <span className="text-[12px] text-[#434655]">
                  {filterData?.breakthrough_detected
                    ? (isThai ? '⚠️ พบ PM2.5 หลังแผงกรองสูงต่อเนื่อง' : '⚠️ Elevated post-filter PM2.5 detected')
                    : (isThai ? 'แนะนำเปลี่ยนเมื่อต่ำกว่า 20%' : 'Replace below 20%')}
                </span>
                <button
                  type="button"
                  onClick={() => setIsScrubberDrawerOpen(true)}
                  className="text-[13px] font-bold text-[#004ac6] hover:underline cursor-pointer inline-flex items-center gap-1"
                >
                  {isThai ? 'ดูรายละเอียด →' : 'View details →'}
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ── Mode 2: Sensor Box View ── */}
      {viewMode === 'sensorbox' && (
        <>
          <div className="relative bg-white rounded-3xl p-4 sm:p-6 md:p-8 shadow-sm overflow-hidden border border-[#eaedff]">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 sm:gap-4 mb-5 sm:mb-8">
              <div className="flex flex-wrap items-center gap-2 sm:gap-4">
                <span className="text-[13px] font-semibold text-[#434655] uppercase tracking-wider">
                  {isThai ? 'วงจรอากาศกล่องเซนเซอร์' : 'Sensor Box Pneumatic Circuit'}
                </span>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#e2e7ff] text-[#004ac6] text-[11px] font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#004ac6] animate-pulse" />
                  {isThai ? `พัดลม: ${fanCountText} เปิด` : `Fans: ${fanCountText} ON`}
                </div>
              </div>
              <div className="flex items-center gap-1 text-[#434655] text-[12px] font-semibold">
                <Thermometer size={16} className="text-[#004ac6]" />
                <span>{bedTemp != null ? `${bedTemp} °C` : '—'}</span>
              </div>
            </div>

            {/* 5 Pneumatic Stages */}
            <div className="relative w-full py-4 sm:py-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 relative z-10 items-stretch">
                {sensorBoxStages.map((stage) => (
                  <div key={stage.id} className="group flex flex-col items-center text-center">
                    <div className="w-full bg-[#faf8ff] rounded-2xl p-5 flex flex-col items-center justify-center transition-all duration-300 hover:bg-[#f2f3ff] hover:shadow-md min-h-[140px] border border-[#eaedff]">
                      <div
                        className={`w-12 h-12 rounded-full ${stage.bgIcon} flex items-center justify-center mb-2 transition-transform duration-300 group-hover:scale-110`}
                      >
                        <Radio size={22} />
                      </div>
                      <span className="text-[14px] font-bold text-[#131b2e]">{stage.name}</span>
                      <span className="text-[11px] text-[#505f76] mt-0.5">{stage.role}</span>
                      {stage.chips && (
                        <div className="flex flex-wrap gap-1 justify-center mt-2">
                          {stage.chips.map((chip) => (
                            <span
                              key={chip}
                              className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#eaedff] text-[10px] text-[#131b2e] font-semibold"
                            >
                              {chip}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="mt-3 flex flex-col items-center">
                      <span className="text-[22px] font-bold text-[#131b2e] leading-tight">
                        {stage.value}
                      </span>
                      <span className="text-[12px] text-[#505f76]">{stage.metric}</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* SVG Pulse Line for 5 items */}
              <div className="hidden lg:block absolute top-[94px] left-0 w-full px-12 z-0 pointer-events-none">
                <svg className="w-full h-8 overflow-visible" fill="none" preserveAspectRatio="none" viewBox="0 0 1000 32">
                  <line stroke="#dae2fd" strokeLinecap="round" strokeWidth="2" x1="100" x2="900" y1="16" y2="16" />
                  <line className={isDeviceOnline ? 'airflow-pulse' : undefined} stroke="#2563eb" strokeDasharray="14 18" strokeLinecap="round" strokeWidth="3" x1="100" x2="900" y1="16" y2="16" />
                  <circle cx="290" cy="16" fill="#2563eb" r="4" />
                  <polygon fill="#2563eb" points="298,16 292,13 292,19" />
                  <circle cx="490" cy="16" fill="#2563eb" r="4" />
                  <polygon fill="#2563eb" points="498,16 492,13 492,19" />
                  <circle cx="690" cy="16" fill="#2563eb" r="4" />
                  <polygon fill="#2563eb" points="698,16 692,13 692,19" />
                  <circle cx="890" cy="16" fill="#2563eb" r="4" />
                  <polygon fill="#2563eb" points="898,16 892,13 892,19" />
                </svg>
              </div>
            </div>

            <div className="pt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setIsSensorBoxTelemetryOpen(true)}
                className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#004ac6] hover:underline cursor-pointer group"
              >
                <span>{isThai ? 'ดูตารางค่าเซนเซอร์กล่อง BOX-001' : 'Sensor box diagnostic logs'}</span>
                <ArrowRight size={16} className="transition-transform duration-200 group-hover:translate-x-1" />
              </button>
            </div>
          </div>

          {/* Backed Metric Cards for Sensor Box (Unbacked Fan RPM / HEPA ΔP mock cards removed) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
            <div className="bg-white rounded-3xl p-5 sm:p-8 shadow-sm flex flex-col justify-between border border-[#eaedff]">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <span className="text-[13px] font-semibold text-[#434655] uppercase tracking-wider">
                  {isThai ? 'อุณหภูมิภายในกล่อง (DHT22)' : 'Chamber Temp (DHT22)'}
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#eaedff] text-[12px] font-semibold text-[#004ac6]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#004ac6]" />
                  {bedTemp != null && !isDeviceOnline ? staleLabel : bedTemp != null ? (isThai ? 'ปกติ' : 'Optimal') : (isThai ? 'ไม่มีข้อมูล' : 'No data')}
                </span>
              </div>
              <div className="my-2">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[40px] sm:text-[48px] md:text-[56px] font-bold text-[#131b2e] tracking-tight leading-none tabular-nums">
                    {bedTemp ?? '—'}
                  </span>
                  {bedTemp != null && <span className="text-[18px] sm:text-[20px] font-normal text-[#434655]">°C</span>}
                </div>
                <span className="text-[13px] sm:text-[14px] text-[#434655] mt-1 block">
                  {isThai ? 'อุณหภูมิภายในกล่องเซนเซอร์' : 'Gas sensor enclosure ambient temperature'}
                </span>
              </div>
              <div className="pt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#f1f5f9]">
                <span className="text-[12px] text-[#434655]">
                  {isThai ? 'ช่วงปลอดภัย: 20 - 38°C' : 'Safe range: 20 - 38°C'}
                </span>
                <button
                  type="button"
                  onClick={() => setIsSensorBoxTelemetryOpen(true)}
                  className="text-[13px] font-bold text-[#004ac6] hover:underline cursor-pointer inline-flex items-center gap-1"
                >
                  {isThai ? 'ดูรายละเอียด →' : 'View details →'}
                </button>
              </div>
            </div>

            <div className="bg-white rounded-3xl p-5 sm:p-8 shadow-sm flex flex-col justify-between border border-[#eaedff]">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <span className="text-[13px] font-semibold text-[#434655] uppercase tracking-wider">
                  {isThai ? 'ความชื้นสัมพัทธ์ (DHT22)' : 'Relative Humidity (DHT22)'}
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#eaedff] text-[12px] font-semibold text-[#004ac6]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#004ac6]" />
                  {env.rh != null && !isDeviceOnline ? staleLabel : env.rh != null ? (isThai ? 'ปกติ' : 'Normal') : (isThai ? 'ไม่มีข้อมูล' : 'No data')}
                </span>
              </div>
              <div className="my-2">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[40px] sm:text-[48px] md:text-[56px] font-bold text-[#131b2e] tracking-tight leading-none tabular-nums">
                    {env.rh != null ? Number(env.rh).toFixed(1) : '—'}
                  </span>
                  {env.rh != null && <span className="text-[18px] sm:text-[20px] font-normal text-[#434655]">%RH</span>}
                </div>
                <span className="text-[13px] sm:text-[14px] text-[#434655] mt-1 block">
                  {isThai ? 'ความชื้นสัมพัทธ์ภายในกล่องตรวจวัด' : 'Enclosure relative humidity'}
                </span>
              </div>
              <div className="pt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#f1f5f9]">
                <span className="text-[12px] text-[#434655]">
                  {isThai ? 'ช่วงปลอดภัย: 40 - 75 %RH' : 'Safe range: 40 - 75 %RH'}
                </span>
                <button
                  type="button"
                  onClick={() => setIsSensorBoxTelemetryOpen(true)}
                  className="text-[13px] font-bold text-[#004ac6] hover:underline cursor-pointer inline-flex items-center gap-1"
                >
                  {isThai ? 'ดูรายละเอียด →' : 'View details →'}
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Sub-State Right-side Drawer: Fiberglass Paint Arrestor Telemetry */}
      <CarbonScrubberDrawer
        isOpen={isScrubberDrawerOpen}
        onClose={() => setIsScrubberDrawerOpen(false)}
        mediaPercent={mediaPercent}
        filterData={filterData}
        lastUpdated={lastUpdated}
      />

      {/* Sub-State Right-side Drawer: Live sensor telemetry (Sensor box mode) */}
      <SensorBoxTelemetryDrawer
        isOpen={isSensorBoxTelemetryOpen}
        onClose={() => setIsSensorBoxTelemetryOpen(false)}
        probeRows={isDeviceOnline ? probeRows : probeRows.map((p) => (p.val === '—' ? p : { ...p, status: staleLabel }))}
        lastUpdated={liveData?.recorded_at}
        isOnline={isDeviceOnline}
      />

      {/* Global CSS for airflow flow animation */}
      <style>{`
        @keyframes airflowFlow {
          from { stroke-dashoffset: 64; }
          to { stroke-dashoffset: 0; }
        }
        .airflow-pulse {
          animation: airflowFlow 1.6s linear infinite;
        }
      `}</style>
    </div>
  );
}
