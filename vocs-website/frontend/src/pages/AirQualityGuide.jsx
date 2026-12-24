import { useState } from 'react';
import {
  Info, Calculator, X, Users, ShieldAlert,
  HardHat, Activity
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useLive } from '../context/LiveContext';
import { AQI_CAP, AQI_LEVELS, aqiScalePercent, calculatePm25Aqi, getAqiCategory } from '../utils/aqiHelper';

export default function AirQualityGuide() {
  const { t, lang } = useLanguage();
  const { liveData, isDeviceOnline } = useLive();

  const liveAqi = liveData?.aqi?.value ?? calculatePm25Aqi(liveData?.environment?.pm25);
  const liveCategory = getAqiCategory(liveAqi);
  const livePinPercent = aqiScalePercent(liveAqi);

  const [selectedLevel, setSelectedLevel] = useState(null);
  const [isMethodModalOpen, setIsMethodModalOpen] = useState(false);
  const [isCalcModalOpen, setIsCalcModalOpen] = useState(false);

  // Quick Calculator state
  const [calcVal, setCalcVal] = useState('38');

  const calcAqi = calculatePm25Aqi(calcVal);
  const calcLevel = getAqiCategory(calcAqi);

  return (
    <div className="max-w-6xl w-full mx-auto flex flex-col gap-6">
      {/* ── Block 1: Top Card matching Stitch AI (Air Quality Scale & Status) ── */}
      <section className="w-full bg-white rounded-3xl p-6 sm:p-8 shadow-xs border border-[#eaedff] flex flex-col justify-between">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-col">
            <h1 className="text-[24px] font-bold tracking-tight text-[#131b2e] leading-tight">
              {t('airQualityIndex', 'Air Quality Index')}
            </h1>
            <p className="text-[13px] text-[#505f76] mt-0.5">
              {t('pcdStandardsDesc', 'Pollution Control Department (PCD) standards for industrial workplace safety')}
            </p>
          </div>

          <div className="flex items-center gap-3 bg-[#f2f3ff] px-4 py-2 rounded-2xl self-start sm:self-auto">
            <div className="flex flex-col">
              <span className="text-[10px] uppercase font-bold tracking-wider text-[#505f76]">
                {liveAqi != null && !isDeviceOnline
                  ? (lang === 'TH' ? 'ค่าก่อนออฟไลน์ (ประมาณ)' : 'Before offline (estimate)')
                  : t('currentValue', 'Current value (estimate)')}
              </span>
              <span className="text-[32px] font-bold text-[#131b2e] leading-none tabular-nums">
                {liveAqi != null ? liveAqi : '—'}
              </span>
            </div>
            <div className="h-8 w-px bg-[#eaedff]" />
            <div
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border"
              style={
                liveCategory
                  ? {
                      backgroundColor: `${liveCategory.color}20`,
                      borderColor: `${liveCategory.color}50`,
                      color: '#131b2e',
                    }
                  : { backgroundColor: '#f1f5f9', borderColor: '#cbd5e1', color: '#475569' }
              }
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: liveCategory?.color || '#94a3b8' }}
              />
              <span className="text-[13px] font-semibold leading-none">
                {liveCategory
                  ? (lang === 'TH' ? liveCategory.labelTh : liveCategory.labelEn)
                  : (lang === 'TH' ? 'ไม่มีข้อมูลสด' : 'Offline')}
              </span>
            </div>
          </div>
        </div>

        {/* 5-Color Horizontal Scale with Dynamic Live Indicator Pin */}
        <div className="mt-8 mb-2 relative w-full">
          {livePinPercent != null && (
            <div
              className="absolute -top-7 -translate-x-1/2 flex flex-col items-center pointer-events-none select-none z-10 transition-all duration-500"
              style={{ left: `${livePinPercent.toFixed(1)}%` }}
            >
              <span className="text-[11px] font-bold text-[#131b2e] px-1.5 py-0.5 rounded-md bg-white shadow-xs border border-[#eaedff] leading-none mb-0.5 tabular-nums">
                {liveAqi}
              </span>
              <div className="w-0 h-0 border-l-[4px] border-l-transparent border-r-[4px] border-r-transparent border-t-[5px] border-t-[#131b2e]" />
            </div>
          )}

          {/* Segmented Bar */}
          <div className="w-full h-3 rounded-full overflow-hidden flex shadow-inner bg-[#f2f3ff]">
            {AQI_LEVELS.map((l) => (
              <div
                key={l.level}
                className="h-full flex-1"
                style={{ backgroundColor: l.color }}
                title={`${l.rangeStr}: ${lang === 'TH' ? l.labelTh : l.labelEn}`}
              />
            ))}
          </div>

          {/* Interval Labels */}
          <div className="relative w-full text-[11px] text-[#505f76] font-medium mt-2.5 h-4 select-none">
            <span className="absolute left-0 text-left whitespace-nowrap">0</span>
            <span className="absolute left-[20%] -translate-x-1/2 whitespace-nowrap">25</span>
            <span className="absolute left-[40%] -translate-x-1/2 whitespace-nowrap">50</span>
            <span className="absolute left-[60%] -translate-x-1/2 whitespace-nowrap">100</span>
            <span className="absolute left-[80%] -translate-x-1/2 whitespace-nowrap">200</span>
            <span className="absolute right-0 text-right whitespace-nowrap font-semibold">201+</span>
          </div>
        </div>
      </section>

      {/* ── Block 2: Five Equal Level Cards (Clickable for Detail Modal) ── */}
      <section className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4 w-full">
        {AQI_LEVELS.map((lvl) => (
          <div
            key={lvl.level}
            onClick={() => setSelectedLevel(lvl)}
            className={`bg-white rounded-3xl p-5 border shadow-xs flex flex-col justify-between hover:shadow-md transition-all cursor-pointer min-h-[170px] ${
              liveCategory?.level === lvl.level
                ? 'border-[#004ac6] ring-2 ring-[#004ac6]/30'
                : 'border-[#eaedff]'
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-3">
                <span
                  className="w-3.5 h-3.5 rounded-full shadow-xs"
                  style={{ backgroundColor: lvl.color }}
                />
                <span className="text-[11px] font-semibold text-[#505f76] bg-[#f2f3ff] px-2 py-0.5 rounded-full font-mono">
                  {lvl.rangeStr}
                </span>
              </div>
              <h3 className="text-[18px] font-bold text-[#131b2e] leading-tight">
                {lang === 'TH' ? lvl.labelTh : lvl.labelEn}
              </h3>
            </div>
            <p className="text-[12px] text-[#505f76] mt-4 leading-relaxed font-normal">
              {lang === 'TH' ? lvl.descriptionTh : lvl.description}
            </p>
          </div>
        ))}
      </section>

      {/* ── Block 3: Bottom Slim Utility Row matching Stitch ── */}
      <section className="w-full flex items-center justify-start gap-3 pt-1">
        <button
          type="button"
          onClick={() => setIsMethodModalOpen(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-[13px] font-medium text-[#131b2e] hover:text-[#004ac6] bg-white hover:bg-[#eaedff] border border-[#eaedff] shadow-2xs transition-all cursor-pointer"
        >
          <Info size={16} className="text-[#004ac6]" />
          <span>{t('howCalculated', 'How it is calculated')}</span>
        </button>
        <button
          type="button"
          onClick={() => setIsCalcModalOpen(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-[13px] font-medium text-[#131b2e] hover:text-[#004ac6] bg-white hover:bg-[#eaedff] border border-[#eaedff] shadow-2xs transition-all cursor-pointer"
        >
          <Calculator size={16} className="text-[#004ac6]" />
          <span>{t('calculator', 'Calculator')}</span>
        </button>
      </section>

      {/* ── Modal 1: Level Detail Modal matching Stitch AI ── */}
      {selectedLevel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#131b2e]/40 backdrop-blur-sm">
          <div className="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl border border-[#eaedff] p-6 sm:p-8 flex flex-col gap-5 z-10 animate-fade-in">
            <div className="flex items-start justify-between pb-3 border-b border-[#eaedff]">
              <div className="flex flex-col gap-1.5">
                <div>
                  <span
                    className="text-[12px] font-bold tracking-wider px-3 py-1 rounded-full font-mono"
                    style={{ backgroundColor: selectedLevel.bg, color: selectedLevel.text }}
                  >
                    AQI {selectedLevel.rangeStr}
                  </span>
                </div>
                <div className="flex items-baseline gap-2 mt-1">
                  <h2 className="text-[20px] text-[#131b2e] font-bold">
                    {lang === 'TH' ? selectedLevel.labelTh : selectedLevel.labelEn}
                  </h2>
                  <span className="text-[14px] text-[#505f76] font-normal">
                    ({lang === 'TH' ? selectedLevel.labelEn : selectedLevel.labelTh})
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLevel(null)}
                className="p-1.5 rounded-full hover:bg-[#eaedff] text-[#505f76] hover:text-[#131b2e] transition-colors cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            <div className="flex flex-col gap-3 py-1">
              <div className="p-3.5 rounded-2xl bg-[#f2f3ff] flex items-start gap-3">
                <div className="w-8 h-8 rounded-full bg-[#e2e7ff] flex items-center justify-center shrink-0 text-[#004ac6]">
                  <Users size={18} />
                </div>
                <div className="flex flex-col">
                  <span className="text-[12px] font-semibold text-[#131b2e] uppercase tracking-wider">
                    {t('generalPersonnel', 'General Personnel')}
                  </span>
                  <p className="text-[13px] text-[#505f76] leading-snug mt-1">
                    {lang === 'TH' ? selectedLevel.descriptionTh : selectedLevel.description}
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[#f2f3ff] flex items-start gap-3">
                <div className="w-8 h-8 rounded-full bg-[#FF7E00]/15 flex items-center justify-center shrink-0 text-[#c45a00]">
                  <ShieldAlert size={18} />
                </div>
                <div className="flex flex-col">
                  <span className="text-[12px] font-semibold text-[#c45a00] uppercase tracking-wider">
                    {t('sensitiveGroups', 'Sensitive & Vulnerable Groups')}
                  </span>
                  <p className="text-[13px] text-[#505f76] leading-snug mt-1">
                    {lang === 'TH' ? selectedLevel.sensitiveTh : selectedLevel.sensitive}
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[#f2f3ff] flex items-start gap-3">
                <div className="w-8 h-8 rounded-full bg-[#dbe1ff] flex items-center justify-center shrink-0 text-[#004ac6]">
                  <HardHat size={18} />
                </div>
                <div className="flex flex-col">
                  <span className="text-[12px] font-semibold text-[#004ac6] uppercase tracking-wider">
                    {t('ppeGuideline', 'PPE Protocol & Guidelines')}
                  </span>
                  <p className="text-[13px] text-[#505f76] leading-snug mt-1">
                    {lang === 'TH' ? selectedLevel.maskTh : selectedLevel.mask}{' '}
                    {lang === 'TH'
                      ? 'งานพ่นสีและสารเคมียังต้องใช้ PPE ตามข้อกำหนดของโรงงาน'
                      : 'Spraying and chemical work still needs the PPE your site requires.'}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end pt-2 border-t border-[#eaedff]">
              <button
                type="button"
                onClick={() => setSelectedLevel(null)}
                className="px-5 py-2 rounded-2xl bg-[#004ac6] text-white hover:bg-[#003ea8] text-[13px] font-medium transition-colors cursor-pointer shadow-xs"
              >
                {t('close', 'Close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal 2: Calculation Methodology Modal matching Stitch ── */}
      {isMethodModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#131b2e]/40 backdrop-blur-sm">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-8 shadow-2xl border border-[#eaedff] flex flex-col gap-4 animate-fade-in">
            <div className="flex items-center justify-between pb-3 border-b border-[#eaedff]">
              <div className="flex items-center gap-2 text-[#004ac6] font-semibold text-[15px]">
                <Calculator size={20} />
                <span>{t('calculationMethodTitle', 'Calculation Methodology')}</span>
              </div>
              <button
                type="button"
                onClick={() => setIsMethodModalOpen(false)}
                className="text-[#505f76] hover:text-[#131b2e] p-1 rounded-full hover:bg-[#eaedff] transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="py-2 text-[13px] text-[#131b2e] flex flex-col gap-3">
              <p className="text-[#505f76] leading-relaxed">
                {t('calculationMethodDesc', 'AQI is computed by standard piecewise linear interpolation between defined pollutant concentration breakpoints:')}
              </p>
              <div className="bg-[#f2f3ff] p-3.5 rounded-2xl font-mono text-[12px] text-[#004ac6] overflow-x-auto border border-[#eaedff]">
                AQI = [(I_high - I_low) / (C_high - C_low)] × (C - C_low) + I_low
              </div>
              <div className="space-y-1.5 text-[#505f76] pt-1 text-[12px]">
                <table className="w-full text-left tabular-nums">
                  <thead>
                    <tr><th className="py-1">PM2.5 (µg/m³)</th><th>AQI</th><th>{lang === 'TH' ? 'ระดับ' : 'Level'}</th></tr>
                  </thead>
                  <tbody>
                    {['0 - 15.0', '15.1 - 25.0', '25.1 - 37.5', '37.6 - 75.0', '75.1+'].map((c, i) => (
                      <tr key={c} className="border-t border-[#eaedff]">
                        <td className="py-1">{c}</td>
                        <td>{AQI_LEVELS[i].rangeStr}</td>
                        <td>{lang === 'TH' ? AQI_LEVELS[i].labelTh : AQI_LEVELS[i].labelEn}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div>
                  {lang === 'TH'
                    ? `ค่าทางการใช้ PM2.5 เฉลี่ย 24 ชม. แต่หน้านี้ใช้ค่าล่าสุดจากกล่อง จึงเป็นค่าประมาณ เหนือ 75 µg/m³ เกณฑ์ไม่ได้กำหนดค่าสูงสุด ระบบจึงคำนวณต่อและหยุดที่ ${AQI_CAP}`
                    : `The official index uses a 24 h average. This page uses the box's latest reading, so it is an estimate. The scale has no upper limit above 75 µg/m³, so we extend it and stop at ${AQI_CAP}.`}
                </div>
                <div>• <strong>C:</strong> {lang === 'TH' ? 'ค่าความเข้มข้นของสารมลพิษที่ตรวจวัดได้' : 'Pollutant concentration value'}</div>
                <div>• <strong>[C_low, C_high]:</strong> {lang === 'TH' ? 'ช่วงความเข้มข้นอ้างอิงของระดับนั้นๆ' : 'Concentration breakpoint bracket'}</div>
                <div>• <strong>[I_low, I_high]:</strong> {lang === 'TH' ? 'ช่วงค่าดัชนี AQI ที่ตรงกับระดับความเข้มข้น' : 'Corresponding AQI index bracket'}</div>
              </div>
            </div>

            <div className="pt-3 border-t border-[#eaedff] flex justify-end">
              <button
                type="button"
                onClick={() => setIsMethodModalOpen(false)}
                className="px-5 py-2 text-[13px] font-medium rounded-2xl bg-[#004ac6] text-white hover:bg-[#003ea8] transition-colors cursor-pointer shadow-xs"
              >
                {t('close', 'Close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal 3: Quick Calculator Modal matching Stitch ── */}
      {isCalcModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#131b2e]/40 backdrop-blur-sm">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl border border-[#eaedff] flex flex-col gap-4 animate-fade-in">
            <div className="flex items-center justify-between pb-3 border-b border-[#eaedff]">
              <div className="flex items-center gap-2 text-[#004ac6] font-semibold text-[15px]">
                <Activity size={20} />
                <span>{t('aqiQuickCalc', 'AQI Quick Calculator')}</span>
              </div>
              <button
                type="button"
                onClick={() => setIsCalcModalOpen(false)}
                className="text-[#505f76] hover:text-[#131b2e] p-1 rounded-full hover:bg-[#eaedff] transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="py-2 flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76]">
                  {lang === 'TH' ? 'PM2.5 เฉลี่ย 24 ชม.' : 'PM2.5, 24 h average'}
                </label>
                <div className="flex items-center rounded-2xl bg-[#f2f3ff] border border-[#eaedff] overflow-hidden">
                  <input
                    type="number"
                    min="0"
                    aria-label="PM2.5"
                    value={calcVal}
                    onChange={(e) => setCalcVal(e.target.value)}
                    className="w-full px-3 py-2.5 bg-transparent text-[13px] font-semibold text-[#131b2e] focus:outline-none font-mono"
                  />
                  <span className="px-3 py-2.5 bg-[#eaedff] text-[11px] text-[#505f76] font-medium font-mono">
                    µg/m³
                  </span>
                </div>
              </div>

              {/* Live Calculated Result Card */}
              <div
                className="p-4 rounded-2xl border flex items-center justify-between gap-3"
                style={{ backgroundColor: calcLevel?.bg ?? '#f1f5f9', borderColor: calcLevel?.border ?? '#cbd5e1' }}
              >
                <div className="flex flex-col">
                  <span className="text-[13px] font-bold" style={{ color: calcLevel?.text ?? '#475569' }}>
                    {calcLevel
                      ? `${lang === 'TH' ? calcLevel.labelTh : calcLevel.labelEn} (AQI ${calcAqi})`
                      : (lang === 'TH' ? 'ใส่ค่าตั้งแต่ 0 ขึ้นไป' : 'Enter a value of 0 or more')}
                  </span>
                  {calcLevel && (
                    <span className="text-[11px] font-medium text-[#505f76] mt-0.5">
                      {lang === 'TH' ? calcLevel.descriptionTh : calcLevel.description}
                    </span>
                  )}
                </div>
                <div className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: calcLevel?.color ?? '#94a3b8' }} />
              </div>
            </div>

            <div className="pt-3 border-t border-[#eaedff] flex justify-end">
              <button
                type="button"
                onClick={() => setIsCalcModalOpen(false)}
                className="px-5 py-2 text-[13px] font-medium rounded-2xl bg-[#004ac6] text-white hover:bg-[#003ea8] transition-colors cursor-pointer shadow-xs"
              >
                {t('done', 'Done')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
