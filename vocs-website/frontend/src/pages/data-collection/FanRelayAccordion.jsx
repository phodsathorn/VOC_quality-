import { ChevronDown, ChevronUp, Fan } from 'lucide-react';
import { countActiveFans } from '../../utils/fanState';

// Extracted from pages/DataCollection.jsx (2026-12-20); markup unchanged, state stays in the page.
export default function FanRelayAccordion({
  fans,
  handleSetFans,
  isFanStateKnown,
  isThai,
  isUpdatingFans,
  setShowFanControls,
  showFanControls,
  t,
}) {
  // Offline or stale: the last command may not be what the fans are doing now.
  const shown = isFanStateKnown ? fans : {};
  const unknownText = isThai ? 'ไม่ทราบสถานะ' : 'Unknown';

  return (
    <div className="bg-white rounded-3xl shadow-xs border border-[#eaedff] overflow-hidden">
      <button
        type="button"
        aria-expanded={showFanControls}
        onClick={() => setShowFanControls((prev) => !prev)}
        className="w-full px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-[#f8f9ff] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-[#e2e7ff] flex items-center justify-center text-[#004ac6]">
            <Fan size={17} className={countActiveFans(shown) > 0 ? 'animate-spin' : ''} />
          </div>
          <span className="text-[14px] font-semibold text-[#131b2e]">
            {t('dcAccordionFansTitle', '2-Fan Relay Controller')}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {[
            { label: isThai ? 'ดูดเข้าเซนเซอร์' : 'Sensor Intake', active: shown.fan3 },
            { label: isThai ? 'ระบายออก' : 'Exhaust Out', active: shown.fan2 },
          ].map((pill) => (
            <span
              key={pill.label}
              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                pill.active
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-[#f2f3ff] text-[#505f76] border-[#eaedff]'
              }`}
            >
              {pill.label}: {!isFanStateKnown ? '—' : pill.active ? (isThai ? 'เปิด' : 'ON') : (isThai ? 'ปิด' : 'OFF')}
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
              onClick={() => handleSetFans(false, false, 'STAGE1_BASELINE_OFF')}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition-all cursor-pointer ${
                isFanStateKnown && !fans.fan2 && !fans.fan3
                  ? 'bg-[#004ac6] text-white border-[#004ac6]'
                  : 'bg-[#f2f3ff] text-[#131b2e] border-[#eaedff] hover:bg-[#eaedff]'
              }`}
            >
              {isThai ? '1. วัดอากาศสะอาด / แช่สารให้นิ่ง (ปิดทั้งหมด)' : '1. Baseline / Static Hold (All OFF)'}
            </button>
            <button
              type="button"
              disabled={isUpdatingFans}
              onClick={() => handleSetFans(false, true, 'STAGE2_EXPOSURE_PUSH_PULL')}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition-all cursor-pointer ${
                isFanStateKnown && !fans.fan2 && fans.fan3
                  ? 'bg-[#004ac6] text-white border-[#004ac6]'
                  : 'bg-[#f2f3ff] text-[#131b2e] border-[#eaedff] hover:bg-[#eaedff]'
              }`}
            >
              {isThai ? '2. ดูดสารเข้า Chamber 2 (เปิดพัดลมดูดเข้า)' : '2. Exposure (Intake ON)'}
            </button>
            <button
              type="button"
              disabled={isUpdatingFans}
              onClick={() => handleSetFans(true, true, 'STAGE4_PURGE_ALL')}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition-all cursor-pointer ${
                isFanStateKnown && fans.fan2 && fans.fan3
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
              }`}
            >
              {isThai ? '3. ระบายอากาศทิ้ง 100% (เปิดทั้ง 2 ตัว)' : '3. Purge Exhaust (Both ON)'}
            </button>
            <button
              type="button"
              disabled={isUpdatingFans}
              onClick={() => handleSetFans(fans.fan2, fans.fan3, 'TOGGLE_POLARITY', !fans.active_low)}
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
    
          {/* Individual fan cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              {
                key: 'fan3',
                pin: 'Chamber 2 · Intake',
                titleTh: 'พัดลมดูดเข้าห้องเซนเซอร์ (Chamber 2)',
                titleEn: 'Sensor Chamber Intake Fan (Ch.2)',
                descTh: 'ดูดไอสารเคมีจากห้องวางสาร (Chamber 1) ผ่านท่อเชื่อมเข้ามาในห้องเซนเซอร์',
                descEn: 'Pulls chemical vapor from Chamber 1 through the duct into Chamber 2',
                active: shown.fan3,
              },
              {
                key: 'fan2',
                pin: 'Chamber 2 · Exhaust',
                titleTh: 'พัดลมเป่าออก / ระบายทิ้ง (Chamber 2)',
                titleEn: 'Chamber 2 Exhaust / Purge Fan',
                descTh: 'ดูดไล่ไอสารเคมีออกจากห้องเซนเซอร์ทิ้งไปภายนอก (Purge)',
                descEn: 'Purges chemical vapor out of the sensor chamber to exhaust',
                active: shown.fan2,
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
                    if (item.key === 'fan2') handleSetFans(!fans.fan2, fans.fan3, 'MANUAL_FAN2');
                    else handleSetFans(fans.fan2, !fans.fan3, 'MANUAL_FAN3');
                  }}
                  className={`px-3.5 py-2 rounded-xl text-[12px] font-semibold border transition-all flex items-center gap-1.5 shrink-0 cursor-pointer ${
                    item.active
                      ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700 shadow-xs'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${item.active ? 'bg-white animate-pulse' : 'bg-slate-400'}`} />
                  <span>{!isFanStateKnown ? unknownText : item.active ? (isThai ? 'เปิด (ON)' : 'ON') : (isThai ? 'ปิด (OFF)' : 'OFF')}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
