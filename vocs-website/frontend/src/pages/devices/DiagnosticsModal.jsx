import React, { useEffect } from 'react';
import { Stethoscope, X, RotateCcw, Check, AlertTriangle, AlertCircle } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

export default function DiagnosticsModal({
  isOpen,
  onClose,
  selectedDevice,
  diagRunning,
  diagResult,
  diagError,
  handleRunDiagnostics,
}) {
  const { t, lang } = useLanguage();

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isOnline = Boolean(selectedDevice?.isOnline);
  const steps = Array.isArray(diagResult?.steps) ? diagResult.steps : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#131b2e]/40 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[460px] max-h-[90vh] overflow-y-auto bg-white rounded-3xl shadow-2xl border border-[#eaedff] p-5 sm:p-8 flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-[#e2e7ff] flex items-center justify-center text-[#004ac6]">
              <Stethoscope size={20} />
            </div>
            <div>
              <h2 className="text-[18px] text-[#131b2e] font-semibold">
                {lang === 'TH' ? 'ตรวจวินิจฉัยระบบ (Global)' : 'System-Wide Diagnostic'}
              </h2>
              <p className="text-[12px] text-[#505f76]">
                {t('hardwareSelfDiagTitle', 'Global hardware & sensor health self-test result')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#505f76] hover:text-[#131b2e] hover:bg-[#eaedff] cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Device Connectivity Status Banner */}
        <div
          className={`flex items-center justify-between py-2.5 px-3.5 rounded-2xl border text-[12px] font-semibold ${
            isOnline
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          <span>
            {lang === 'TH' ? 'สถานะการเชื่อมต่ออุปกรณ์' : 'Device Connection Status'}
          </span>
          <span className="font-mono">
            {isOnline
              ? (lang === 'TH' ? 'ONLINE (พร้อมรับคำสั่ง)' : 'ONLINE')
              : (lang === 'TH' ? 'OFFLINE (ไม่สามารถเชื่อมต่อสด)' : 'OFFLINE (Cached telemetry)')}
          </span>
        </div>

        {diagRunning ? (
          <div className="py-8 flex flex-col items-center justify-center gap-3 text-center">
            <RotateCcw size={28} className="animate-spin text-[#004ac6]" />
            <span className="text-[14px] font-medium text-[#131b2e]">
              {lang === 'TH' ? 'กำลังสแกนช่องสัญญาณและค่าแรงดันอ้างอิง...' : 'Testing bus channels and ADC baseline...'}
            </span>
          </div>
        ) : diagError ? (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 flex items-center gap-2 text-rose-700 text-[13px]">
            <AlertCircle size={18} className="shrink-0" />
            <span>{diagError}</span>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {steps.length > 0 ? (
              steps.map((step, idx) => {
                const isPass = step.status === 'PASS' && isOnline;
                const isWarn = step.status === 'WARNING' || !isOnline;
                return (
                  <div key={idx} className="flex flex-col gap-1 py-2.5 px-3 rounded-2xl bg-[#f2f3ff]">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {isPass ? (
                          <Check size={16} className="text-emerald-600 shrink-0" />
                        ) : (
                          <AlertTriangle size={16} className="text-amber-600 shrink-0" />
                        )}
                        <span className="text-[13px] font-medium text-[#131b2e]">{step.phase}</span>
                      </div>
                      <span
                        className={`text-[11px] font-semibold font-mono px-2 py-0.5 rounded-full ${
                          isPass
                            ? 'bg-emerald-100 text-emerald-700'
                            : isWarn
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {!isOnline ? 'OFFLINE' : step.status}
                      </span>
                    </div>
                    {step.detail && (
                      <span className="text-[11px] text-[#505f76] pl-6">{step.detail}</span>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="py-4 text-center text-[13px] text-[#505f76]">
                {lang === 'TH' ? 'กดปุ่มด้านล่างเพื่อรันการตรวจวินิจฉัย' : 'Click Rerun Diagnostics to start self-test.'}
              </div>
            )}
            {diagResult?.timestamp && (
              <div className="text-[11px] text-[#737686] text-right font-mono pt-1">
                {lang === 'TH' ? 'ตรวจสอบเมื่อ: ' : 'Checked at: '}
                {diagResult.timestamp}
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={handleRunDiagnostics}
            disabled={diagRunning}
            className="py-2 px-4 rounded-full border border-[#c3c6d7] text-[#131b2e] hover:bg-[#eaedff] text-[13px] font-medium cursor-pointer disabled:opacity-50"
          >
            {t('rerunDiagnostics', 'Rerun Diagnostics')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="py-2 px-6 rounded-full bg-[#004ac6] text-white hover:bg-[#003ea8] shadow-xs text-[13px] font-medium cursor-pointer"
          >
            {t('done', 'Done')}
          </button>
        </div>
      </div>
    </div>
  );
}

