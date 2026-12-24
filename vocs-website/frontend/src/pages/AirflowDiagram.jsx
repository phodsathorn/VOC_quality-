import CarbonScrubberDrawer from './airflow/CarbonScrubberDrawer';
import SensorBoxTelemetryDrawer from './airflow/SensorBoxTelemetryDrawer';
import { useState } from 'react';
import {
  Wind, ArrowRight, Radio, Thermometer, Fan, FlaskConical, MoveRight,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useLive } from '../context/LiveContext';
import { useSettings } from '../context/SettingsContext';
import { countActiveFans, INSTALLED_FAN_COUNT } from '../utils/fanState';

export default function AirflowDiagram() {
  const { isThai } = useLanguage();
  const { liveData, maintenance, isDeviceOnline, lastUpdated } = useLive();
  const { thresholds: settingsThresholds } = useSettings();

  const [viewMode, setViewMode] = useState('rig'); // 'rig' | 'sensorbox'
  const [isScrubberDrawerOpen, setIsScrubberDrawerOpen] = useState(false);
  const [isSensorBoxTelemetryOpen, setIsSensorBoxTelemetryOpen] = useState(false);

  const env = liveData?.environment || {};
  const sensors = liveData?.sensors || {};
  const fansState = liveData?.fans || liveData?.fan || { fan2: false, fan3: false };
  const fanCountText = isDeviceOnline ? `${countActiveFans(fansState)}/${INSTALLED_FAN_COUNT}` : `—/${INSTALLED_FAN_COUNT}`;
  const fanText = (on) => (!isDeviceOnline ? '—' : on ? (isThai ? 'เปิด' : 'ON') : (isThai ? 'ปิด' : 'OFF'));
  const fanLabel = isDeviceOnline ? (isThai ? 'สถานะพัดลม' : 'Fan state') : (isThai ? 'ไม่ทราบสถานะพัดลม' : 'Fan state unknown');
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

  // The rig as built (CORE_SPEC 4.1): every sensor is in Chamber 2; nothing is measured before it.
  const rigStages = [
    {
      id: 'chamber1', icon: FlaskConical, bgIcon: 'bg-[#dbe1ff] text-[#00174b]',
      name: isThai ? 'Chamber 1 (วางสาร)' : 'Chamber 1 (substance)',
      role: isThai ? 'ต้นทางไอสาร' : 'Vapour source',
      value: '—',
      metric: isThai ? 'ไม่มีเซนเซอร์ในห้องนี้' : 'No sensor in this chamber',
    },
    {
      id: 'duct', icon: MoveRight, bgIcon: 'bg-[#d3e4fe] text-[#0b1c30]',
      name: isThai ? 'ท่อใส' : 'Clear duct',
      role: isThai ? 'เชื่อม Chamber 1 กับ 2' : 'Joins Chambers 1 and 2',
      value: '—',
      metric: isThai ? 'ไม่ได้วัดความเร็วลม' : 'Air speed not measured',
    },
    {
      id: 'chamber2', icon: Radio, bgIcon: 'bg-[#004ac6] text-white',
      name: isThai ? 'Chamber 2 (เซนเซอร์)' : 'Chamber 2 (sensors)',
      role: `${isThai ? 'พัดลมดูดเข้า GPIO 4' : 'Intake fan GPIO 4'}: ${fanText(fansState.fan3)}`,
      value: tvocVal != null ? `${tvocVal} ppb` : '—',
      metric: tvocVal != null && !isDeviceOnline ? `TVOC (${staleLabel})` : 'TVOC',
      onClick: () => setIsSensorBoxTelemetryOpen(true),
    },
    {
      id: 'exhaust', icon: Fan, bgIcon: 'bg-[#e2e7ff] text-[#131b2e]',
      name: isThai ? 'พัดลมเป่าออก' : 'Exhaust fan',
      role: isThai ? 'GPIO 26 · ออกจาก Chamber 2' : 'GPIO 26 · out of Chamber 2',
      value: fanText(fansState.fan2),
      metric: fanLabel,
    },
  ];

  const sensorBoxStages = [
    {
      id: 'inlet', icon: MoveRight, bgIcon: 'bg-[#d3e4fe] text-[#0b1c30]',
      name: isThai ? 'ปลายท่อใส' : 'Clear duct end',
      role: isThai ? 'รับอากาศจาก Chamber 1' : 'Air from Chamber 1',
      value: '—',
      metric: isThai ? 'ไม่ได้วัดความเร็วลม' : 'Air speed not measured',
    },
    {
      id: 'intake', icon: Fan, bgIcon: 'bg-[#dbe1ff] text-[#00174b]',
      name: isThai ? 'พัดลมดูดเข้า' : 'Intake fan',
      role: 'GPIO 4',
      value: fanText(fansState.fan3),
      metric: fanLabel,
    },
    {
      id: 'chamber', icon: Radio, bgIcon: 'bg-[#dbe1ff] text-[#004ac6]',
      name: isThai ? 'ห้องเซนเซอร์' : 'Sensor chamber',
      role: isThai ? 'เซนเซอร์และ ESP32' : 'Sensors and ESP32',
      value: isDeviceOnline ? (isThai ? 'ออนไลน์' : 'Online') : (isThai ? 'ออฟไลน์' : 'Offline'),
      metric: `${isThai ? 'เฟิร์มแวร์' : 'Firmware'} ${liveData?.firmware && liveData.firmware !== 'Unknown' ? liveData.firmware : '—'}`,
      chips: [
        `MQ-135 ${sensors.mq135 != null ? Math.round(sensors.mq135) : '—'}`,
        `MQ-3 ${sensors.mq3 != null ? Math.round(sensors.mq3) : '—'}`,
        `PM2.5 ${env.pm25 != null && Number(env.pm25) >= 0 ? Number(env.pm25).toFixed(1) : '—'}`,
        `NO₂ ${sensors.no2 != null ? Math.round(sensors.no2) : '—'}`,
      ],
    },
    {
      id: 'exhaust', icon: Fan, bgIcon: 'bg-[#e2e7ff] text-[#131b2e]',
      name: isThai ? 'พัดลมเป่าออก' : 'Exhaust fan',
      role: 'GPIO 26',
      value: fanText(fansState.fan2),
      metric: fanLabel,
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

  const renderStages = (stages) => (
    <div className="relative w-full py-4 sm:py-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-6 relative z-10 items-start">
        {stages.map((stage) => {
          const Icon = stage.icon;
          const Box = stage.onClick ? 'button' : 'div';
          return (
            <div key={stage.id} className="flex flex-col items-center text-center">
              <Box
                {...(stage.onClick ? { type: 'button', onClick: stage.onClick } : {})}
                className={`w-full bg-[#faf8ff] rounded-2xl p-5 flex flex-col items-center justify-center min-h-[150px] border border-[#eaedff] ${
                  stage.onClick ? 'cursor-pointer hover:bg-[#f2f3ff] hover:shadow-md transition-all' : ''
                }`}
              >
                <span className={`w-12 h-12 rounded-full ${stage.bgIcon} flex items-center justify-center mb-3`}>
                  <Icon size={22} />
                </span>
                <span className="text-[14px] font-bold text-[#131b2e]">{stage.name}</span>
                <span className="text-[12px] text-[#434655] mt-0.5 font-medium">{stage.role}</span>
                {stage.chips && (
                  <span className="flex flex-wrap gap-1 justify-center mt-2">
                    {stage.chips.map((chip) => (
                      <span key={chip} className="px-2 py-0.5 rounded-full bg-[#eaedff] text-[11px] text-[#131b2e] font-semibold">
                        {chip}
                      </span>
                    ))}
                  </span>
                )}
              </Box>
              <div className="mt-4 flex flex-col items-center">
                <span className="text-[24px] font-bold text-[#131b2e] leading-tight">{stage.value}</span>
                <span className="text-[13px] text-[#434655]">{stage.metric}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Flow line behind the cards (desktop) */}
      <div className="hidden lg:block absolute top-[94px] left-0 w-full px-12 z-0 pointer-events-none">
        <svg className="w-full h-8 overflow-visible" fill="none" preserveAspectRatio="none" viewBox="0 0 1000 32">
          <line stroke="#dae2fd" strokeLinecap="round" strokeWidth="2" x1="120" x2="880" y1="16" y2="16" />
          <line
            className={isDeviceOnline && countActiveFans(fansState) > 0 ? 'airflow-pulse' : undefined}
            stroke="#2563eb" strokeDasharray="14 18" strokeLinecap="round" strokeWidth="3" x1="120" x2="880" y1="16" y2="16"
          />
        </svg>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col w-full max-w-7xl mx-auto gap-8">
      {/* ── Header with Mode Switcher ── */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="flex flex-col">
          <div className="flex items-center gap-1.5 text-[#434655] text-[13px] uppercase tracking-widest font-semibold mb-1">
            <span>BOX-001</span>
            <span>/</span>
            <span>{isThai ? 'ชุดทดลอง 2 ห้อง' : 'Two-chamber test rig'}</span>
          </div>
          <h1 className="text-[28px] md:text-[36px] font-bold text-[#131b2e] tracking-tight">
            {isThai ? 'แผนผังการไหลของอากาศ' : 'Airflow'}
          </h1>
          <p className="text-[14px] text-[#434655] mt-1">
            {isThai
              ? 'ทุกค่าวัดภายในกล่องเซนเซอร์ ไม่ใช่ในห้องพ่นสี ท่อ หรือปล่องของโรงงาน'
              : 'Every reading is taken inside the sensor box, not in the spray booth or the factory duct or stack.'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="inline-flex items-center bg-[#eaedff] p-1 rounded-full shadow-2xs border border-[#dae2fd]">
            <button
              type="button"
              onClick={() => setViewMode('rig')}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'rig'
                  ? 'bg-[#004ac6] text-white shadow-xs'
                  : 'text-[#434655] hover:text-[#131b2e]'
              }`}
            >
              {isThai ? 'ชุดทดลอง' : 'Test rig'}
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
              {isThai ? 'กล่องเซนเซอร์' : 'Sensor box'}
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

      {/* ── Mode 1: Test rig ── */}
      {viewMode === 'rig' && (
        <>
          <div className="relative bg-white rounded-3xl p-4 sm:p-6 md:p-8 shadow-sm overflow-hidden border border-[#eaedff]">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-5 sm:mb-8">
              <span className="text-[13px] font-semibold text-[#434655] uppercase tracking-wider">
                {isThai ? 'เส้นทางอากาศในชุดทดลอง' : 'Air path through the rig'}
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

            {renderStages(rigStages)}

            <div className="pt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setIsSensorBoxTelemetryOpen(true)}
                className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#004ac6] hover:underline cursor-pointer group"
              >
                <span>{isThai ? 'ดูค่าเซนเซอร์ทั้งหมด' : 'All sensor readings'}</span>
                <ArrowRight size={16} className="transition-transform duration-200 group-hover:translate-x-1" />
              </button>
            </div>
          </div>

          {/* Temperature in Chamber 2, and the booth filter, which the box does not measure */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
            <div className="bg-white rounded-3xl p-5 sm:p-8 shadow-sm flex flex-col justify-between border border-[#eaedff]">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <span className="text-[13px] font-semibold text-[#434655] uppercase tracking-wider">
                  {isThai ? 'อุณหภูมิใน Chamber 2 (DHT22)' : 'Chamber 2 Temperature (DHT22)'}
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
                  {isThai ? 'แผงกรองใยแก้วของตู้พ่นสี (ค่าประมาณ)' : 'Spray booth fiberglass filter (estimate)'}
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#eaedff] text-[12px] font-semibold text-[#004ac6]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#004ac6]" />
                  {mediaPercent != null
                    ? (filterData?.data_source === 'REAL_PM_AND_CALENDAR'
                      ? (isThai ? 'วันเปลี่ยน + ฝุ่นในกล่อง' : 'Date + PM in box')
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
              <p className="text-[12px] text-[#434655] mb-3">
                {isThai
                  ? 'แผงกรองอยู่ที่ตู้พ่นสี ไม่ได้อยู่ในชุดทดลอง และกล่องไม่ได้วัดแผงกรองโดยตรง'
                  : 'The filter is in the spray booth, not in this rig, and the box does not measure it directly.'}
              </p>
              <div className="pt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#f1f5f9]">
                <span className="text-[12px] text-[#434655]">
                  {filterData?.breakthrough_detected
                    ? (isThai ? '⚠️ PM2.5 ในกล่องสูงต่อเนื่อง ควรตรวจแผงกรอง' : '⚠️ PM2.5 in the box stays high; inspect the filter')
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
                  {isThai ? 'ทางเดินอากาศในกล่องเซนเซอร์' : 'Air path inside the sensor box'}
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

            {renderStages(sensorBoxStages)}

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
                  {isThai ? 'อุณหภูมิใน Chamber 2 (DHT22)' : 'Chamber 2 Temperature (DHT22)'}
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
                  {isThai ? 'ความชื้นใน Chamber 2 (DHT22)' : 'Chamber 2 Humidity (DHT22)'}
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
