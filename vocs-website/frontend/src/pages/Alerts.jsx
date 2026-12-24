import IncidentDrawer, { formatAlertCondition } from './alerts/IncidentDrawer';
import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Bell, Check, ChevronDown, Search, Calendar, SlidersHorizontal, AlertTriangle,
} from 'lucide-react';
import apiClient from '../services/apiClient';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useSettings } from '../context/SettingsContext';
import { isOfflineAlert, isOpenAlertStatus } from '../utils/offlineAlertFormat';
import { loadErrorText } from '../utils/loadError';
import { fetchOpenAlertCount, resolveAllConfirmText } from './alerts/resolveAll';

const PAGE_SIZE = 5;

function getStatusStyle(status) {
  switch (status) {
    case 'Active':
    case 'Open':
      return { bg: 'bg-rose-50 border border-rose-200/80', text: 'text-rose-700' };
    case 'Acknowledged':
      return { bg: 'bg-sky-50 border border-sky-200/80', text: 'text-sky-700' };
    case 'In progress':
      return { bg: 'bg-amber-50 border border-amber-200/80', text: 'text-amber-800' };
    case 'Resolved':
      return { bg: 'bg-emerald-50 border border-emerald-200/80', text: 'text-emerald-700' };
    case 'Verified':
      return { bg: 'bg-teal-50 border border-teal-200/80', text: 'text-teal-800' };
    default:
      return { bg: 'bg-slate-50 border border-slate-200', text: 'text-slate-700' };
  }
}

function getStatusLabel(status, isThai) {
  if (!isThai) {
    if (status === 'Active') return 'Open';
    return status || 'Open';
  }
  switch (status) {
    case 'Active':
    case 'Open':
      return 'เปิดอยู่';
    case 'Acknowledged':
      return 'รับทราบแล้ว';
    case 'In progress':
      return 'กำลังแก้ไข';
    case 'Resolved':
      return 'แก้ไขแล้ว';
    case 'Verified':
      return 'ตรวจสอบยืนยันแล้ว';
    default:
      return status || 'เปิดอยู่';
  }
}

