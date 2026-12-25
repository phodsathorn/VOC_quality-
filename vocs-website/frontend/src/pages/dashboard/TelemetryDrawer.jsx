import React, { useState } from 'react';
import { Radio, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getUnitMode, setUnitMode } from '../../utils/ppmConverter';

export default function TelemetryDrawer({
  isOpen,
  onClose,
  hasWarning,
  hasFault,
  allProbes,
  reading,
  r0CapturedAt = null,
  no2R0OutOfRange = false,
  boxId,
}) {
  const { t, isThai } = useLanguage();
  const [unitMode, setLocalUnitMode] = useState(() => getUnitMode());

  const handleUnitChange = (nextMode) => {
    setLocalUnitMode(nextMode);
    setUnitMode(nextMode);
  };

  if (!isOpen) return null;

  return (
    <>
      <div
        onClick={onClose}
        className="fixed inset-0 bg-[#283044]/20 backdrop-blur-[2px] z-50 transition-opacity"
      />
      <aside
        aria-label="Live sensor telemetry"
        className="fixed top-0 right-0 h-full w-full sm:w-[580px] max-w-[100vw] bg-white shadow-2xl z-50 flex flex-col justify-between border-l border-[#eaedff] transition-transform duration-300 translate-x-0"
      >
        <div className="flex flex-col h-full overflow-hidden">
          {/* Drawer Header */}
          <div className="h-16 px-5 sm:px-6 border-b border-[#eaedff] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-full bg-[#004ac6]/10 flex items-center justify-center text-[#004ac6]">
                <Radio size={18} />
              </div>
              <div>
                <h2 className="text-[18px] font-semibold leading-tight text-[#131b2e]">
                  {t('liveTelemetryTitle')}
                </h2>
                <span className="text-[11px] text-[#505f76]">
                  {isThai ? 'กล่องรวมสัญญาณ BOX-001 · 12 แชนแนลตรวจวัด' : 'Sensor Enclosure BOX-001 · 12 Channels'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full text-[#505f76] hover:text-[#131b2e] hover:bg-[#eaedff] transition-colors flex items-center justify-center cursor-pointer"
            >
              <X size={20} />
            </button>
          </div>

          {/* Drawer Body / Table Content */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="inline-flex items-center rounded-xl bg-[#f2f3ff] p-1 border border-[#eaedff]" role="group" aria-label={isThai ? 'หน่วยแสดงผลเซนเซอร์' : 'Sensor display unit'}>
                <button
                  type="button"
                  aria-pressed={unitMode === 'ppm'}
                  onClick={() => handleUnitChange('ppm')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                    unitMode === 'ppm'
                      ? 'bg-white text-[#004ac6] shadow-xs'
                      : 'text-[#505f76] hover:text-[#131b2e]'
                  }`}
                >
                  {isThai ? 'แสดง ppm โดยประมาณ' : 'With estimated ppm'}
                </button>
                <button
                  type="button"
                  aria-pressed={unitMode === 'raw'}
                  onClick={() => handleUnitChange('raw')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                    unitMode === 'raw'
                      ? 'bg-white text-[#004ac6] shadow-xs'
                      : 'text-[#505f76] hover:text-[#131b2e]'
                  }`}
                >
                  {isThai ? 'ค่าดิบ (ADC / mV)' : 'Raw (ADC / mV)'}
                </button>
              </div>
              {hasFault ? (
                <div className="flex items-center gap-1.5 text-[11px] text-red-700 font-medium">
                  <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
                  {t('sensorFaultDetected')}
                </div>
              ) : hasWarning ? (
                <div className="flex items-center gap-1.5 text-[11px] text-[#943700] font-medium">
                  <span className="w-2 h-2 rounded-full bg-[#f97316] animate-pulse" />
                  {t('warningExceeded')}
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-[11px] text-[#00AA55] font-medium">
                  <span className="w-2 h-2 rounded-full bg-[#00CC66] animate-pulse" />
                  {t('allSystemsNominal')}
                </div>
              )}
            </div>

            <div className="border border-[#eaedff] rounded-2xl overflow-x-auto bg-white shadow-xs">
              <table className="w-full text-left border-collapse text-[12.5px]">
                <thead>
                  <tr className="bg-[#f2f3ff] border-b border-[#eaedff] text-[#505f76] font-medium text-[11.5px]">
                    <th className="py-2.5 px-2.5 whitespace-nowrap">{t('sensorIdCol', isThai ? 'เซนเซอร์' : 'Sensor')}</th>
                    <th className="py-2.5 px-2.5">{t('targetGasCol', isThai ? 'ก๊าซเป้าหมาย' : 'Target')}</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">{t('valueCol', isThai ? 'ค่าที่วัดได้' : 'Value')}</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">{t('thresholdCol', isThai ? 'เกณฑ์' : 'Threshold')}</th>
                    <th className="py-2.5 px-2.5 text-center whitespace-nowrap">{t('statusCol', isThai ? 'สถานะ' : 'Status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eaedff] text-[#131b2e]">
                  {allProbes.map((probe) => (
                    <tr key={probe.id} className="hover:bg-[#eaedff]/40 transition-colors">
                      <td className="py-2.5 px-2.5 font-semibold text-[#004ac6] whitespace-nowrap">
                        <div className="flex flex-col">
                          <span>{probe.id}</span>
                          <span className="text-[10px] text-[#505f76] font-normal">{probe.name}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 text-[#131b2e] text-xs font-medium leading-snug">{probe.target}</td>
                      <td className="py-2.5 px-2.5 text-right font-medium tabular-nums whitespace-nowrap">
                        {unitMode === 'ppm' && probe.ppmVal ? (
                          <div className="flex flex-col items-end leading-tight">
                            <span className="font-semibold text-[#131b2e]">{probe.ppmVal}</span>
                            <span className="text-[10px] text-[#505f76] font-normal">{probe.val}</span>
                          </div>
                        ) : (
                          probe.val
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 text-right text-[#505f76] tabular-nums whitespace-nowrap">
                        {unitMode === 'ppm' && probe.ppmVal && probe.ppmThresh ? (
                          <div className="flex flex-col items-end leading-tight">
                            <span>{probe.ppmThresh}</span>
                            <span className="text-[10px]">{probe.thresh}</span>
                          </div>
                        ) : (
                          probe.thresh
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${
                            probe.isFault
                              ? 'bg-red-50 text-red-700 border-red-200/80'
                              : probe.isWarning
                                ? 'bg-amber-50 text-amber-800 border-amber-200/80'
                                : probe.hasValue === false
                                  ? 'bg-slate-100 text-slate-600 border-slate-200'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                          }`}
                        >
                          {probe.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {unitMode === 'ppm' && (
              <p className="mt-3 text-[11.5px] leading-relaxed text-[#505f76]">
                {r0CapturedAt
                  ? (isThai
                      ? `ppm เป็นค่าโดยประมาณจาก R0 ที่จับไว้เมื่อ ${new Date(r0CapturedAt).toLocaleString('th-TH')} สถานะตัดสินจากค่า ADC / mV เครื่องหมาย < หมายถึงแยกจากอากาศสะอาดไม่ได้`
                      : `ppm is an estimate from the R0 captured on ${new Date(r0CapturedAt).toLocaleString('en-GB')}. Status is based on ADC / mV. "<" means it cannot be told apart from clean air.`)
                  : (isThai
                      ? 'ยังไม่แสดง ppm เพราะเบราว์เซอร์นี้ไม่มี R0 ที่ระบุวันที่ กด Capture R0 ในหน้าบันทึกตัวอย่างเมื่ออากาศสะอาดและค่านิ่งแล้ว'
                      : 'No ppm yet: this browser has no dated R0. Press Capture R0 on Data Collection once the air is clean and readings are steady.')}
                {r0CapturedAt && no2R0OutOfRange && (isThai
                  ? ' ยังไม่ควรอ้างอิง ppm ของ NO₂ เพราะ R0 อยู่นอกช่วงใน datasheet'
                  : ' Do not rely on NO₂ ppm: its R0 is outside the datasheet range.')}
              </p>
            )}

            {/* Quick Summary Card inside Drawer */}
            <div className="mt-5 p-4 rounded-2xl bg-[#f2f3ff] border border-[#eaedff]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[12px] font-semibold text-[#131b2e]">{t('samplingRateLabel', isThai ? 'อัตราการสุ่มตัวอย่าง' : 'Sampling rate')}</span>
                <span className="text-[12px] text-[#505f76]">{t('samplingRateContinuous', isThai ? 'ต่อเนื่อง (3 วินาที)' : 'Continuous (3s)')}</span>
              </div>
              <div className="w-full bg-[#e2e7ff] h-1.5 rounded-full overflow-hidden">
                <div className="bg-[#004ac6] h-full rounded-full w-full" />
              </div>
              <p className="text-[11px] text-[#505f76] mt-2">
                {`${isThai ? 'ซิงค์ล่าสุด' : 'Last synced'}: ${
                  reading?.recorded_at
                    ? new Date(reading.recorded_at).toLocaleTimeString()
                    : (isThai ? 'ไม่มีข้อมูล' : 'No data')
                } · ${isThai ? 'ผ่าน ESP32 Wi-Fi (HTTPS)' : 'via ESP32 Wi-Fi (HTTPS)'}`}
              </p>
            </div>
          </div>

          {/* Drawer Footer */}
          <div className="p-4 sm:p-5 border-t border-[#eaedff] bg-white shrink-0 flex items-center justify-between">
            <span className="text-[12px] text-[#505f76]">
              {isThai ? 'รหัสกล่องตรวจวัด' : 'Enclosure ID'}: <span className="font-mono text-[#131b2e] font-semibold">{boxId || 'BOX-001'}</span>
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-[#eaedff] text-[#131b2e] text-[13px] font-medium hover:bg-[#dae2fd] transition-colors cursor-pointer"
            >
              {t('dismiss')}
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}

