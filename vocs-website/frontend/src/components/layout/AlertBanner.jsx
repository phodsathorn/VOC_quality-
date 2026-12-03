import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  formatOfflineAlertMessage,
  isOfflineAlert,
  isOpenAlertStatus,
} from '../../utils/offlineAlertFormat';

export default function AlertBanner({
  criticalBannerAlert,
  isBannerDismissed,
  setIsBannerDismissed,
  lang,
}) {
  const { user } = useAuth();
  const canViewAlerts = (user?.role || 'operator') !== 'viewer';
  const isThai = lang === 'TH';
  const [nowMs, setNowMs] = useState(() => Date.now());

  const shouldTickOffline = Boolean(
    criticalBannerAlert &&
      !isBannerDismissed &&
      isOfflineAlert(criticalBannerAlert) &&
      isOpenAlertStatus(criticalBannerAlert.status)
  );

  useEffect(() => {
    if (!shouldTickOffline) return undefined;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [shouldTickOffline, criticalBannerAlert?.id]);

  if (!criticalBannerAlert || isBannerDismissed) return null;

  const alertText =
    formatOfflineAlertMessage(criticalBannerAlert, { nowMs, isThai }) ||
    criticalBannerAlert.title ||
    (isThai ? 'ค่า TVOC เกินเกณฑ์วิกฤตในบูธ 1' : 'TVOC above critical limit in Booth 1');

  return (
    <div className="h-8 bg-[#ba1a1a] text-white px-4 md:px-8 flex items-center justify-between text-[12px] font-medium shadow-xs shrink-0 z-30 animate-in slide-in-from-top duration-200">
      <div className="flex items-center gap-2 min-w-0">
        <AlertTriangle size={15} className="shrink-0 animate-pulse text-white" />
        <span className="truncate">{alertText}</span>
        {canViewAlerts && (
          <>
            <span className="opacity-75 shrink-0">|</span>
            <Link to="/alerts" className="underline font-semibold hover:opacity-90 ml-1 shrink-0">
              {isThai ? 'ดูการแจ้งเตือน' : 'View alert'}
            </Link>
          </>
        )}
      </div>
      <button
        type="button"
        onClick={() => setIsBannerDismissed(true)}
        className="hover:opacity-80 flex items-center p-0.5 ml-2 cursor-pointer"
        aria-label={isThai ? 'ปิดแถบแจ้งเตือน' : 'Dismiss alert banner'}
      >
        <X size={15} />
      </button>
    </div>
  );
}

