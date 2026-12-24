import { aiUnavailableText } from '../../utils/aiResult';
import { BellOff, ChevronDown, Edit3, FlaskConical, Play, Sparkles, Square, Tag, Thermometer, User } from 'lucide-react';

// Extracted from pages/DataCollection.jsx (2026-12-20); markup unchanged, state stays in the page.
export default function AcquisitionCard({
  chamberL,
  dosePreview,
  liquidMl,
  setChamberL,
  setLiquidMl,
  abortAutoProtocol,
  activeSessionId,
  autoDurations,
  autoPreset,
  autoSkipPurgeRef,
  autoTest,
  compound,
  compoundDropdownOpen,
  compoundFiltering,
  compounds,
  concentration,
  curRh,
  curTemp,
  formatTimer,
  isSampling,
  lang,
  liveEnv,
  note,
  operator,
  pastSessions,
  requireAiClean,
  sampleId,
  selectAutoPreset,
  setAutoDurations,
  setAutoPreset,
  setCompound,
  setCompoundDropdownOpen,
  setCompoundFiltering,
  setConcentration,
  setNote,
  setOperator,
  setRequireAiClean,
  setSampleId,
  setShowAutoConfig,
  setSmartPurge,
  setSmartPurgeMaxSec,
  setSmartPurgeTargetPct,
  showAutoConfig,
  smartPurge,
  smartPurgeMaxSec,
  smartPurgeTargetPct,
  startAutoProtocol,
  t,
  toggleSampling,
}) {
  return (
    <div className="lg:col-span-4 bg-white rounded-3xl p-6 sm:p-7 shadow-xs border border-[#eaedff] flex flex-col justify-between min-h-[520px]">
      <div>
        <div className="flex items-center justify-between pb-5 border-b border-[#f2f3ff]">
          <span className="text-[12px] uppercase tracking-widest text-[#505f76] font-semibold">
            {t('newSample', 'New Sample')}
          </span>
          <FlaskConical size={18} className="text-[#737686]" />
        </div>
    
        <form className="space-y-4 pt-5" onSubmit={(e) => e.preventDefault()}>
          {/* Field 1: Chemical Compound (Free-type + Preset Suggestions ComboBox) */}
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between items-center">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76]" htmlFor="chem-select">
                {t('chemicalCompound', 'Chemical Compound')}
              </label>
              <span className="text-[10px] text-[#004ac6] font-medium">
                {lang === 'TH' ? 'พิมพ์เองหรือเลือกได้' : 'Type or pick'}
              </span>
            </div>
            <div className="relative">
              <input
                id="chem-select"
                type="text"
                autoComplete="off"
                value={compound}
                onFocus={() => { setCompoundFiltering(false); setCompoundDropdownOpen(true); }}
                onBlur={() => setTimeout(() => { setCompoundDropdownOpen(false); setCompoundFiltering(false); }, 150)}
                onChange={(e) => {
                  setCompound(e.target.value);
                  setCompoundFiltering(true);
                  setCompoundDropdownOpen(true);
                }}
                placeholder={
                  lang === 'TH'
                    ? 'พิมพ์ชื่อสารเอง เช่น ETHANOL, ACETONE หรือเลือก...'
                    : 'Type any compound (e.g. ETHANOL, ACETONE) or pick...'
                }
                className="w-full bg-[#f2f3ff] text-[#131b2e] text-[14px] font-medium rounded-2xl px-4 py-3 pr-10 focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20"
              />
              <button
                type="button"
                aria-label={lang === 'TH' ? 'เปิดรายการสารแนะนำ' : 'Toggle compound suggestions'}
                onMouseDown={(e) => {
                  e.preventDefault();
                  setCompoundFiltering(false);
                  setCompoundDropdownOpen((prev) => !prev);
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#505f76] hover:text-[#131b2e] cursor-pointer"
              >
                <ChevronDown
                  size={18}
                  className={`transition-transform ${compoundDropdownOpen ? 'rotate-180' : ''}`}
                />
              </button>
              {compoundDropdownOpen && (() => {
                const q = String(compound || '').trim().toLowerCase();
                const presetIds = new Set(compounds.map((c) => c.id.toUpperCase()));
                const pastCustom = Array.from(
                  new Set(
                    pastSessions
                      .map((s) => String(s.compound || '').trim())
                      .filter((lbl) => lbl && !presetIds.has(lbl.toUpperCase()))
                  )
                ).map((lbl) => ({ id: lbl, labelEn: `${lbl} (Recent)`, labelTh: `${lbl} (เคยบันทึก)` }));
                const allOptions = [...pastCustom, ...compounds];
                const filtered = compoundFiltering && q
                  ? allOptions.filter(
                      (c) =>
                        c.id.toLowerCase().includes(q) ||
                        c.labelEn.toLowerCase().includes(q) ||
                        c.labelTh.toLowerCase().includes(q)
                    )
                  : allOptions;
                const exactMatch = allOptions.some((c) => c.id.toLowerCase() === q);
                return (
                  <div className="absolute left-0 right-0 mt-1.5 max-h-64 overflow-y-auto bg-white rounded-2xl border border-[#eaedff] shadow-lg py-1.5 z-30">
                    {q && !exactMatch && (
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setCompound(compound.trim());
                          setCompoundDropdownOpen(false);
                          setCompoundFiltering(false);
                        }}
                        className="w-full px-3.5 py-2 text-left text-[13px] leading-snug text-[#004ac6] font-semibold bg-[#f2f3ff]/60 hover:bg-[#eaedff] cursor-pointer flex items-start justify-between gap-2"
                      >
                        <span className="whitespace-normal break-words">
                          {lang === 'TH' ? `ใช้ชื่อสารใหม่: "${compound.trim()}"` : `Use custom: "${compound.trim()}"`}
                        </span>
                        <span className="text-[10px] uppercase tracking-wider shrink-0 mt-0.5">Custom</span>
                      </button>
                    )}
                    {filtered.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setCompound(c.id);
                          setCompoundDropdownOpen(false);
                          setCompoundFiltering(false);
                        }}
                        className={`w-full px-3.5 py-2 text-left text-[13px] leading-snug transition-colors cursor-pointer flex flex-col gap-0.5 ${
                          String(compound).toLowerCase() === c.id.toLowerCase()
                            ? 'bg-[#eaedff] text-[#004ac6] font-semibold'
                            : 'text-[#131b2e] hover:bg-[#f2f3ff]'
                        }`}
                      >
                        <span className="whitespace-normal break-words">{lang === 'TH' ? c.labelTh : c.labelEn}</span>
                        <span className="text-[11px] font-mono text-[#737686]">{c.id}</span>
                      </button>
                    ))}
                  </div>
                );
              })()}
            </div>
          </div>
    
          {/* Field 2: Concentration */}
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between items-center">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76]" htmlFor="ppm-input">
                {t('concentration', 'Concentration')}
              </label>
              <span className="text-[11px] text-[#004ac6] font-semibold">
                {dosePreview?.ppmSource === 'ideal_gas'
                  ? (lang === 'TH' ? 'คำนวณจากปริมาตร' : 'From volume')
                  : dosePreview?.ppmSource === 'clean_air'
                    ? (lang === 'TH' ? 'อากาศสะอาด = 0' : 'Clean air = 0')
                    : t('targetCalibrated', 'Target Calibrated')}
              </span>
            </div>
            <div className="relative flex items-center">
              <input
                id="ppm-input"
                type="number"
                value={dosePreview && dosePreview.ppmSource !== 'manual' ? Math.round(dosePreview.target_ppm) : concentration}
                onChange={(e) => setConcentration(e.target.value)}
                readOnly={Boolean(dosePreview) && dosePreview.ppmSource !== 'manual'}
                className="w-full bg-[#f2f3ff] read-only:opacity-70 text-[#131b2e] text-[14px] font-medium rounded-2xl px-4 py-3 pr-14 focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 font-mono tabular-nums"
              />
              <span className="absolute right-4 text-[#505f76] pointer-events-none font-medium text-[12px]">
                ppm
              </span>
            </div>
          </div>
    
          {/* Field 2b: Liquid volume + chamber size (stored in their own columns, never in the compound name) */}
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5 min-w-0">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76]" htmlFor="liquid-ml-input">
                {lang === 'TH' ? 'ปริมาตรสาร' : 'Liquid volume'}
              </label>
              <div className="relative flex items-center">
                <input
                  id="liquid-ml-input"
                  type="number"
                  min="0"
                  step="0.001"
                  inputMode="decimal"
                  value={liquidMl}
                  onChange={(e) => setLiquidMl(e.target.value)}
                  placeholder="0.01"
                  className="w-full bg-[#f2f3ff] text-[#131b2e] text-[14px] font-medium rounded-2xl px-4 py-3 pr-12 focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 font-mono tabular-nums"
                />
                <span className="absolute right-4 text-[#505f76] pointer-events-none font-medium text-[12px]">ml</span>
              </div>
            </div>
            <div className="flex flex-col gap-1.5 min-w-0">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76]" htmlFor="chamber-l-input">
                {lang === 'TH' ? 'ขนาดกล่อง' : 'Chamber'}
              </label>
              <div className="relative flex items-center">
                <input
                  id="chamber-l-input"
                  type="number"
                  min="0"
                  step="0.1"
                  inputMode="decimal"
                  value={chamberL}
                  onChange={(e) => setChamberL(e.target.value)}
                  placeholder="12"
                  className="w-full bg-[#f2f3ff] text-[#131b2e] text-[14px] font-medium rounded-2xl px-4 py-3 pr-12 focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 font-mono tabular-nums"
                />
                <span className="absolute right-4 text-[#505f76] pointer-events-none font-medium text-[12px]">L</span>
              </div>
            </div>
          </div>
          {dosePreview?.ppmSource === 'ideal_gas' && (
            <p className="-mt-2 text-[11px] text-[#505f76]">
              {lang === 'TH'
                ? `≈ ${Math.round(dosePreview.target_ppm).toLocaleString()} ppm ตามกฎแก๊สอุดมคติ (ถ้าระเหยหมดในกล่อง)`
                : `≈ ${Math.round(dosePreview.target_ppm).toLocaleString()} ppm by the ideal gas law (full evaporation)`}
            </p>
          )}

          {/* Field 3: Sample ID */}
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between items-center">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76]" htmlFor="sample-id">
                {t('sampleId', 'Sample ID')}
              </label>
              <span className="text-[10px] text-[#505f76] uppercase tracking-wider">
                {activeSessionId
                  ? `${lang === 'TH' ? 'รอบใน DB' : 'DB session'} #${activeSessionId}`
                  : lang === 'TH' ? 'ตั้งชื่อเอง (ไม่บังคับ)' : 'Your label (optional)'}
              </span>
            </div>
            <div className="relative flex items-center">
              <input
                id="sample-id"
                type="text"
                value={sampleId}
                onChange={(e) => setSampleId(e.target.value)}
                maxLength={100}
                placeholder={lang === 'TH' ? 'เช่น pilot-run1' : 'e.g. pilot-run1'}
                className="w-full bg-[#f2f3ff] text-[#131b2e] text-[13px] font-mono tracking-wider rounded-2xl px-4 py-3 pr-10 focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20"
              />
              <Tag size={16} className="absolute right-4 text-[#505f76] pointer-events-none" />
            </div>
          </div>
    
          {/* Field 4: Operator */}
          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76]" htmlFor="operator-input">
              {t('operator', 'Operator')}
            </label>
            <div className="relative flex items-center">
              <input
                id="operator-input"
                type="text"
                value={operator}
                onChange={(e) => setOperator(e.target.value)}
                className="w-full bg-[#f2f3ff] text-[#131b2e] text-[14px] font-medium rounded-2xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20"
              />
              <User size={16} className="absolute right-4 text-[#505f76]" />
            </div>
          </div>
    
          {/* Field 5: Note */}
          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76]" htmlFor="note-input">
              {t('note', 'Note')}
            </label>
            <div className="relative flex items-center">
              <input
                id="note-input"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={lang === 'TH' ? 'เช่น ตรวจสอบจุดฐานชุดผลิต #4' : 'e.g. Batch #4 baseline check'}
                className="w-full bg-[#f2f3ff] text-[#131b2e] text-[14px] font-medium rounded-2xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20"
              />
              <Edit3 size={16} className="absolute right-4 text-[#505f76]" />
            </div>
          </div>
    
          <div className="pt-1 flex items-center gap-1.5 text-[11px] text-[#737686] font-medium">
            <Thermometer size={14} />
            <span>
              {lang === 'TH'
                ? `บันทึกอัตโนมัติ: ${liveEnv.temp != null ? `${curTemp}°C` : '—'} / ${liveEnv.rh != null ? `${curRh}%` : '—'}`
                : `Auto-recorded: ${liveEnv.temp != null ? `${curTemp}°C` : '—'} / ${liveEnv.rh != null ? `${curRh}%` : '—'}`}
            </span>
          </div>
        </form>
      </div>
    
      {/* Action Buttons: Manual Sampling + Automated 4-Stage VOC Test Protocol */}
      <div className="pt-5 mt-4 flex flex-col gap-2.5">
        {autoTest ? (
          <div className="rounded-2xl border border-[#c3c6d7] bg-[#f2f3ff] p-3.5 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#004ac6] flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#004ac6] animate-pulse" />
                {lang === 'TH' ? `ขั้นตอนที่ ${autoTest.stageIdx + 1}/4` : `Stage ${autoTest.stageIdx + 1}/4`}
              </span>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-semibold">
                  <BellOff size={10} />
                  {lang === 'TH' ? 'พักแจ้งเตือน' : 'Alerts Muted'}
                </span>
                <span className="font-mono text-[14px] font-bold text-[#131b2e] tabular-nums">
                  {formatTimer(autoTest.remaining)}
                </span>
              </div>
            </div>
            <div className="text-[12px] font-semibold text-[#131b2e] leading-snug">
              {autoTest.label}
            </div>
            <div className="grid grid-cols-4 gap-1">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className={`h-1.5 rounded-full transition-all ${
                    idx < autoTest.stageIdx
                      ? 'bg-emerald-500'
                      : idx === autoTest.stageIdx
                        ? 'bg-[#004ac6] animate-pulse'
                        : 'bg-[#dae2fd]'
                  }`}
                />
              ))}
            </div>
            {autoTest.purgeStatus && (
              <div className="rounded-xl bg-white border border-[#dae2fd] p-2.5 flex flex-col gap-1.5 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#131b2e] flex items-center gap-1">
                    <Sparkles size={12} className="text-[#004ac6]" />
                    {lang === 'TH' ? 'ความสะอาดเทียบก่อนเริ่มรอบนี้' : 'Cleanliness vs Pre-Run'}
                  </span>
                  <span className={`font-mono font-bold ${autoTest.purgeStatus.isReady ? 'text-emerald-600' : 'text-[#004ac6]'}`}>
                    {autoTest.purgeStatus.cleanlinessPct}% / {autoTest.purgeStatus.targetPct}%
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#eaedff] overflow-hidden">
                  <div
                    className={`h-full transition-all duration-500 ${autoTest.purgeStatus.isReady ? 'bg-emerald-500' : 'bg-[#004ac6]'}`}
                    style={{ width: `${Math.min(100, Math.max(0, autoTest.purgeStatus.cleanlinessPct))}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1 text-[10.5px] text-[#505f76]">
                  {autoTest.purgeStatus.isReady ? (
                    <span className="text-emerald-700 font-semibold">
                      {lang === 'TH'
                        ? `สะอาดแล้ว! ยืนยันนิ่ง ${autoTest.purgeStatus.consecutiveClean}/${autoTest.purgeStatus.holdCleanSec} วิ`
                        : `Clean! Stabilizing ${autoTest.purgeStatus.consecutiveClean}/${autoTest.purgeStatus.holdCleanSec}s`}
                    </span>
                  ) : autoTest.purgeStatus.bottleneck ? (
                    <span>
                      {lang === 'TH'
                        ? `รอ ${autoTest.purgeStatus.bottleneck.label}: ${autoTest.purgeStatus.bottleneck.current} → เป้า ${autoTest.purgeStatus.bottleneck.target}`
                        : `Waiting ${autoTest.purgeStatus.bottleneck.label}: ${autoTest.purgeStatus.bottleneck.current} → ${autoTest.purgeStatus.bottleneck.target}`}
                    </span>
                  ) : null}
                  {autoTest.purgeStatus.requireAiClean && (
                    <span className={autoTest.purgeStatus.aiCleanOk ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-medium'}>
                      {autoTest.purgeStatus.aiAvailable
                        ? `AI: ${autoTest.purgeStatus.aiPrediction} (${autoTest.purgeStatus.aiConfidence}%)`
                        : aiUnavailableText(lang === 'TH')}
                    </span>
                  )}
                </div>
              </div>
            )}
            <div className="flex gap-2">
              {autoTest.stageIdx === 3 && (
                <button
                  type="button"
                  onClick={() => { autoSkipPurgeRef.current = true; }}
                  className="flex-1 py-2 px-3 rounded-xl bg-white border border-[#c3c6d7] hover:bg-[#eaedff] text-[#131b2e] text-[12px] font-semibold transition-colors cursor-pointer"
                >
                  {lang === 'TH' ? 'จบการระบายเลย' : 'Finish Purge'}
                </button>
              )}
              <button
                type="button"
                onClick={abortAutoProtocol}
                className="flex-1 py-2.5 px-4 rounded-xl bg-[#ba1a1a] hover:bg-[#93000a] text-white text-[13px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Square size={14} fill="currentColor" />
                <span>{lang === 'TH' ? 'หยุดฉุกเฉิน / ยกเลิก' : 'Abort Auto-Test'}</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            <button
              type="button"
              disabled={isSampling}
              onClick={startAutoProtocol}
              className="w-full py-3.5 px-5 rounded-2xl bg-[#004ac6] hover:bg-[#003ea8] text-white font-semibold text-[14px] flex items-center justify-center gap-2 transition-all cursor-pointer shadow-xs active:scale-[0.99] disabled:opacity-50"
            >
              <FlaskConical size={17} />
              <span>
                {lang === 'TH'
                  ? `ทดสอบสารอัตโนมัติ (${Math.round((autoDurations.s1 + autoDurations.s2 + autoDurations.s3 + autoDurations.s4) / 60)} นาที)`
                  : `Auto-Test Protocol (${Math.round((autoDurations.s1 + autoDurations.s2 + autoDurations.s3 + autoDurations.s4) / 60)} min)`}
              </span>
            </button>
    
            {/* Compact Timing Preset Bar */}
            <div className="flex items-center justify-between gap-1.5 px-1">
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => selectAutoPreset('quick')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                    autoPreset === 'quick'
                      ? 'bg-[#eaedff] text-[#004ac6]'
                      : 'text-[#505f76] hover:bg-[#f2f3ff]'
                  }`}
                >
                  {lang === 'TH' ? 'เร็ว 3 นาที' : 'Quick 3m'}
                </button>
                <button
                  type="button"
                  onClick={() => selectAutoPreset('standard')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                    autoPreset === 'standard'
                      ? 'bg-[#eaedff] text-[#004ac6]'
                      : 'text-[#505f76] hover:bg-[#f2f3ff]'
                  }`}
                >
                  {lang === 'TH' ? 'มาตรฐาน 10 นาที' : 'Lab 10m'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowAutoConfig((v) => !v)}
                className="text-[11px] font-medium text-[#505f76] hover:text-[#004ac6] cursor-pointer"
              >
                {showAutoConfig
                  ? (lang === 'TH' ? 'ซ่อนตั้งเวลา' : 'Hide timing')
                  : (lang === 'TH' ? 'ปรับเวลาแต่ละขั้น' : 'Custom timing')}
              </button>
            </div>
    
            {showAutoConfig && (
              <div className="flex flex-col gap-2.5 p-2.5 rounded-xl bg-[#f2f3ff] border border-[#eaedff] text-[11px]">
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { k: 's1', lbl: lang === 'TH' ? '1.ฐาน(วิ)' : '1.Base(s)' },
                    { k: 's2', lbl: lang === 'TH' ? '2.ดูด(วิ)' : '2.Exp(s)' },
                    { k: 's3', lbl: lang === 'TH' ? '3.แช่นิ่ง(วิ)' : '3.Hold(s)' },
                    { k: 's4', lbl: lang === 'TH' ? '4.ไล่(วิ)' : '4.Purge(s)' },
                  ].map((st) => (
                    <label key={st.k} className="flex flex-col gap-0.5 text-[#505f76] font-medium">
                      <span className="truncate">{st.lbl}</span>
                      <input
                        type="number"
                        min={5}
                        max={600}
                        disabled={st.k === 's4' && smartPurge}
                        value={st.k === 's4' && smartPurge ? smartPurgeMaxSec : autoDurations[st.k]}
                        onChange={(e) => {
                          setAutoPreset('custom');
                          setAutoDurations((prev) => ({
                            ...prev,
                            [st.k]: Math.max(5, Number(e.target.value) || 5),
                          }));
                        }}
                        className="w-full px-2 py-1 rounded-lg bg-white text-[#131b2e] font-mono text-[12px] border border-[#dae2fd] focus:outline-none focus:ring-1 focus:ring-[#004ac6] disabled:opacity-50"
                      />
                    </label>
                  ))}
                </div>
    
                <div className="flex flex-col gap-1.5 pt-1 border-t border-[#dae2fd]">
                  <label className="flex items-center justify-between gap-2 text-[#131b2e] font-semibold cursor-pointer">
                    <span className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={smartPurge}
                        onChange={(e) => setSmartPurge(e.target.checked)}
                        className="rounded border-[#c3c6d7] accent-[#004ac6]"
                      />
                      <span>
                        {lang === 'TH'
                          ? 'ระบายอัตโนมัติจนสะอาดเทียบอากาศก่อนเริ่มรอบนี้'
                          : 'Smart Purge back to pre-run clean air'}
                      </span>
                    </span>
                  </label>
    
                  {smartPurge && (
                    <div className="grid grid-cols-2 gap-2 pl-5">
                      <label className="flex flex-col gap-0.5 text-[#505f76]">
                        <span>{lang === 'TH' ? 'เป้าความสะอาด (%)' : 'Clean Target (%)'}</span>
                        <input
                          type="number"
                          min={70}
                          max={98}
                          value={smartPurgeTargetPct}
                          onChange={(e) => setSmartPurgeTargetPct(Math.min(98, Math.max(70, Number(e.target.value) || 85)))}
                          className="w-full px-2 py-1 rounded-lg bg-white text-[#131b2e] font-mono text-[12px] border border-[#dae2fd]"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5 text-[#505f76]">
                        <span>{lang === 'TH' ? 'ระบายสูงสุด (วิ)' : 'Max Purge (s)'}</span>
                        <input
                          type="number"
                          min={60}
                          max={900}
                          value={smartPurgeMaxSec}
                          onChange={(e) => setSmartPurgeMaxSec(Math.min(900, Math.max(60, Number(e.target.value) || 360)))}
                          className="w-full px-2 py-1 rounded-lg bg-white text-[#131b2e] font-mono text-[12px] border border-[#dae2fd]"
                        />
                      </label>
                      <label className="col-span-2 flex items-center gap-1.5 text-[#505f76] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={requireAiClean}
                          onChange={(e) => setRequireAiClean(e.target.checked)}
                          className="rounded border-[#c3c6d7] accent-[#004ac6]"
                        />
                        <span>
                          {lang === 'TH'
                            ? 'รอยืนยันโมเดล AI ทำนายอากาศสะอาด ≥ 80% ร่วมด้วย'
                            : 'Also require AI Clean Air ≥ 80% confirmation'}
                        </span>
                      </label>
                    </div>
                  )}
                </div>
              </div>
            )}
    
            <button
              type="button"
              onClick={toggleSampling}
              className={`w-full py-2.5 px-5 rounded-2xl font-medium text-[13px] flex items-center justify-center gap-2 transition-all cursor-pointer ${
                isSampling
                  ? 'bg-[#ba1a1a] text-white hover:bg-[#93000a]'
                  : 'bg-[#f2f3ff] text-[#131b2e] hover:bg-[#eaedff] border border-[#dae2fd]'
              }`}
            >
              {isSampling ? (
                <>
                  <Square size={15} fill="currentColor" />
                  <span className="font-semibold">
                    {t('stopSampling', 'Stop sampling')}
                  </span>
                </>
              ) : (
                <>
                  <Play size={15} fill="currentColor" />
                  <span className="font-semibold">
                    {lang === 'TH' ? 'บันทึกแบบควบคุมเอง (Manual)' : 'Manual Sampling'}
                  </span>
                </>
              )}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
