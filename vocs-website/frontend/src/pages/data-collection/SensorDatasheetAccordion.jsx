import { Activity, ChevronDown, ChevronUp, Crosshair, RotateCcw } from 'lucide-react';
import { MQ_BOARD_RL_OHMS, MQ_EFFECTIVE_RL_OHMS, micsMvToRs, micsMvToRsR0 } from '../../utils/ppmConverter';
import { adcToVout } from './resistance';

const show = (v, unit = '') => (v != null ? `${typeof v === 'number' ? v.toLocaleString() : v}${unit}` : '—');
const PENDING = 'bg-slate-100 text-slate-600 border-slate-200';
const PASS = 'bg-emerald-50 text-emerald-700 border-emerald-200';
const WAIT = 'bg-amber-50 text-amber-800 border-amber-200';

// Extracted from pages/DataCollection.jsx (2026-12-20); markup unchanged, state stays in the page.
export default function SensorDatasheetAccordion({
  baselineData,
  curEco2,
  curPm10,
  curPm25,
  curRh,
  curTemp,
  curTvoc,
  handleCaptureBaseline,
  handleResetPeaks,
  isOnline,
  isThai,
  liveSen,
  mqRows,
  peakData,
  setShowSensorDatasheet,
  showSensorDatasheet,
  t,
}) {
  const hasR0 = Boolean(baselineData.capturedAt);
  const r0Time = baselineData.capturedAtIso
    ? new Date(baselineData.capturedAtIso).toLocaleString(isThai ? 'th-TH' : 'en-GB')
    : baselineData.capturedAt;
  const r0Source = baselineData.frames
    ? (isThai ? ` · ค่ากลางของ ${baselineData.frames} ค่า` : ` · median of ${baselineData.frames} readings`)
    : (isThai ? ' · จากค่าเดียว ควรจับใหม่' : ' · single reading, capture again');
  const noLive = isOnline ? (isThai ? 'ไม่มีข้อมูล' : 'No data') : (isThai ? 'ข้อมูลค้าง' : 'Stale');
  const tvocGate = isOnline && curTvoc != null ? curTvoc < 50 : null;
  const pmGate = isOnline && curPm25 != null ? curPm25 < 15 : null;
  const gateClass = (g) => (g == null ? PENDING : g ? PASS : WAIT);
  return (
    <div className="bg-white rounded-3xl shadow-xs border border-[#eaedff] overflow-hidden">
      <div className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 hover:bg-[#f8f9ff] transition-colors">
        <button
          type="button"
          aria-expanded={showSensorDatasheet}
          onClick={() => setShowSensorDatasheet((prev) => !prev)}
          className="flex items-center gap-3 text-left flex-1 min-w-0 cursor-pointer"
        >
          <div className="w-8 h-8 rounded-xl bg-[#e2e7ff] flex items-center justify-center text-[#004ac6] shrink-0">
            <Activity size={17} />
          </div>
          <div className="min-w-0">
            <span className="text-[14px] font-semibold text-[#131b2e] block truncate">
              {t('dcAccordionSensorsTitle', '8-Sensor Live Datasheet & R0 Calculator')}
            </span>
            <span className="text-[11px] text-[#505f76]">
              {baselineData.capturedAt
                ? isThai
                  ? `จับค่า R0 ล่าสุดเมื่อ ${r0Time}${r0Source}`
                  : `R0 captured at ${r0Time}${r0Source}`
                : t('dcR0NotCaptured', 'R0 not captured')}
            </span>
          </div>
        </button>
    
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleCaptureBaseline()}
            className="px-3 py-1.5 rounded-xl bg-[#f2f3ff] text-[#004ac6] hover:bg-[#e2e7ff] border border-[#dbe1ff] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
          >
            <Crosshair size={13} />
            <span>{t('dcQuickCaptureR0', 'Capture R0')}</span>
          </button>
          <button
            type="button"
            aria-expanded={showSensorDatasheet}
            onClick={() => setShowSensorDatasheet((prev) => !prev)}
            className="p-1 text-[#505f76] cursor-pointer"
          >
            {showSensorDatasheet ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
        </div>
      </div>
    
      {showSensorDatasheet && (
        <div className="px-5 sm:px-6 pb-6 pt-4 border-t border-[#f2f3ff] flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-[#e2e7ff] text-[#004ac6] text-[11px] font-bold tracking-wider">
                {isThai ? 'ใบงานบันทึกผลการทดลองสด' : 'Live Lab Datasheet'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleCaptureBaseline()}
                className="px-4 py-2 rounded-2xl bg-[#004ac6] text-white hover:bg-[#003ea8] text-[12px] font-semibold flex items-center gap-1.5 shadow-xs cursor-pointer transition-all"
              >
                <Crosshair size={15} />
                <span>{isThai ? 'บันทึกค่า R0 ตารางที่ 1' : 'Capture R0 Baseline (Table 1)'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleResetPeaks()}
                className="px-4 py-2 rounded-2xl bg-[#f2f3ff] text-[#131b2e] hover:bg-[#eaedff] border border-[#c3c6d7] text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer transition-all"
              >
                <RotateCcw size={15} />
                <span>{isThai ? 'รีเซ็ตค่าพีค & เริ่มรอบใหม่ (t0)' : 'Reset Peaks & Start Run'}</span>
              </button>
            </div>
          </div>
    
          {!hasR0 && (
            <p className="px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-[12px]">
              {isThai
                ? 'ยังไม่มีค่า R0 จึงยังไม่คำนวณ R_clean, R0, Rs/R0 และเกต ±5% ให้กดบันทึก R0 ในอากาศสะอาดหลังอุ่นเครื่องจนค่านิ่ง'
                : 'No R0 yet, so R_clean, R0, Rs/R0 and the ±5% gate are not calculated. Capture R0 in clean air once the warmed-up readings are steady.'}
            </p>
          )}

          {/* Table 1 & 2 Combined Live Readout for 4 MQ Sensors */}
          <div className="overflow-x-auto rounded-2xl border border-[#eaedff]">
            <table className="w-full text-left text-[12px] border-collapse">
              <thead className="bg-[#f2f3ff] text-[#505f76] font-semibold text-[11px]">
                <tr>
                  <th className="py-3 px-3.5">{isThai ? 'เซนเซอร์ (MQ 1–4)' : 'Sensor'}</th>
                  <th className="py-3 px-3">{isThai ? 'ADC ปัจจุบัน (counts)' : 'Current ADC'}</th>
                  <th className="py-3 px-3">{isThai ? 'แรงดัน Vout (V)' : 'Vout (V)'}</th>
                  <th className="py-3 px-3">{isThai ? 'R_clean (Ω)' : 'R_clean (Ω)'}</th>
                  <th className="py-3 px-3">{isThai ? 'Clean Ratio' : 'Clean Ratio'}</th>
                  <th className="py-3 px-3">{isThai ? 'ค่าอ้างอิง R0 (Ω)' : 'R0 (Ω)'}</th>
                  <th className="py-3 px-3">{isThai ? 'ค่าพีคสูงสุด (Peak ADC)' : 'Peak ADC'}</th>
                  <th className="py-3 px-3">{isThai ? 'Rs/R_clean (เทียบ=1.0)' : 'Rs/R_clean'}</th>
                  <th className="py-3 px-3">{isThai ? 'Rs/R0 (Datasheet)' : 'Rs/R0'}</th>
                  <th className="py-3 px-3.5 text-center">{isThai ? 'เกตคืนตัว ±5% (ตารางที่ 4)' : 'Baseline Gate ±5%'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eaedff] text-[#131b2e] font-mono">
                {mqRows.map((row) => (
                  <tr key={row.key} className="hover:bg-[#f8f9ff]">
                    <td className="py-3 px-3.5 font-sans font-semibold text-[#004ac6]">{row.name}</td>
                    <td className="py-3 px-3 font-bold">{show(row.rawAdc)}</td>
                    <td className="py-3 px-3">{show(row.vout, ' V')}</td>
                    <td className="py-3 px-3">{show(row.rClean, ' Ω')}</td>
                    <td className="py-3 px-3 text-[#505f76]">{row.cleanRatio}</td>
                    <td className="py-3 px-3 font-semibold">{show(row.r0, ' Ω')}</td>
                    <td className="py-3 px-3 font-bold text-[#ba1a1a]">{show(row.peakAdc)}</td>
                    <td className="py-3 px-3 font-bold text-[#004ac6]">{show(row.rsOverRclean)}</td>
                    <td className="py-3 px-3">{show(row.rsOverR0)}</td>
                    <td className="py-3 px-3.5 text-center font-sans">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                          gateClass(row.gatePassed)
                        }`}
                      >
                        {row.gatePassed == null
                          ? (hasR0 ? noLive : (isThai ? 'ยังไม่มี R0' : 'No R0'))
                          : row.gatePassed
                          ? (isThai ? `ผ่าน (±${row.driftPct}%)` : `PASS (±${row.driftPct}%)`)
                          : (isThai ? `รอระบาย (±${row.driftPct}%)` : `PURGE (±${row.driftPct}%)`)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
    
          {/* Sensors 5 to 8: MiCS-6814 (3 Channels), CCS811, PMS5003 (PM2.5 & PM10), DHT22 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Sensor 5: MiCS-6814 */}
            <div className="p-4 rounded-2xl bg-[#f8f9ff] border border-[#eaedff] flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-bold text-[#004ac6]">5. MiCS-6814 (ADS1115)</span>
                <span className="text-[10px] font-mono text-[#505f76]">mV · Rs/R0 (R_in comp.)</span>
              </div>
              <div className="text-[12px] font-mono space-y-1 text-[#131b2e]">
                {[
                  { label: 'NH₃', key: 'nh3', val: liveSen.nh3 ?? null, v0: baselineData.nh3 },
                  { label: 'CO', key: 'mics_co', val: liveSen.mics_co ?? null, v0: baselineData.mics_co },
                  { label: 'NO₂', key: 'no2', val: liveSen.no2 ?? null, v0: baselineData.no2 },
                ].map((ch) => {
                  const vdd = liveSen.mics_vdd || 3300;
                  const rsKohm = micsMvToRs(ch.val, ch.key, { vddMv: vdd });
                  const ratio = micsMvToRsR0(ch.val, ch.v0, ch.key, { vddMv: vdd });
                  return (
                    <div key={ch.key} className="flex justify-between gap-2">
                      <span>{ch.label}:</span>
                      <span>
                        <b>{show(ch.val, ' mV')}</b>
                        {rsKohm ? ` (${(rsKohm / 1000).toFixed(1)}kΩ` : ''}
                        {ratio ? `, Rs/R0=${ratio.toFixed(2)})` : rsKohm ? ')' : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
    
            {/* Sensor 6: CCS811 */}
            <div className="p-4 rounded-2xl bg-[#f8f9ff] border border-[#eaedff] flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-bold text-[#004ac6]">6. CCS811 (Digital I2C)</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                    gateClass(tvocGate)
                  }`}
                >
                  {tvocGate == null ? noLive : tvocGate ? (isThai ? 'เกต < 50 ผ่าน' : 'Gate < 50 OK') : (isThai ? 'เกิน 50 ppb' : '> 50 ppb')}
                </span>
              </div>
              <div className="text-[12px] font-mono space-y-1 text-[#131b2e]">
                <div className="flex justify-between">
                  <span>TVOC:</span>
                  <span>
                    <b>{show(curTvoc)} ppb</b> (Peak: {Math.max(peakData.tvoc, curTvoc)})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>eCO₂:</span>
                  <span>
                    <b>{show(curEco2)} ppm</b> (Peak: {Math.max(peakData.eco2, curEco2)})
                  </span>
                </div>
              </div>
            </div>
    
            {/* Sensor 7: PMS5003 (PM2.5 & PM10) */}
            <div className="p-4 rounded-2xl bg-[#f8f9ff] border border-[#eaedff] flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-bold text-[#004ac6]">7. PMS5003 (Laser Dust)</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                    gateClass(pmGate)
                  }`}
                >
                  {pmGate == null ? noLive : pmGate ? (isThai ? 'เกต < 15 ผ่าน' : 'Gate < 15 OK') : (isThai ? 'ฝุ่นยังค้าง' : '> 15 µg/m³')}
                </span>
              </div>
              <div className="text-[12px] font-mono space-y-1 text-[#131b2e]">
                <div className="flex justify-between">
                  <span>PM2.5:</span>
                  <span>
                    <b>{show(curPm25)} µg/m³</b> (Peak: {Math.max(peakData.pm25, curPm25)})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>PM10:</span>
                  <span>
                    <b>{show(curPm10)} µg/m³</b> (Peak: {Math.max(peakData.pm10, curPm10)})
                  </span>
                </div>
              </div>
            </div>
    
            {/* Sensor 8: DHT22 */}
            <div className="p-4 rounded-2xl bg-[#f8f9ff] border border-[#eaedff] flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-bold text-[#004ac6]">8. DHT22 (Temp / RH)</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${isOnline && curTemp !== '—' ? PASS : PENDING}`}>
                  {isOnline && curTemp !== '—' ? (isThai ? 'มีข้อมูล' : 'Live') : noLive}
                </span>
              </div>
              <div className="text-[12px] font-mono space-y-1 text-[#131b2e]">
                <div className="flex justify-between">
                  <span>{isThai ? 'อุณหภูมิ (T):' : 'Temp (T):'}</span>
                  <b>{curTemp} °C</b>
                </div>
                <div className="flex justify-between">
                  <span>{isThai ? 'ความชื้น (RH):' : 'Humidity (RH):'}</span>
                  <b>{curRh} %RH</b>
                </div>
              </div>
            </div>
          </div>
    
          {/* Page 12 Calculation Helper Box (needs R0 and a peak reading for both channels) */}
          {mqRows[0].rsOverR0 != null && mqRows[1].rsOverR0 != null && (
          <div className="p-4 rounded-2xl bg-[#f2f3ff]/70 border border-[#eaedff] grid grid-cols-1 md:grid-cols-2 gap-4 text-[12px]">
            <div className="space-y-1">
              <span className="font-semibold text-[#004ac6] block">
                {isThai
                  ? `ตัวอย่างการคำนวณหน้า 12 — MQ-3 (RL_board=${(MQ_BOARD_RL_OHMS.mq3 / 1000).toFixed(2)}kΩ || 25kΩ → RL_eff=${Math.round(MQ_EFFECTIVE_RL_OHMS.mq3).toLocaleString()}Ω):`
                  : `Page 12 Calculation — MQ-3 (RL_board=${(MQ_BOARD_RL_OHMS.mq3 / 1000).toFixed(2)}kΩ || 25kΩ → RL_eff=${Math.round(MQ_EFFECTIVE_RL_OHMS.mq3).toLocaleString()}Ω):`}
              </span>
              <p className="font-mono text-[#131b2e]">
                R0 = {mqRows[0].rClean.toLocaleString()} / 60.0 = <b>{mqRows[0].r0.toLocaleString()} Ω</b>
              </p>
              <p className="font-mono text-[#131b2e]">
                Rs @ Peak = {Math.round(MQ_EFFECTIVE_RL_OHMS.mq3)} × (5.0 - {adcToVout(mqRows[0].peakAdc).toFixed(2)}) / {adcToVout(mqRows[0].peakAdc).toFixed(2)} = <b>{mqRows[0].rsPeak.toLocaleString()} Ω</b>
              </p>
              <p className="font-mono text-[#131b2e]">
                Rs / R_clean = <b>{mqRows[0].rsOverRclean}</b> &nbsp;|&nbsp; Rs / R0 = <b>{mqRows[0].rsOverR0}</b>
              </p>
            </div>
            <div className="space-y-1">
              <span className="font-semibold text-[#004ac6] block">
                {isThai
                  ? `ตัวอย่างการคำนวณหน้า 12 — MQ-135 (RL_board=${(MQ_BOARD_RL_OHMS.mq135 / 1000).toFixed(2)}kΩ || 25kΩ → RL_eff=${Math.round(MQ_EFFECTIVE_RL_OHMS.mq135).toLocaleString()}Ω):`
                  : `Page 12 Calculation — MQ-135 (RL_board=${(MQ_BOARD_RL_OHMS.mq135 / 1000).toFixed(2)}kΩ || 25kΩ → RL_eff=${Math.round(MQ_EFFECTIVE_RL_OHMS.mq135).toLocaleString()}Ω):`}
              </span>
              <p className="font-mono text-[#131b2e]">
                R0 = {mqRows[1].rClean.toLocaleString()} / 3.6 = <b>{mqRows[1].r0.toLocaleString()} Ω</b>
              </p>
              <p className="font-mono text-[#131b2e]">
                Rs @ Peak = {Math.round(MQ_EFFECTIVE_RL_OHMS.mq135)} × (5.0 - {adcToVout(mqRows[1].peakAdc).toFixed(2)}) / {adcToVout(mqRows[1].peakAdc).toFixed(2)} = <b>{mqRows[1].rsPeak.toLocaleString()} Ω</b>
              </p>
              <p className="font-mono text-[#131b2e]">
                Rs / R_clean = <b>{mqRows[1].rsOverRclean}</b> &nbsp;|&nbsp; Rs / R0 = <b>{mqRows[1].rsOverR0}</b>
              </p>
            </div>
          </div>
          )}
        </div>
      )}
    </div>
  );
}
