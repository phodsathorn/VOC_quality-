import React from 'react';
import { Filter } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

export default function CarbonScrubberDrawer({
  isOpen,
  onClose,
  mediaPercent = null,
  filterData = null,
  lastUpdated = null,
}) {
  const { isThai } = useLanguage();

  if (!isOpen) return null;

  const pmStats = filterData?.pm_stats || null;
  const hasPmData = Boolean(pmStats && pmStats.sample_count > 0);
  const dpPa = filterData?.dp_pa ?? null;
  const breakthrough = Boolean(filterData?.breakthrough_detected);

  const sourceLabel = (() => {
    switch (filterData?.data_source) {
      case 'REAL_DP_PM_AND_CALENDAR':
        return isThai ? 'ประมาณจาก ΔP + ฝุ่นในกล่อง (PMS5003) + วันเปลี่ยน' : 'Estimated from ΔP + PM in the box (PMS5003) + replacement date';
      case 'REAL_DP_AND_CALENDAR':
        return isThai ? 'คำนวณจาก ΔP + วันเปลี่ยนจริง' : 'Derived from ΔP + replacement date';
      case 'REAL_PM_AND_CALENDAR':
        return isThai ? 'ประมาณจากฝุ่นในกล่อง (PMS5003) + วันเปลี่ยน' : 'Estimated from PM in the box (PMS5003) + replacement date';
      case 'CALENDAR_ONLY':
        return isThai ? 'ประมาณการตามรอบปฏิทิน (รอข้อมูล PMS5003)' : 'Calendar estimate (awaiting PMS5003 readings)';
      default:
        return isThai
          ? 'ยังไม่ได้บันทึกวันเปลี่ยนแผงกรอง — บันทึกได้ที่หน้าซ่อมบำรุง'
          : 'No replacement date recorded — set on Maintenance page';
    }
  })();

  return (
    <>
      <div
        className="fixed inset-0 bg-[#131b2e]/25 backdrop-blur-[2px] z-50 transition-opacity"
        onClick={onClose}
      />
      <aside className="fixed top-0 right-0 h-full w-full sm:w-[440px] bg-white shadow-2xl z-50 flex flex-col justify-between border-l border-[#eaedff] animate-in slide-in-from-right duration-300 overflow-y-auto">
        {/* Header */}
        <div className="p-8 border-b border-[#eaedff] flex items-start justify-between bg-[#faf8ff]/50">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-[#dbe1ff] flex items-center justify-center text-[#004ac6] mt-0.5">
              <Filter size={20} />
            </div>
            <div className="flex flex-col">
              <h2 className="text-[20px] font-bold text-[#131b2e] leading-tight">
                {isThai ? 'สถานะแผงกรองใยแก้ว (Paint Arrestor)' : 'Fiberglass Paint Arrestor'}
              </h2>
              <span className="text-[12px] text-[#434655] mt-1 flex items-center gap-1.5 font-medium">
                <span className="w-2 h-2 rounded-full bg-[#004ac6] inline-block" />
                {isThai ? 'แผงกรองของตู้พ่นสี • กล่องไม่ได้วัดโดยตรง' : 'Spray booth filter • Not measured by the box'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full hover:bg-[#eaedff] flex items-center justify-center text-[#434655] hover:text-[#131b2e] transition-colors cursor-pointer text-[20px] font-light"
          >
            ✕
          </button>
        </div>

        {/* Telemetry Cards */}
        <div className="p-8 flex-1 flex flex-col justify-around gap-6 my-2">
          {/* Card 1: Differential Pressure (ΔP) */}
          <div className="flex flex-col p-6 rounded-2xl bg-[#f2f3ff]/60 hover:bg-[#f2f3ff] transition-colors border border-[#eaedff]">
            <span className="text-[12px] font-semibold text-[#434655] tracking-wider mb-1">
              {isThai ? 'แรงดันตกคร่อมหน้า-หลังแผงกรอง (ΔP)' : 'Differential Pressure (ΔP)'}
            </span>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-[48px] font-bold text-[#131b2e] tracking-tight leading-none tabular-nums">
                {dpPa != null ? dpPa : '—'}
              </span>
              <span className="text-[20px] font-medium text-[#434655]">Pa</span>
            </div>
            <span className="text-[12px] text-[#505f76] font-medium mt-2">
              {dpPa != null
                ? (isThai
                  ? `เตือน ≥ ${filterData?.dp_warn_pa ?? 150} Pa · เปลี่ยน ≥ ${filterData?.dp_crit_pa ?? 250} Pa`
                  : `Warn ≥ ${filterData?.dp_warn_pa ?? 150} Pa · Replace ≥ ${filterData?.dp_crit_pa ?? 250} Pa`)
                : (isThai
                  ? 'ยังไม่ได้ติดตั้งเซนเซอร์วัดแรงดัน ΔP (รองรับการพัฒนาต่อในอนาคต)'
                  : 'No ΔP sensor installed (reserved for future expansion)')}
            </span>
          </div>

          {/* Card 2: PM2.5 inside the sensor box, used as a loading proxy */}
          <div className="flex flex-col p-6 rounded-2xl bg-[#f2f3ff]/60 hover:bg-[#f2f3ff] transition-colors border border-[#eaedff]">
            <span className="text-[12px] font-semibold text-[#434655] tracking-wider mb-1">
              {isThai ? 'ฝุ่น PM2.5 เฉลี่ยในกล่องเซนเซอร์ (PMS5003)' : 'Average PM2.5 in the sensor box (PMS5003)'}
            </span>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-[48px] font-bold text-[#131b2e] tracking-tight leading-none tabular-nums">
                {hasPmData && pmStats.avg_pm25 != null ? pmStats.avg_pm25 : '—'}
              </span>
              <span className="text-[18px] font-medium text-[#434655]">µg/m³</span>
            </div>
            <span className="text-[12px] text-[#505f76] font-medium mt-2">
              {hasPmData
                ? (isThai
                  ? `สะสม ${pmStats.cumulative_pm25_ug_m3_h} µg/m³·ชม. (${pmStats.active_hours} ชม., ${pmStats.sample_count} เฟรม)`
                  : `Cumulative ${pmStats.cumulative_pm25_ug_m3_h} µg/m³·h (${pmStats.active_hours}h, ${pmStats.sample_count} frames)`)
                : (isThai
                  ? 'รอข้อมูล PMS5003 นับตั้งแต่วันเปลี่ยนแผงกรองล่าสุด'
                  : 'Awaiting PMS5003 readings since last filter replacement')}
            </span>
            {breakthrough && (
              <span className="mt-2 inline-flex items-center gap-1.5 text-[12px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-lg">
                {isThai
                  ? `⚠️ PM2.5 เฉลี่ย 24 ชม. (${pmStats?.recent_24h_pm25} µg/m³) ในกล่องสูงต่อเนื่อง ควรตรวจแผงกรองด้วยตา`
                  : `⚠️ 24h avg PM2.5 (${pmStats?.recent_24h_pm25} µg/m³) in the box stays high. Inspect the filter by eye.`}
              </span>
            )}
          </div>

          {/* Card 3: Fiberglass Filter Remaining Life */}
          <div className="flex flex-col p-6 rounded-2xl bg-[#f2f3ff]/60 hover:bg-[#f2f3ff] transition-colors border border-[#eaedff]">
            <span className="text-[12px] font-semibold text-[#434655] tracking-wider mb-1">
              {isThai ? 'อายุการใช้งานแผงกรองใยแก้ว' : 'Fiberglass Filter Life'}
            </span>
            <div className="flex items-baseline gap-1 mt-1">
              <span className="text-[48px] font-bold text-[#131b2e] tracking-tight leading-none tabular-nums">
                {mediaPercent != null ? mediaPercent : '—'}
              </span>
              {mediaPercent != null && (
                <span className="text-[24px] font-semibold text-[#434655]">%</span>
              )}
            </div>
            {filterData?.configured && (
              <span className="text-[12px] text-[#131b2e] font-semibold mt-1.5">
                {isThai
                  ? `เปลี่ยนล่าสุด: ${filterData.replacedDate || '—'} · คงเหลือ ~${filterData.rul ?? '—'} วัน (รอบ ${filterData.lifespan} วัน)`
                  : `Replaced: ${filterData.replacedDate || '—'} · Est. ~${filterData.rul ?? '—'}d left (${filterData.lifespan}d cycle)`}
              </span>
            )}
            <span className="text-[12px] text-[#434655] font-medium mt-1.5 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#505f76] inline-block shrink-0" />
              {sourceLabel}
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="p-8 border-t border-[#eaedff] bg-[#faf8ff]/30 flex items-center justify-between">
          <span className="text-[12px] text-[#434655]">
            {lastUpdated
              ? `${isThai ? 'อัปเดตล่าสุด' : 'Updated'}: ${new Date(lastUpdated).toLocaleTimeString()}`
              : (isThai ? 'ไม่มีข้อมูลเวลาอัปเดต' : 'Not synced')}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2 rounded-full bg-[#e2e7ff] hover:bg-[#d0e1fb] text-[#131b2e] font-semibold text-[13px] transition-colors cursor-pointer"
          >
            {isThai ? 'ปิดหน้าต่าง' : 'Dismiss'}
          </button>
        </div>
      </aside>
    </>
  );
}
