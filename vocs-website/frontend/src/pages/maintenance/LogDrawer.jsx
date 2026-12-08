import React from 'react';
import { X, Wrench } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

export default function LogDrawer({
  isOpen,
  onClose,
  logType,
  setLogType,
  logSensor,
  setLogSensor,
  logNote,
  setLogNote,
  onSubmit,
}) {
  const { t, lang } = useLanguage();

  if (!isOpen) return null;

  return (
    <>
      <div
        className="fixed inset-0 bg-[#131b2e]/25 backdrop-blur-[2px] z-50 transition-opacity"
        onClick={onClose}
      />
      <aside className="fixed right-0 top-0 h-full w-full sm:w-[460px] bg-white shadow-2xl z-50 flex flex-col justify-between border-l border-[#eaedff] transition-transform duration-300 ease-out">
        <div className="p-6 border-b border-[#eaedff] flex items-center justify-between bg-[#f2f3ff]/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[#e2e7ff] flex items-center justify-center text-[#004ac6]">
              <Wrench size={20} />
            </div>
            <div>
              <h2 className="text-[18px] font-semibold text-[#131b2e] leading-tight">
                {t('addMaintenanceLog', 'Add Maintenance Log')}
              </h2>
              <span className="text-[12px] text-[#505f76] mt-0.5 block">
                {t('recordCalibration', 'Record calibration or replacement')}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full hover:bg-[#eaedff] flex items-center justify-center text-[#505f76] hover:text-[#131b2e] transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={onSubmit} className="p-6 flex-1 flex flex-col gap-5 overflow-y-auto">
          <div className="flex flex-col gap-1.5">
            <label className="text-[12px] uppercase tracking-wider text-[#505f76] font-semibold" htmlFor="log-type">
              {t('type', 'Log type')}
            </label>
            <select
              id="log-type"
              value={logType}
              onChange={(e) => setLogType(e.target.value)}
              className="w-full bg-[#f2f3ff] text-[#131b2e] rounded-2xl py-3 px-4 text-[14px] font-medium focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 cursor-pointer"
            >
              <option value="Zero Calibration">Zero Calibration</option>
              <option value="Span Calibration">Span Calibration</option>
              <option value="Filter Replacement">Filter Replacement</option>
              <option value="Sensor Replacement">Sensor Replacement</option>
              <option value="Routine Inspection">Routine Inspection</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[12px] uppercase tracking-wider text-[#505f76] font-semibold" htmlFor="log-sensor">
              {t('targetSensor', 'Target sensor / filter')}
            </label>
            <select
              id="log-sensor"
              value={logSensor}
              onChange={(e) => setLogSensor(e.target.value)}
              className="w-full bg-[#f2f3ff] text-[#131b2e] rounded-2xl py-3 px-4 text-[14px] font-medium focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 cursor-pointer"
            >
              <option value="MQ-2 (Smoke / LPG / Methane)">MQ-2 (Smoke / LPG / Methane)</option>
              <option value="MQ-3 (Alcohol / Benzene / Thinner)">MQ-3 (Alcohol / Benzene / Thinner)</option>
              <option value="MQ-8 (Hydrogen H2)">MQ-8 (Hydrogen H2)</option>
              <option value="MQ-135 (NH3 / Benzene / CO2)">MQ-135 (NH3 / Benzene / CO2)</option>
              <option value="CCS811 (TVOC / eCO2)">CCS811 (TVOC / eCO2)</option>
              <option value="MiCS-6814 (CO / NO2 / NH3)">MiCS-6814 (CO / NO2 / NH3)</option>
              <option value="PMS5003 (PM1.0 / PM2.5 / PM10)">PMS5003 (PM1.0 / PM2.5 / PM10)</option>
              <option value="DHT22 (Temperature / Humidity)">DHT22 (Temperature / Humidity)</option>
              <option value="HEPA Filter">HEPA Filter</option>
              <option value="Carbon Filter">Carbon Filter</option>
              <option value="UV Lamp">UV Lamp</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[12px] uppercase tracking-wider text-[#505f76] font-semibold" htmlFor="log-note">
              {t('note', 'Notes')}
            </label>
            <textarea
              id="log-note"
              rows={4}
              value={logNote}
              onChange={(e) => setLogNote(e.target.value)}
              placeholder={lang === 'TH' ? 'บันทึกก๊าซมาตรฐาน ค่าการสอบเทียบ หรือแรงดันตกคร่อมตัวกรอง...' : 'Record gas standard, calibration values, or filter differential pressure...'}
              className="w-full bg-[#f2f3ff] text-[#131b2e] rounded-2xl p-4 text-[14px] font-normal focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 resize-none"
            />
          </div>

          <div className="mt-auto pt-6 border-t border-[#eaedff] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-2xl bg-[#eaedff] text-[#131b2e] text-[14px] font-medium hover:bg-[#dbe1ff] transition-colors cursor-pointer"
            >
              {t('cancel', 'Cancel')}
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-2xl bg-[#004ac6] text-white text-[14px] font-medium shadow-xs hover:bg-[#003ea8] transition-colors cursor-pointer"
            >
              {t('save', 'Save log')}
            </button>
          </div>
        </form>
      </aside>
    </>
  );
}

