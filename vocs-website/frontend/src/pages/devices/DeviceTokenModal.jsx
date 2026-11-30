import React, { useEffect } from 'react';
import { Key, X, Copy, Info, Check, RotateCcw, AlertCircle } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

export default function DeviceTokenModal({
  isOpen,
  onClose,
  selectedDevice,
  token,
  loading,
  error,
  onRegenerate,
  handleCopyToken,
  copiedToken,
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#131b2e]/40 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[440px] max-h-[90vh] overflow-y-auto bg-white rounded-3xl shadow-2xl border border-[#eaedff] p-5 sm:p-8 flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#e2e7ff] flex items-center justify-center text-[#004ac6]">
              <Key size={18} />
            </div>
            <div>
              <h2 className="text-[18px] text-[#131b2e] font-semibold">
                {t('generateTokenTitle', 'Generate Device Token')}
              </h2>
              {selectedDevice?.id && (
                <p className="text-[11px] text-[#505f76] font-mono">{selectedDevice.id}</p>
              )}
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

        <p className="text-[#505f76] text-[13px] leading-relaxed">
          {t('deviceAuthTokenDesc', 'Device authentication token for direct TLS telemetry ingestion.')}
        </p>

        {loading ? (
          <div className="py-6 flex flex-col items-center justify-center gap-2 text-[#505f76]">
            <RotateCcw size={22} className="animate-spin text-[#004ac6]" />
            <span className="text-[13px] font-medium">
              {lang === 'TH' ? 'กำลังสร้างโทเค็นอุปกรณ์...' : 'Generating secure device token...'}
            </span>
          </div>
        ) : error ? (
          <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 flex items-center gap-2 text-rose-700 text-[12px]">
            <AlertCircle size={16} className="shrink-0" />
            <span>{error}</span>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between p-3 rounded-2xl bg-[#eaedff] font-mono text-[12px] text-[#131b2e] border border-[#c3c6d7]">
              <span className="truncate select-all">{token || '—'}</span>
              <button
                type="button"
                onClick={handleCopyToken}
                disabled={!token}
                className="text-[#737686] hover:text-[#004ac6] cursor-pointer ml-2 p-1 disabled:opacity-40"
              >
                <Copy size={16} />
              </button>
            </div>
            <span className="text-[11px] text-[#943700] font-medium flex items-center gap-1 mt-1">
              <Info size={14} />
              {t('shownOnceNote', 'Shown only once. Store securely before closing.')}
            </span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          {onRegenerate && (
            <button
              type="button"
              onClick={onRegenerate}
              disabled={loading}
              className="py-2 px-4 rounded-full border border-[#c3c6d7] text-[#131b2e] hover:bg-[#eaedff] text-[13px] font-medium cursor-pointer disabled:opacity-50"
            >
              {lang === 'TH' ? 'สร้างใหม่' : 'Regenerate'}
            </button>
          )}
          <button
            type="button"
            onClick={handleCopyToken}
            disabled={!token || loading}
            className="py-2 px-5 rounded-full bg-[#004ac6] text-white hover:bg-[#003ea8] shadow-xs text-[13px] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Check size={16} />
            <span>{copiedToken ? t('copied', 'Copied ✓') : t('copy', 'Copy')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

