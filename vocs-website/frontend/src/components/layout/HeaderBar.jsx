import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Menu, Activity, Bell, BellOff } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';

export default function HeaderBar({
  setMobileMenuOpen,
  isDeviceOnline,
  isAlertMuted = false,
  staleSessionMin = null,
  activeAlertsCount,
}) {
  const { t, isThai, lang, setLang } = useLanguage();
  const { user } = useAuth();
  const canViewAlerts = (user?.role || 'operator') !== 'viewer';

  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setClockText(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
      );
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <header className="sticky top-0 z-10 h-16 bg-white/90 backdrop-blur-md border-b border-[#e2e8f0] px-3 sm:px-4 md:px-8 flex items-center justify-between shadow-xs gap-2">
      {/* Left: Mobile Toggle + Location & Gateway Status */}
      <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="lg:hidden p-1.5 sm:p-2 rounded-xl text-[#131b2e] hover:bg-[#f1f5f9] shrink-0"
          aria-label="Open menu"
        >
          <Menu size={20} />
        </button>

        {/* Location Pill */}
        <div className="flex items-center gap-1.5 sm:gap-2 bg-white px-2 sm:px-3.5 py-1.5 rounded-full border border-[#e2e8f0] shadow-xs min-w-0 max-w-[115px] xs:max-w-[175px] sm:max-w-none">
          <Activity size={15} className="text-[#004ac6] shrink-0" />
          <span className="text-[11px] xs:text-[12px] sm:text-[13px] font-medium text-[#131b2e] truncate">
            {t('location', 'Powder Coating Booth 1')}
          </span>
        </div>

        {/* Hardware Gateway Online / Offline Pill */}
        {isDeviceOnline ? (
          <div className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[10px] sm:text-[11px] font-semibold shrink-0">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>
            <span>{isThai ? 'ออนไลน์' : 'ONLINE'}</span>
          </div>
        ) : (
          <div className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200/80 text-[10px] sm:text-[11px] font-semibold shrink-0">
            <span className="relative flex h-2 w-2">
              <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500"></span>
            </span>
            <span>{isThai ? 'ออฟไลน์' : 'OFFLINE'}</span>
          </div>
        )}

        {isAlertMuted && (
          <div
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200/80 text-[11px] font-semibold shrink-0"
            title={isThai ? 'พักการแจ้งเตือนและ LINE/Email ชั่วคราวระหว่างเก็บตัวอย่าง' : 'Alerts & LINE/Email temporarily muted during experiment'}
          >
            <BellOff size={12} className="shrink-0" />
            <span>{isThai ? 'โหมดทดลอง (พักแจ้งเตือน)' : 'Lab Mode (Alerts Muted)'}</span>
          </div>
        )}

        {staleSessionMin != null && (
          <a
            href="/data-collection"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-300 text-[10px] sm:text-[11px] font-semibold shrink-0"
            title={isThai
              ? 'มีการเก็บตัวอย่างเปิดค้างเกินเวลาพักแจ้งเตือน ระบบกลับมาแจ้งเตือนตามปกติแล้ว กดหยุดที่หน้าเก็บข้อมูล'
              : 'A sampling session is still open past the mute limit. Alerts are live again; stop it on Data Collection.'}
          >
            <BellOff size={12} className="shrink-0" />
            <span>{isThai ? `เก็บตัวอย่างค้าง ${staleSessionMin} นาที` : `Session open ${staleSessionMin} min`}</span>
          </a>
        )}
      </div>

      {/* Right: Updated time + Language toggle + Notifications Bell */}
      <div className="flex items-center gap-1.5 sm:gap-4 shrink-0">
        <span className="hidden md:inline-block text-[12px] font-medium text-[#505f76] select-none tabular-nums">
          {t('updated', 'Updated')} {clockText}
        </span>

        {/* TH/EN toggle */}
        <div className="flex items-center p-0.5 bg-[#eaedff] rounded-full text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => setLang('TH')}
            className={`px-2 py-0.5 rounded-full transition-colors ${
              lang === 'TH'
                ? 'bg-white text-[#004ac6] shadow-xs'
                : 'text-[#505f76] hover:text-[#131b2e]'
            }`}
          >
            TH
          </button>
          <button
            type="button"
            onClick={() => setLang('EN')}
            className={`px-2 py-0.5 rounded-full transition-colors ${
              lang === 'EN'
                ? 'bg-white text-[#004ac6] shadow-xs'
                : 'text-[#505f76] hover:text-[#131b2e]'
            }`}
          >
            EN
          </button>
        </div>

        {/* Notifications Bell (hidden for viewer role) */}
        {canViewAlerts && (
          <Link
            to="/alerts"
            title={isThai ? 'การแจ้งเตือน' : 'Notifications'}
            className="relative p-2 rounded-full hover:bg-[#eaedff] text-[#505f76] hover:text-[#131b2e] transition-colors flex items-center justify-center"
          >
            <Bell size={20} />
            {activeAlertsCount > 0 && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#ba1a1a]" />
            )}
          </Link>
        )}
      </div>
    </header>
  );
}