export default function Alerts() {
  const { user } = useAuth();
  const { isThai } = useLanguage();
  const { sla } = useSettings();

  const userRole = user?.role || 'viewer';
  const canMutate = ['admin', 'engineer', 'operator'].includes(userRole);

  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [dateFilter, setDateFilter] = useState('All time');
  const [currentPage, setCurrentPage] = useState(1);

  const [incidents, setIncidents] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selectedIncident, setSelectedIncident] = useState(null);
  const [actionSelection, setActionSelection] = useState('');
  const [mitigationNote, setMitigationNote] = useState('');
  const [toastAck, setToastAck] = useState(null);
  const [summaryCounts, setSummaryCounts] = useState({ critical: null, warning: null, resolved: null });
  const [loadError, setLoadError] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 250);
    return () => clearTimeout(id);
  }, [searchTerm]);

  const hasLiveOfflineIncident = useMemo(
    () => incidents.some((inc) => isOfflineAlert(inc) && isOpenAlertStatus(inc.status)),
    [incidents]
  );

  useEffect(() => {
    if (!hasLiveOfflineIncident) return undefined;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [hasLiveOfflineIncident]);

  function showToast(text, type = 'success') {
    setToastAck({ text, type });
    setTimeout(() => setToastAck(null), 3000);
  }

  const mapBackendAlert = useCallback(
    (a) => {
      const level = a.level || 'Warning';
      const isWarning = level === 'Warning' || level === 'High';
      const isCritical = level === 'Critical';
      const isNormal = level === 'Normal';

      let formattedTime = a.time || '—';
      let isToday = false;
      if (a.created_at) {
        const dt = new Date(a.created_at);
        if (!isNaN(dt.getTime())) {
          const nowBkk = new Date();
          const todayStr = nowBkk.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
          const yesterdayStr = new Date(nowBkk.getTime() - 86400000).toLocaleDateString('en-CA', {
            timeZone: 'Asia/Bangkok',
          });
          const itemDateStr = dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
          const timePart = dt.toLocaleTimeString('th-TH', {
            timeZone: 'Asia/Bangkok',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
          });
          const datePart = dt.toLocaleDateString('en-GB', {
            timeZone: 'Asia/Bangkok',
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
          });
          if (itemDateStr === todayStr) {
            isToday = true;
            formattedTime = `${timePart} Today`;
          } else if (itemDateStr === yesterdayStr) {
            formattedTime = `${timePart} Yesterday`;
          } else {
            formattedTime = `${datePart} ${timePart}`;
          }
        }
      }

      const rawStatus = a.status || 'Active';
      const stStyle = getStatusStyle(rawStatus);
      const actorDisplay =
        a.verified_by ||
        a.resolved_by ||
        a.in_progress_by ||
        a.acknowledged_by ||
        null;

      const slaTarget =
        level === 'Warning'
          ? Number(sla?.warningMinutes ?? 10)
          : Number(sla?.criticalMinutes ?? 5);

      return {
        id: a.id,
        box_id: a.box_id || 'BOX-001',
        offline_since: a.offline_since || null,
        offline_seconds: a.offline_seconds ?? null,
        message: a.message || '',
        source_screen: a.source_screen || 'System',
        title: `Incident #${a.id}`,
        time: formattedTime,
        created_at: a.created_at || null,
        acknowledged_at: a.acknowledged_at || null,
        acknowledged_by: a.acknowledged_by || null,
        in_progress_at: a.in_progress_at || null,
        in_progress_by: a.in_progress_by || null,
        resolved_at: a.resolved_at || null,
        resolved_by: a.resolved_by || null,
        verified_at: a.verified_at || null,
        verified_by: a.verified_by || null,
        isToday,
        level,
        levelBg: isCritical
          ? 'bg-rose-50 border border-rose-200/80'
          : isWarning
            ? 'bg-amber-50 border border-amber-200/80'
            : isNormal
              ? 'bg-emerald-50 border border-emerald-200/80'
              : 'bg-sky-50 border border-sky-200/80',
        levelText: isCritical
          ? 'text-rose-700'
          : isWarning
            ? 'text-amber-800'
            : isNormal
              ? 'text-emerald-700'
              : 'text-sky-700',
        dotBg: isCritical
          ? 'bg-rose-500'
          : isWarning
            ? 'bg-amber-500'
            : isNormal
              ? 'bg-emerald-500'
              : 'bg-sky-500',
        condition: a.message || '',
        rule: a.rule || 'SYSTEM_ALERT',
        status: rawStatus,
        statusBg: stStyle.bg,
        statusText: stStyle.text,
        owner: actorDisplay || (isThai ? 'รอมอบหมาย' : 'Unassigned'),
        ownerInitials: actorDisplay ? actorDisplay.slice(0, 2).toUpperCase() : '—',
        remaining_sla_seconds: a.remaining_sla_seconds ?? null,
        is_sla_breached: Boolean(a.is_sla_breached),
        sla_deadline: a.sla_deadline || null,
        slaTarget,
      };
    },
    [isThai, sla?.criticalMinutes, sla?.warningMinutes]
  );

  const loadAlerts = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        include_summary: 'true',
        page: String(currentPage),
        limit: String(PAGE_SIZE),
      });
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (severityFilter !== 'All') params.set('level', severityFilter);
      if (statusFilter !== 'All') params.set('status', statusFilter);
      if (dateFilter === 'Today') {
        const todayBkk = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
        params.set('date', todayBkk);
      }

      const [listPayload, resolvedPayload] = await Promise.all([
        apiClient.get(`/api/alerts?${params.toString()}`),
        apiClient.get('/api/alerts?status=Resolved&include_summary=true&limit=1').catch(() => null),
      ]);

      const rawItems = Array.isArray(listPayload?.items)
        ? listPayload.items
        : Array.isArray(listPayload)
          ? listPayload
          : [];
      const mapped = rawItems.map(mapBackendAlert);
      setIncidents(mapped);
      setTotalCount(
        typeof listPayload?.total === 'number' ? listPayload.total : mapped.length
      );

      setSelectedIncident((curr) => {
        if (!curr) return mapped[0] || null;
        return mapped.find((m) => m.id === curr.id) || mapped[0] || null;
      });

      const s = listPayload?.summary || {};
      const resolvedTotal =
        typeof resolvedPayload?.total === 'number' ? resolvedPayload.total : null;
      setSummaryCounts({
        critical: (Number(s.Critical) || 0) + (Number(s.High) || 0),
        warning: Number(s.Warning) || 0,
        resolved: resolvedTotal,
      });
      setLoadError(null);
    } catch (err) {
      console.warn('Alerts live fetch notice:', err);
      setLoadError({ status: err.status });
    } finally {
      setLoading(false);
    }
  }, [currentPage, debouncedSearch, severityFilter, statusFilter, dateFilter, mapBackendAlert]);

  useEffect(() => {
    loadAlerts();
    const interval = setInterval(loadAlerts, 6000);
    return () => clearInterval(interval);
  }, [loadAlerts]);

  async function runAlertTransition(endpoint, successMsgTh, successMsgEn, body = {}) {
    if (!selectedIncident || !canMutate) return;
    try {
      await apiClient.patch(`/api/alerts/${selectedIncident.id}/${endpoint}`, body);
      showToast(isThai ? successMsgTh : successMsgEn, 'success');
      window.dispatchEvent(new Event('voc_alerts_updated'));
      await loadAlerts();
    } catch (err) {
      showToast(
        isThai
          ? `ดำเนินการไม่สำเร็จ (${err?.message || 'เกิดข้อผิดพลาด'})`
          : `Action failed (${err?.message || 'Error'})`,
        'error'
      );
    }
  }

  function handleAcknowledge() {
    return runAlertTransition(
      'acknowledge',
      `รับทราบเหตุการณ์ #${selectedIncident?.id} แล้ว ✓`,
      `Acknowledged Incident #${selectedIncident?.id} ✓`,
      { source_screen: 'Web Dashboard' }
    );
  }

  function handleInProgress() {
    return runAlertTransition(
      'in-progress',
      `เริ่มดำเนินการแก้ไขเหตุการณ์ #${selectedIncident?.id} แล้ว ✓`,
      `Marked Incident #${selectedIncident?.id} as In progress ✓`,
      { source_screen: 'Web Dashboard' }
    );
  }

  function handleResolve() {
    return runAlertTransition(
      'resolve',
      `บันทึกว่าแก้ไขเหตุการณ์ #${selectedIncident?.id} เสร็จสิ้นแล้ว ✓`,
      `Marked Incident #${selectedIncident?.id} as resolved ✓`,
      {
        note: mitigationNote || actionSelection || 'Resolved via Web Dashboard',
        evidence: actionSelection,
      }
    );
  }

  function handleVerify() {
    return runAlertTransition(
      'verify',
      `ตรวจสอบยืนยันเหตุการณ์ #${selectedIncident?.id} เรียบร้อยแล้ว ✓`,
      `Verified Incident #${selectedIncident?.id} ✓`,
      { note: mitigationNote || 'Verified via Web Dashboard' }
    );
  }

  async function handleResolveAllActive() {
    if (!canMutate) return;
    // Resolve-all closes every open alert, not only the ones on this page or in this filter.
    const count = await fetchOpenAlertCount(apiClient);
    if (!window.confirm(resolveAllConfirmText(count, isThai))) return;
    try {
      await apiClient.post('/api/alerts/resolve-all', {
        note: 'Resolved all active alerts via Web Dashboard',
      });
      showToast(
        isThai ? 'เคลียร์และปิดการแจ้งเตือนที่ค้างอยู่ทั้งหมดเรียบร้อยแล้ว ✓' : 'Cleared and resolved all active alerts ✓',
        'success'
      );
      window.dispatchEvent(new Event('voc_alerts_updated'));
      await loadAlerts();
    } catch (err) {
      showToast(
        isThai
          ? `ไม่สามารถเคลียร์การแจ้งเตือนทั้งหมดได้ (${err?.message || 'เกิดข้อผิดพลาด'})`
          : `Failed to resolve all alerts (${err?.message || 'Error'})`,
        'error'
      );
    }
  }

  function resetDrawer() {
    setSelectedIncident(null);
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const listUnknown = Boolean(loadError) && incidents.length === 0;
  const showingFrom = totalCount === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const showingTo = Math.min(safePage * PAGE_SIZE, totalCount);

  return (
    <div className="flex flex-col w-full gap-8 max-w-7xl mx-auto">
      {/* ── Top Metric Cards (3-up Summary) ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Critical Alerts */}
        <div className="bg-white rounded-3xl p-6 shadow-xs flex flex-col justify-between relative overflow-hidden transition-all duration-200 hover:shadow-md border border-[#eaedff]">
          <div className="flex items-center justify-between">
            <span className="text-[14px] font-medium text-[#434655] uppercase tracking-wider">
              {isThai ? 'แจ้งเตือนวิกฤต' : 'Critical'}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#ffdad6] text-[#ba1a1a] text-[11px] font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-[#ba1a1a]" />
              {summaryCounts.critical ?? '—'} {isThai ? 'กำลังเกิดขึ้น' : 'Active'}
            </span>
          </div>
          <div className="my-2">
            <span className="text-[56px] leading-[60px] font-bold text-[#131b2e] tracking-tight tabular-nums">
              {summaryCounts.critical ?? '—'}
            </span>
          </div>
          <div className="flex items-center justify-between text-[#434655] text-[13px] pt-1">
            <span className="text-xs text-[#434655]">
              {isThai ? 'ต้องดำเนินการทันที' : 'Immediate action req.'}
            </span>
            <button
              type="button"
              onClick={() => { setSeverityFilter('Critical'); setStatusFilter('All'); setCurrentPage(1); }}
              className="text-[#004ac6] font-medium hover:translate-x-0.5 transition-transform cursor-pointer"
            >
              {isThai ? 'ดูรายการ →' : 'View →'}
            </button>
          </div>
        </div>

        {/* Warning Thresholds */}
        <div className="bg-white rounded-3xl p-6 shadow-xs flex flex-col justify-between relative overflow-hidden transition-all duration-200 hover:shadow-md border border-[#eaedff]">
          <div className="flex items-center justify-between">
            <span className="text-[14px] font-medium text-[#434655] uppercase tracking-wider">
              {isThai ? 'แจ้งเตือนเฝ้าระวัง' : 'Warning'}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#ffdbcd] text-[#943700] text-[11px] font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-[#943700]" />
              {summaryCounts.warning ?? '—'} {isThai ? 'รอดำเนินการ' : 'Pending'}
            </span>
          </div>
          <div className="my-2">
            <span className="text-[56px] leading-[60px] font-bold text-[#131b2e] tracking-tight tabular-nums">
              {summaryCounts.warning ?? '—'}
            </span>
          </div>
          <div className="flex items-center justify-between text-[#434655] text-[13px] pt-1">
            <span className="text-xs text-[#434655]">
              {isThai ? 'คำแนะนำตามเกณฑ์' : 'Threshold advisory'}
            </span>
            <button
              type="button"
              onClick={() => { setSeverityFilter('Warning'); setStatusFilter('All'); setCurrentPage(1); }}
              className="text-[#004ac6] font-medium hover:translate-x-0.5 transition-transform cursor-pointer"
            >
              {isThai ? 'ดูรายการ →' : 'View →'}
            </button>
          </div>
        </div>

        {/* Resolved */}
        <div className="bg-white rounded-3xl p-6 shadow-xs flex flex-col justify-between relative overflow-hidden transition-all duration-200 hover:shadow-md border border-[#eaedff]">
          <div className="flex items-center justify-between">
            <span className="text-[14px] font-medium text-[#434655] uppercase tracking-wider">
              {isThai ? 'แก้ไขแล้ว' : 'Resolved'}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#d3e4fe] text-[#004ac6] text-[11px] font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-[#004ac6]" />
              {isThai ? 'ปกติ' : 'Normal'}
            </span>
          </div>
          <div className="my-2">
            <span className="text-[56px] leading-[60px] font-bold text-[#131b2e] tracking-tight tabular-nums">
              {summaryCounts.resolved ?? '—'}
            </span>
          </div>
          <div className="flex items-center justify-between text-[#434655] text-[13px] pt-1">
            <span className="text-xs text-[#434655]">
              {isThai ? 'บันทึกประวัติแล้ว' : 'Logs archived'}
            </span>
            <button
              type="button"
              onClick={() => { setSeverityFilter('All'); setStatusFilter('Resolved'); setCurrentPage(1); }}
              className="text-[#004ac6] font-medium hover:translate-x-0.5 transition-transform cursor-pointer"
            >
              {isThai ? 'ดูรายการ →' : 'View →'}
            </button>
          </div>
        </div>
      </div>

      {/* ── Main Incidents Content Grid: Left Table (col-span-8), Right Drawer (col-span-4) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Side: Recent Incidents Table (col-span-8) */}
        <div className="lg:col-span-8 bg-white rounded-3xl p-6 sm:p-8 shadow-xs border border-[#eaedff]">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
            <div className="flex items-center gap-2">
              <span className="text-[#004ac6]">
                <Bell size={20} />
              </span>
              <h2 className="text-[20px] font-semibold text-[#131b2e] tracking-tight">
                {isThai ? 'เหตุการณ์ล่าสุด' : 'Recent incidents'}
              </h2>
            </div>
            <div className="flex items-center gap-2.5">
              {canMutate && incidents.some((inc) => isOpenAlertStatus(inc.status)) && (
                <button
                  type="button"
                  onClick={() => handleResolveAllActive()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Check size={14} />
                  <span>{isThai ? 'เคลียร์แจ้งเตือนที่ค้างทั้งหมด' : 'Resolve All Active'}</span>
                </button>
              )}
              <span className="text-[12px] font-medium text-[#434655] uppercase tracking-wider">
                {listUnknown ? '—' : totalCount} {isThai ? 'บันทึกเหตุการณ์' : 'Events logged'}
              </span>
            </div>
          </div>

          {/* Search and Filters Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="relative flex-1 min-w-[200px]">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#737686] pointer-events-none" />
              <input
                type="text"
                placeholder={isThai ? 'ค้นหาสภาวะ ผู้รับผิดชอบ หรือกฎเกณฑ์...' : 'Search condition, owner or rule...'}
                value={searchTerm}
                onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }}
                className="w-full bg-[#f2f3ff] text-[#131b2e] placeholder:text-[#737686]/70 text-xs rounded-2xl py-2 pl-9 pr-3 focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 border border-transparent focus:border-[#004ac6]/30"
              />
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {statusFilter !== 'All' && (
                <button
                  type="button"
                  onClick={() => { setStatusFilter('All'); setCurrentPage(1); }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-[#e2e7ff] hover:bg-[#d0e1fb] text-[#004ac6] text-xs font-semibold transition-colors cursor-pointer"
                >
                  <span>
                    {isThai
                      ? `สถานะ: ${getStatusLabel(statusFilter, true)} ✕`
                      : `Status: ${getStatusLabel(statusFilter, false)} ✕`}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => { setDateFilter((d) => (d === 'Today' ? 'All time' : 'Today')); setCurrentPage(1); }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-[#f2f3ff] hover:bg-[#eaedff] text-[#131b2e] text-xs font-medium transition-colors cursor-pointer"
              >
                <Calendar size={14} className="text-[#505f76]" />
                <span>{isThai ? `วันที่: ${dateFilter === 'Today' ? 'วันนี้' : 'ทั้งหมด'}` : `Date: ${dateFilter}`}</span>
                <ChevronDown size={14} className="text-[#505f76]" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setSeverityFilter((s) => (s === 'All' ? 'Warning' : s === 'Warning' ? 'Critical' : 'All'));
                  setCurrentPage(1);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-[#f2f3ff] hover:bg-[#eaedff] text-[#131b2e] text-xs font-medium transition-colors cursor-pointer"
              >
                <SlidersHorizontal size={14} className="text-[#505f76]" />
                <span>
                  {isThai
                    ? `ระดับ: ${severityFilter === 'All' ? 'ทั้งหมด' : severityFilter === 'Warning' ? 'เฝ้าระวัง' : 'วิกฤต'}`
                    : `Severity: ${severityFilter}`}
                </span>
                <ChevronDown size={14} className="text-[#505f76]" />
              </button>
            </div>
          </div>

          <div className="w-full overflow-x-auto">
            {loading ? (
              <div className="py-12 text-center text-sm text-[#505f76]">
                {isThai ? 'กำลังโหลดรายการแจ้งเตือน...' : 'Loading alerts...'}
              </div>
            ) : incidents.length === 0 ? (
              <div className="py-12 text-center text-sm text-[#505f76] bg-[#f8f9ff] rounded-2xl border border-dashed border-[#dbe1ff]">
                {loadError
                  ? loadErrorText(loadError.status, isThai)
                  : (isThai ? 'ไม่พบรายการแจ้งเตือนที่ตรงกับเงื่อนไข' : 'No alerts match the current filters')}
              </div>
            ) : (
              <table className="w-full text-left text-[14px]">
                <thead>
                  <tr className="bg-[#f2f3ff] text-[#434655] text-[12px] uppercase tracking-wider font-medium">
                    <th className="py-3 px-4">{isThai ? 'เวลา' : 'Time'}</th>
                    <th className="py-3 px-4">{isThai ? 'ระดับ' : 'Level'}</th>
                    <th className="py-3 px-4">{isThai ? 'สภาวะตรวจพบ' : 'Condition'}</th>
                    <th className="py-3 px-4">{isThai ? 'กฎการตรวจวัด' : 'Rule'}</th>
                    <th className="py-3 px-4">{isThai ? 'สถานะ' : 'Status'}</th>
                    <th className="py-3 px-4">{isThai ? 'ผู้ดำเนินการ' : 'Actor'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eaedff]/60">
                  {incidents.map((inc) => {
                    const isSelected = selectedIncident?.id === inc.id;
                    const displayLevel = isThai
                      ? (inc.level === 'Warning'
                          ? 'เฝ้าระวัง'
                          : inc.level === 'High'
                          ? 'ความเสี่ยงสูง'
                          : inc.level === 'Critical'
                          ? 'วิกฤต'
                          : inc.level === 'Advisory'
                          ? 'ข้อแนะนำ'
                          : 'ปกติ')
                      : inc.level;
                    const displayStatus = getStatusLabel(inc.status, isThai);
                    const displayTime = isThai
                      ? String(inc.time || '').replace('Today', 'วันนี้').replace('Yesterday', 'เมื่อวาน')
                      : String(inc.time || '').replace('วันนี้', 'Today').replace('เมื่อวาน', 'Yesterday');
                    const displayCondition = formatAlertCondition(inc, { nowMs, isThai });

                    return (
                      <tr
                        key={inc.id}
                        onClick={() => setSelectedIncident(inc)}
                        className={`group cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#e2e7ff]' : 'hover:bg-[#f2f3ff]'
                        }`}
                      >
                        <td className="py-4 px-4 font-medium text-[#131b2e] tabular-nums whitespace-nowrap">
                          {displayTime}
                        </td>
                        <td className="py-4 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] font-semibold ${inc.levelBg} ${inc.levelText}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${inc.dotBg}`} />
                            {displayLevel}
                          </span>
                        </td>
                        <td className="py-4 px-4 text-[#131b2e] font-normal min-w-[180px]">{displayCondition}</td>
                        <td className="py-4 px-4 text-xs font-mono text-[#505f76] whitespace-nowrap">{inc.rule}</td>
                        <td className="py-4 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[12px] font-semibold ${inc.statusBg} ${inc.statusText}`}
                          >
                            {displayStatus}
                          </span>
                        </td>
                        <td className="py-4 px-4 whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <span className="w-6 h-6 rounded-full text-[10px] font-bold flex items-center justify-center bg-[#e2e7ff] text-[#004ac6]">
                              {inc.ownerInitials}
                            </span>
                            <span className="text-[12px] font-normal text-[#434655]">
                              {inc.owner}
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Table Footer with server-side pagination */}
          <div className="flex items-center justify-between pt-4 mt-3 border-t border-[#eaedff] text-xs text-[#505f76]">
            <span>
              {listUnknown ? '—' : isThai ? (
                <>แสดง <strong className="font-semibold text-[#131b2e]">{showingFrom}-{showingTo}</strong> จาก <strong className="font-semibold text-[#131b2e]">{totalCount}</strong> รายการ</>
              ) : (
                <>Showing <strong className="font-semibold text-[#131b2e]">{showingFrom}-{showingTo}</strong> of <strong className="font-semibold text-[#131b2e]">{totalCount}</strong> incidents</>
              )}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous page"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safePage === 1}
                className={`w-7 h-7 rounded-xl font-medium flex items-center justify-center transition-colors ${
                  safePage === 1 ? 'opacity-40 cursor-not-allowed text-[#a0a5bd]' : 'hover:bg-[#f2f3ff] text-[#131b2e] cursor-pointer'
                }`}
              >
                ‹
              </button>
              {(() => {
                const pages = [];
                if (totalPages <= 7) {
                  for (let i = 1; i <= totalPages; i += 1) pages.push(i);
                } else {
                  pages.push(1);
                  if (safePage > 3) pages.push('ellipsis-start');
                  const start = Math.max(2, safePage - 1);
                  const end = Math.min(totalPages - 1, safePage + 1);
                  for (let i = start; i <= end; i += 1) pages.push(i);
                  if (safePage < totalPages - 2) pages.push('ellipsis-end');
                  pages.push(totalPages);
                }
                return pages.map((item) =>
                  typeof item === 'string' ? (
                    <span
                      key={item}
                      className="px-1.5 h-7 inline-flex items-center justify-center text-[#737686] select-none"
                    >
                      …
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setCurrentPage(item)}
                      className={`min-w-7 px-1.5 h-7 rounded-xl font-medium flex items-center justify-center transition-colors cursor-pointer ${
                        safePage === item ? 'bg-[#004ac6] text-white shadow-xs' : 'hover:bg-[#f2f3ff] text-[#131b2e]'
                      }`}
                    >
                      {item}
                    </button>
                  )
                );
              })()}
              <button
                type="button"
                aria-label="Next page"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className={`w-7 h-7 rounded-xl font-medium flex items-center justify-center transition-colors ${
                  safePage >= totalPages ? 'opacity-40 cursor-not-allowed text-[#a0a5bd]' : 'hover:bg-[#f2f3ff] text-[#131b2e] cursor-pointer'
                }`}
              >
                ›
              </button>
            </div>
          </div>
        </div>

        {/* Side Panel: Action Taken / Incident Details */}
        <IncidentDrawer
          selectedIncident={selectedIncident}
          nowMs={nowMs}
          resetDrawer={resetDrawer}
          actionSelection={actionSelection}
          setActionSelection={setActionSelection}
          mitigationNote={mitigationNote}
          setMitigationNote={setMitigationNote}
          handleAcknowledge={handleAcknowledge}
          handleInProgress={handleInProgress}
          handleResolve={handleResolve}
          handleVerify={handleVerify}
        />
      </div>

      {/* Toast Feedback */}
      {toastAck && (
        <div className="fixed bottom-6 right-6 bg-[#131b2e] text-white px-5 py-3 rounded-2xl shadow-xl flex items-center gap-2 text-[14px] z-50 animate-fade-in">
          {toastAck.type === 'error' ? (
            <AlertTriangle size={18} className="text-[#ef4444] shrink-0" />
          ) : (
            <Check size={18} className="text-[#00CC66] shrink-0" />
          )}
          <span>{toastAck.text}</span>
        </div>
      )}
    </div>
  );
}
