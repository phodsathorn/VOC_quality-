import { Download, Sliders } from 'lucide-react';

// Extracted from pages/DataCollection.jsx (2026-12-20); markup unchanged, state stays in the page.
export default function TelemetryCard({
  activeTab,
  handleDelete,
  handleExportCsv,
  handleFlag,
  handleRelabel,
  hasBaseline,
  isSampling,
  lang,
  pastSessions,
  setActiveTab,
  t,
  timerSeconds,
  transientHistory,
}) {
  return (
    <div className="lg:col-span-8 bg-white rounded-3xl p-6 sm:p-7 shadow-xs border border-[#eaedff] flex flex-col justify-between min-h-[520px]">
      <div>
        {/* Top Bar: Tabs & Active Profile */}
        <div className="flex items-center justify-between border-b border-[#eaedff] pb-3 mb-4">
          <div className="inline-flex p-1 rounded-2xl bg-[#f2f3ff] gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('live')}
              className={`px-3 py-1 rounded-xl text-[12px] font-medium transition-all cursor-pointer ${
                activeTab === 'live'
                  ? 'bg-white text-[#004ac6] shadow-xs'
                  : 'text-[#505f76] hover:text-[#131b2e]'
              }`}
            >
              {t('live', 'Live')}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('past')}
              className={`px-3 py-1 rounded-xl text-[12px] font-medium transition-all cursor-pointer ${
                activeTab === 'past'
                  ? 'bg-white text-[#004ac6] shadow-xs'
                  : 'text-[#505f76] hover:text-[#131b2e]'
              }`}
            >
              {t('pastSessions', 'Past sessions')}
            </button>
          </div>
    
          <div className="text-[11px] text-[#505f76] font-medium hidden sm:flex items-center gap-1.5">
            <Sliders size={14} className="text-[#004ac6]" />
            <span>{t('activeProfile', 'Active Profile: Standard VOC Array')}</span>
          </div>
        </div>
    
        {/* TAB 1: LIVE matching Stitch 1:1 */}
        {activeTab === 'live' && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#004ac6]" />
                <h2 className="text-[14px] font-semibold text-[#131b2e] tracking-tight">
                  {t('sensorResponse', 'Sensor response (Rs/R0)')}
                </h2>
              </div>
              <div className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold self-start sm:self-auto ${
                isSampling
                  ? 'bg-[#d0e1fb] text-[#0b1c30]'
                  : 'bg-[#f2f3ff] text-[#505f76]'
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${isSampling ? 'bg-[#004ac6] animate-ping' : 'bg-emerald-500'}`} />
                <span>
                  {isSampling
                    ? (lang === 'TH' ? `กำลังบันทึกตัวอย่าง · ${timerSeconds} วินาที` : `Recording session · ${timerSeconds}s`)
                    : (lang === 'TH' ? `ติดตามสัญญาณสด (${transientHistory.length} เฟรม)` : `Live monitoring (${transientHistory.length} frames)`)}
                </span>
              </div>
            </div>
    
            {/* Multi-Channel Line Graph (SVG) with dynamic Y-axis matching live Rs/R0 */}
            <div className="relative w-full h-[260px] my-2 flex items-center">
              {(() => {
                const allVals = transientHistory.length >= 2
                  ? transientHistory.flatMap((pt) => [pt.mq3, pt.mq2, pt.mq135, pt.mq8, pt.mics_co, pt.no2]).filter((v) => v != null)
                  : [0.8, 2.4];
                const minR = Math.min(0.8, ...allVals);
                const maxR = Math.max(2.4, ...allVals);
                const span = Math.max(0.4, maxR - minR);
                const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => (minR + span * (1 - f)).toFixed(2));
                const toX = (idx) => 45 + (idx / Math.max(1, transientHistory.length - 1)) * 665;
                const toY = (val) => 210 - ((val - minR) / span) * 180;
                const buildLivePath = (key) =>
                  transientHistory
                    .map((pt, idx) => ({ x: toX(idx), v: pt[key] }))
                    .filter((p) => p.v != null)
                    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${toY(p.v).toFixed(1)}`)
                    .join(' ');
                const lastIdx = transientHistory.length - 1;
                return (
              <svg className="w-full h-full overflow-visible" preserveAspectRatio="none" viewBox="0 0 720 240">
                <defs>
                  <linearGradient id="ch1-fade" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="#2563EB" stopOpacity="0.12" />
                    <stop offset="100%" stopColor="#2563EB" stopOpacity="0.0" />
                  </linearGradient>
                </defs>
                <line stroke="#F1F5F9" strokeWidth="1" x1="45" x2="710" y1="30" y2="30" />
                <line stroke="#F1F5F9" strokeWidth="1" x1="45" x2="710" y1="75" y2="75" />
                <line stroke="#F1F5F9" strokeWidth="1" x1="45" x2="710" y1="120" y2="120" />
                <line stroke="#F1F5F9" strokeWidth="1" x1="45" x2="710" y1="165" y2="165" />
                <line stroke="#E2E8F0" strokeWidth="1" x1="45" x2="710" y1="210" y2="210" />
                
                {/* Dynamic Y-axis labels matching [minR, maxR] */}
                <text fill="#64748B" fontFamily="Inter" fontSize="11" textAnchor="end" x="38" y="34">{yTicks[0]}</text>
                <text fill="#64748B" fontFamily="Inter" fontSize="11" textAnchor="end" x="38" y="79">{yTicks[1]}</text>
                <text fill="#64748B" fontFamily="Inter" fontSize="11" textAnchor="end" x="38" y="124">{yTicks[2]}</text>
                <text fill="#64748B" fontFamily="Inter" fontSize="11" textAnchor="end" x="38" y="169">{yTicks[3]}</text>
                <text fill="#64748B" fontFamily="Inter" fontSize="11" textAnchor="end" x="38" y="214">{yTicks[4]}</text>
                
                {/* Honest X-axis frame window labels */}
                <text fill="#64748B" fontFamily="Inter" fontSize="11" textAnchor="start" x="45" y="232">
                  {transientHistory.length >= 2 ? `-${transientHistory.length} ${lang === 'TH' ? 'เฟรม' : 'frames'}` : '0'}
                </text>
                <text fill="#64748B" fontFamily="Inter" fontSize="11" textAnchor="middle" x="377" y="232">
                  {lang === 'TH' ? 'ช่วงหน้าต่างสัญญาณสด (สูงสุด 60 เฟรม)' : 'Rolling live window (up to 60 frames)'}
                </text>
                <text fill="#2563EB" fontFamily="Inter" fontSize="11" fontWeight="600" textAnchor="end" x="708" y="232">
                  {lang === 'TH' ? 'ล่าสุด' : 'Now'}
                </text>
                
                {/* Live Rs/R0 Curves from LiveContext transientHistory */}
                {transientHistory.length < 2 ? (
                  <text fill="#64748B" fontFamily="Inter" fontSize="12" textAnchor="middle" x="377" y="120">
                    {!hasBaseline
                      ? (lang === 'TH' ? 'ยังไม่มีค่า R0 กด Capture R0 ในอากาศสะอาดก่อน' : 'No R0 yet. Capture R0 in clean air first')
                      : (lang === 'TH' ? 'กำลังรอข้อมูลสัญญาณสดจากเซ็นเซอร์...' : 'Waiting for live sensor transient samples...')}
                  </text>
                ) : (
                  <>
                    <path d={buildLivePath('mq3')} fill="none" stroke="#2563EB" strokeLinecap="round" strokeWidth="2.5" />
                    <path d={buildLivePath('mq2')} fill="none" stroke="#00CC66" strokeLinecap="round" strokeWidth="2" />
                    <path d={buildLivePath('mq135')} fill="none" stroke="#00C0FF" strokeLinecap="round" strokeWidth="2" />
                    <path d={buildLivePath('mq8')} fill="none" stroke="#FF7E00" strokeLinecap="round" strokeWidth="2" />
                    <path d={buildLivePath('mics_co')} fill="none" stroke="#8B5CF6" strokeLinecap="round" strokeWidth="2" />
                    <path d={buildLivePath('no2')} fill="none" stroke="#BA1A1A" strokeLinecap="round" strokeWidth="2" />
                    <line stroke="#2563EB" strokeDasharray="2 2" strokeWidth="1.5" x1={toX(lastIdx)} x2={toX(lastIdx)} y1="20" y2="210" />
                    {transientHistory[lastIdx].mq3 != null && (
                      <circle cx={toX(lastIdx)} cy={toY(transientHistory[lastIdx].mq3)} fill="#2563EB" r="4.5" stroke="#FFFFFF" strokeWidth="2" />
                    )}
                  </>
                )}
              </svg>
                );
              })()}
            </div>
    
            {/* Sensor Channels Legend matching Stitch */}
            <div className="pt-2 flex flex-wrap items-center justify-between gap-y-2 gap-x-4">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#2563EB]" />
                <span className="text-[12px] font-semibold text-[#131b2e]">
                  MQ-3 <span className="text-[#505f76] font-normal">(Alcohol)</span>
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#00CC66]" />
                <span className="text-[12px] font-semibold text-[#131b2e]">
                  MQ-2 <span className="text-[#505f76] font-normal">(Combustibles)</span>
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#00C0FF]" />
                <span className="text-[12px] font-semibold text-[#131b2e]">
                  MQ-135 <span className="text-[#505f76] font-normal">(Fumes)</span>
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#FF7E00]" />
                <span className="text-[12px] font-semibold text-[#131b2e]">
                  MQ-8 <span className="text-[#505f76] font-normal">(H2)</span>
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#8B5CF6]" />
                <span className="text-[12px] font-semibold text-[#131b2e]">
                  MiCS-6814 <span className="text-[#505f76] font-normal">(CO)</span>
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#BA1A1A]" />
                <span className="text-[12px] font-semibold text-[#131b2e]">
                  MiCS-6814 <span className="text-[#505f76] font-normal">(NO2)</span>
                </span>
              </div>
            </div>
          </div>
        )}
    
        {/* TAB 2: PAST SESSIONS matching Stitch */}
        {activeTab === 'past' && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between pb-1">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-semibold text-[#131b2e]">
                  {t('pastAcquisitionRuns', 'Past Acquisition Runs')}
                </span>
                <span className="text-[11px] text-[#505f76] font-mono">
                  ({pastSessions.length} {t('runsRecorded', 'runs recorded')})
                </span>
              </div>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1 text-[12px] font-medium text-[#004ac6] hover:underline cursor-pointer"
              >
                <Download size={14} />
                <span>{t('exportCsv', 'Export CSV')}</span>
              </button>
            </div>
    
            <div className="overflow-x-auto rounded-2xl border border-[#eaedff]">
              <table className="w-full text-left text-[12px]">
                <thead className="bg-[#f2f3ff] text-[#505f76] uppercase font-semibold text-[10px] tracking-wider">
                  <tr>
                    <th className="px-4 py-3 rounded-l-xl">{t('sampleId', 'Sample ID')}</th>
                    <th className="px-4 py-3">{t('compound', 'Compound')}</th>
                    <th className="px-4 py-3">{t('quality', 'Quality')}</th>
                    <th className="px-4 py-3">{t('profile', 'Profile')}</th>
                    <th className="px-4 py-3 text-right rounded-r-xl">{t('actions', 'Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eaedff] text-[#131b2e]">
                  {pastSessions.map((run) => (
                    <tr key={run.id} className="hover:bg-[#f2f3ff]/60 transition-colors">
                      <td className="px-4 py-3 font-mono font-medium text-[#131b2e]">
                        {run.id}
                        {(run.tag || run.volume) && (
                          <span className="block text-[11px] font-sans font-normal text-[#505f76]">
                            {[run.tag, run.volume].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-medium">{lang === 'TH' ? run.compoundTh : run.compound}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            run.isSuspect
                              ? 'bg-[#FF7E00]/15 text-[#c45a00]'
                              : 'bg-[#00CC66]/15 text-[#008a44]'
                          }`}
                        >
                          {run.quality}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] bg-[#eaedff] font-mono text-[#505f76]">
                          {run.profile}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          <button
                            type="button"
                            onClick={() => handleRelabel(run.id)}
                            className="px-2 py-0.5 rounded text-[11px] font-medium text-[#004ac6] hover:bg-[#eaedff] transition-colors cursor-pointer"
                          >
                            {t('relabel', 'Relabel')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleFlag(run.id)}
                            className="px-2 py-0.5 rounded text-[11px] font-medium text-[#505f76] hover:bg-[#eaedff] transition-colors cursor-pointer"
                          >
                            {t('flag', 'Flag')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(run.id)}
                            className="px-2 py-0.5 rounded text-[11px] font-medium text-[#ba1a1a] hover:bg-[#ba1a1a]/10 transition-colors cursor-pointer"
                          >
                            {t('delete', 'Delete')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
