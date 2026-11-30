import IncidentDrawer from "./alerts/IncidentDrawer";
import { useState, useEffect, useMemo } from 'react';
import {
  Bell, Check, ChevronDown, Search, Calendar, SlidersHorizontal, AlertTriangle
} from 'lucide-react';
import { API } from '../config';
import apiClient from '../services/apiClient';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

const PAGE_SIZE = 5;

export default function Alerts() {
  const { user } = useAuth();
  const { isThai } = useLanguage();
  const [searchTerm, setSearchTerm] = useState('');
  const [severityFilter, setSeverityFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [dateFilter, setDateFilter] = useState('All time');
  const [currentPage, setCurrentPage] = useState(1);

  const [incidents, setIncidents] = useState([
    {
      id: 204,
      title: 'Incident #204: Transient VOC spike',
      meta: '14:20 Today • Level: Warning',
      time: '14:20 Today',
      level: 'Warning',
      levelBg: 'bg-amber-50 border border-amber-200/80',
      levelText: 'text-amber-800',
      dotBg: 'bg-amber-500',
      condition: 'Transient VOC spike in Booth 1 (142 ppb)',
      rule: 'TVOC > 200 ppb for 2 min',
      status: 'Open',
      statusBg: 'bg-rose-50 border border-rose-200/80',
      statusText: 'text-rose-700',
      owner: 'Safety & Compliance Auditor',
      ownerInitials: 'SC',
      slaMinutes: 6,
      slaTarget: 10,
      peakPpb: 218,
      limitPpb: 200,
    },
    {
      id: 203,
      title: 'Incident #203: Airflow verification',
      meta: '11:45 Today • Level: Advisory',
      time: '11:45 Today',
      level: 'Advisory',
      levelBg: 'bg-sky-50 border border-sky-200/80',
      levelText: 'text-sky-700',
      dotBg: 'bg-sky-500',
      condition: 'Exhaust velocity nominal airflow verified',
      rule: 'Flow < 15 m/s for 30s',
      status: 'Acknowledged',
      statusBg: 'bg-sky-50 border border-sky-200/80',
      statusText: 'text-sky-700',
      owner: 'Process & Calibration Engineer',
      ownerInitials: 'PE',
      slaMinutes: 3,
      slaTarget: 15,
      peakPpb: 110,
      limitPpb: 150,
    },
    {
      id: 202,
      title: 'Incident #202: Sensor auto-calibration',
      meta: '09:15 Today • Level: Normal',
      time: '09:15 Today',
      level: 'Normal',
      levelBg: 'bg-emerald-50 border border-emerald-200/80',
      levelText: 'text-emerald-700',
      dotBg: 'bg-emerald-500',
      condition: 'Sensor array auto-calibration completed',
      rule: 'Scheduled daily 09:00',
      status: 'Resolved',
      statusBg: 'bg-emerald-50 border border-emerald-200/80',
      statusText: 'text-emerald-700',
      owner: 'Line Operator',
      ownerInitials: 'LO',
      slaMinutes: 2,
      slaTarget: 10,
      peakPpb: 45,
      limitPpb: 120,
    },
    {
      id: 201,
      title: 'Incident #201: Differential pressure',
      meta: 'Yesterday 18:30 • Level: Warning',
      time: 'Yesterday 18:30',
      level: 'Warning',
      levelBg: 'bg-amber-50 border border-amber-200/80',
      levelText: 'text-amber-800',
      dotBg: 'bg-amber-500',
      condition: 'Filter pressure differential threshold',
      rule: 'ΔP > 350 Pa for 5 min',
      status: 'Resolved',
      statusBg: 'bg-emerald-50 border border-emerald-200/80',
      statusText: 'text-emerald-700',
      owner: 'Safety & Compliance Auditor',
      ownerInitials: 'SC',
      slaMinutes: 8,
      slaTarget: 10,
      peakPpb: 180,
      limitPpb: 200,
    },
    {
      id: 200,
      title: 'Incident #200: Valve recovery cycle',
      meta: 'Yesterday 15:10 • Level: Advisory',
      time: 'Yesterday 15:10',
      level: 'Advisory',
      levelBg: 'bg-sky-50 border border-sky-200/80',
      levelText: 'text-sky-700',
      dotBg: 'bg-sky-500',
      condition: 'Solvent recovery unit valve cycle check',
      rule: 'Cycle timeout > 45s',
      status: 'Resolved',
      statusBg: 'bg-emerald-50 border border-emerald-200/80',
      statusText: 'text-emerald-700',
      owner: 'Process & Calibration Engineer',
      ownerInitials: 'PE',
      slaMinutes: 4,
      slaTarget: 15,
      peakPpb: 78,
      limitPpb: 120,
    },
  ]);

  const [selectedIncident, setSelectedIncident] = useState(incidents[0]);
  const [actionSelection, setActionSelection] = useState('fan-boost');
  const [ownerSelection, setOwnerSelection] = useState(() => {
    const r = (user?.role || '').toLowerCase();
    return ['admin', 'engineer', 'operator', 'viewer'].includes(r) ? r : 'admin';
  });
  const [mitigationNote, setMitigationNote] = useState('');
  const [toastAck, setToastAck] = useState(null);
  const [summaryCounts, setSummaryCounts] = useState({ critical: 0, warning: 0, resolved: 0 });

  function showToast(text, type = 'success') {
    setToastAck({ text, type });
    setTimeout(() => setToastAck(null), 3000);
  }

  // Live real data polling from backend
  useEffect(() => {
    let isMounted = true;
    async function loadAlerts() {
      try {
        const [listRes, summaryRes] = await Promise.all([
          fetch(`${API}/api/alerts?limit=20`),
          fetch(`${API}/api/alerts/summary`).catch(() => null),
        ]);
        if (listRes.ok && isMounted) {
          const data = await listRes.json();
          if (Array.isArray(data) && data.length > 0) {
            const nowBkk = new Date();
            const todayStr = nowBkk.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
            const yesterdayDate = new Date(nowBkk.getTime() - 86400000);
            const yesterdayStr = yesterdayDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });

            const mapped = data.map((a) => {
              const level = a.level || 'Warning';
              const isWarning = level === 'Warning' || level === 'High';
              const isCritical = level === 'Critical';
              const isNormal = level === 'Normal';

              // คำนวณวันที่จริงจาก created_at แทนการ Hardcode คำว่า "Today"
              let formattedTime = a.time || '—';
              let isToday = false;
              if (a.created_at) {
                const dt = new Date(a.created_at);
                if (!isNaN(dt.getTime())) {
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

              // กำหนดกฎการตรวจวัด (Rule) ตามแหล่งที่มาจริง ไม่ใส่ค่าจำลอง TVOC มั่ว
              const msgText = a.message || '';
              let inferredRule = a.rule;
              if (!inferredRule) {
                if (msgText.includes('ขาดการเชื่อมต่อ') || msgText.includes('Offline')) {
                  inferredRule = 'Heartbeat Timeout > 5 min';
                } else if (msgText.includes('Kiosk') || a.source_screen === 'Kiosk') {
                  inferredRule = 'Manual Kiosk Emergency PIN';
                } else if (msgText.includes('AI ตรวจพบ')) {
                  inferredRule = 'AI Classifier Confidence >= 80%';
                } else if (msgText.includes('PM2.5') || msgText.includes('PM25')) {
                  inferredRule = isCritical ? 'PM2.5 > 75 µg/m³' : 'PM2.5 > 37.5 µg/m³';
                } else {
                  inferredRule = isCritical ? 'TVOC > 300 ppb' : 'TVOC > 200 ppb';
                }
              }

              return {
                id: a.id,
                title: `Incident #${a.id}: ${msgText ? msgText.slice(0, 32) : 'VOC Anomaly'}`,
                meta: `${formattedTime} • Level: ${level}`,
                time: formattedTime,
                created_at: a.created_at || null,
                acknowledged_at: a.acknowledged_at || null,
                resolved_at: a.resolved_at || null,
                isToday,
                level: level,
                levelBg: isCritical ? 'bg-rose-50 border border-rose-200/80' : isWarning ? 'bg-amber-50 border border-amber-200/80' : isNormal ? 'bg-emerald-50 border border-emerald-200/80' : 'bg-sky-50 border border-sky-200/80',
                levelText: isCritical ? 'text-rose-700' : isWarning ? 'text-amber-800' : isNormal ? 'text-emerald-700' : 'text-sky-700',
                dotBg: isCritical ? 'bg-rose-500' : isWarning ? 'bg-amber-500' : isNormal ? 'bg-emerald-500' : 'bg-sky-500',
                condition: msgText || 'Transient VOC condition',
                rule: inferredRule,
                status: a.status === 'Active' ? 'Open' : a.status || 'Open',
                statusBg: a.status === 'Open' || a.status === 'Active' ? 'bg-rose-50 border border-rose-200/80' : a.status === 'Acknowledged' ? 'bg-sky-50 border border-sky-200/80' : 'bg-emerald-50 border border-emerald-200/80',
                statusText: a.status === 'Open' || a.status === 'Active' ? 'text-rose-700' : a.status === 'Acknowledged' ? 'text-sky-700' : 'text-emerald-700',
                owner: a.acknowledged_by || a.resolved_by || 'Safety & Compliance Auditor',
                ownerInitials: (a.acknowledged_by || a.resolved_by || 'SC').slice(0, 2).toUpperCase(),
                slaMinutes: a.remaining_sla_seconds ? Math.max(1, Math.round(a.remaining_sla_seconds / 60)) : 6,
                slaTarget: 10,
                peakPpb: a.peak_reading ?? null,
                limitPpb: isCritical ? 300 : 200,
              };
            });
            setIncidents(mapped);
            setSelectedIncident((curr) => {
              if (!curr) return mapped[0];
              const found = mapped.find((m) => m.id === curr.id);
              return found || mapped[0];
            });
          }
        }
        if (summaryRes && summaryRes.ok && isMounted) {
          const s = await summaryRes.json();
          setSummaryCounts({
            critical: (Number(s.Critical) || 0) + (Number(s.High) || 0),
            warning: Number(s.Warning) || 0,
            resolved: Number(s.Resolved ?? 0),
          });
        }
      } catch (err) {
        console.warn('Alerts live fetch notice:', err);
      }
    }

    loadAlerts();
    const interval = setInterval(loadAlerts, 6000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  async function handleAcknowledge() {
    if (!selectedIncident) return;
    const prevIncidents = incidents;
    const prevSelected = selectedIncident;
    const ackTimeIso = new Date().toISOString();

    setIncidents((prev) =>
      prev.map((item) =>
        item.id === selectedIncident.id
          ? {
              ...item,
              status: 'Acknowledged',
              acknowledged_at: ackTimeIso,
              statusBg: 'bg-sky-50 border border-sky-200/80',
              statusText: 'text-sky-700',
            }
          : item
      )
    );
    setSelectedIncident((prev) => ({
      ...prev,
      status: 'Acknowledged',
      acknowledged_at: ackTimeIso,
      statusBg: 'bg-sky-50 border border-sky-200/80',
      statusText: 'text-sky-700',
    }));

    try {
      await apiClient.patch(`/api/alerts/${selectedIncident.id}/acknowledge`, {
        source_screen: 'Web Dashboard',
        owner: ownerSelection,
      });
      showToast(
        isThai ? `รับทราบเหตุการณ์ #${selectedIncident.id} แล้ว ✓` : `Acknowledged Incident #${selectedIncident.id} ✓`,
        'success'
      );
      window.dispatchEvent(new Event('voc_alerts_updated'));
    } catch (err) {
      console.warn('Acknowledge patch:', err);
      setIncidents(prevIncidents);
      setSelectedIncident(prevSelected);
      showToast(
        isThai
          ? `ไม่สามารถรับทราบเหตุการณ์ได้ (${err?.message || 'เกิดข้อผิดพลาด'})`
          : `Failed to acknowledge incident (${err?.message || 'Error'})`,
        'error'
      );
    }
  }

  async function handleResolve() {
    if (!selectedIncident) return;
    const prevIncidents = incidents;
    const prevSelected = selectedIncident;
    const prevSummary = summaryCounts;
    const resolvedTimeIso = new Date().toISOString();

    setIncidents((prev) =>
      prev.map((item) =>
        item.id === selectedIncident.id
          ? {
              ...item,
              status: 'Resolved',
              resolved_at: resolvedTimeIso,
              statusBg: 'bg-emerald-50 border border-emerald-200/80',
              statusText: 'text-emerald-700',
            }
          : item
      )
    );
    setSelectedIncident((prev) => ({
      ...prev,
      status: 'Resolved',
      resolved_at: resolvedTimeIso,
      statusBg: 'bg-emerald-50 border border-emerald-200/80',
      statusText: 'text-emerald-700',
    }));
    setSummaryCounts((prev) => ({
      ...prev,
      critical: selectedIncident.level === 'Critical' || selectedIncident.level === 'High' ? Math.max(0, prev.critical - 1) : prev.critical,
      warning: selectedIncident.level === 'Warning' ? Math.max(0, prev.warning - 1) : prev.warning,
      resolved: prev.resolved + 1,
    }));

    try {
      await apiClient.patch(`/api/alerts/${selectedIncident.id}/resolve`, {
        note: mitigationNote || actionSelection || 'ตรวจสอบและเคลียร์เหตุการณ์จากหน้าเว็บเรียบร้อยแล้ว',
        evidence: actionSelection,
        owner: ownerSelection,
      });
      showToast(
        isThai ? `บันทึกว่าแก้ไขเหตุการณ์ #${selectedIncident.id} เสร็จสิ้นแล้ว ✓` : `Marked Incident #${selectedIncident.id} as resolved ✓`,
        'success'
      );
      window.dispatchEvent(new Event('voc_alerts_updated'));
    } catch (err) {
      console.warn('Resolve patch:', err);
      setIncidents(prevIncidents);
      setSelectedIncident(prevSelected);
      setSummaryCounts(prevSummary);
      showToast(
        isThai
          ? `ไม่สามารถบันทึกการแก้ไขได้ (${err?.message || 'เกิดข้อผิดพลาด'})`
          : `Failed to resolve incident (${err?.message || 'Error'})`,
        'error'
      );
    }
  }

  async function handleResolveAllActive() {
    const prevIncidents = incidents;
    const prevSelected = selectedIncident;
    const prevSummary = summaryCounts;
    const resolvedTimeIso = new Date().toISOString();

    setIncidents((prev) =>
      prev.map((item) => ({
        ...item,
        status: 'Resolved',
        resolved_at: item.resolved_at || resolvedTimeIso,
        statusBg: 'bg-emerald-50 border border-emerald-200/80',
        statusText: 'text-emerald-700',
      }))
    );
    setSelectedIncident((prev) =>
      prev
        ? {
            ...prev,
            status: 'Resolved',
            resolved_at: prev.resolved_at || resolvedTimeIso,
            statusBg: 'bg-emerald-50 border border-emerald-200/80',
            statusText: 'text-emerald-700',
          }
        : prev
    );
    setSummaryCounts((prev) => ({
      critical: 0,
      warning: 0,
      resolved: prev.resolved + prev.critical + prev.warning,
    }));

    try {
      await apiClient.post('/api/alerts/resolve-all', {
        note: 'เคลียร์รายการแจ้งเตือนที่ค้างอยู่ทั้งหมดจากหน้าการแจ้งเตือน',
        owner: ownerSelection,
      });
      showToast(
        isThai ? 'เคลียร์และปิดการแจ้งเตือนที่ค้างอยู่ทั้งหมดเรียบร้อยแล้ว ✓' : 'Cleared and resolved all active alerts ✓',
        'success'
      );
      window.dispatchEvent(new Event('voc_alerts_updated'));
    } catch (err) {
      console.warn('Resolve all error:', err);
      setIncidents(prevIncidents);
      setSelectedIncident(prevSelected);
      setSummaryCounts(prevSummary);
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

  // Filter incidents (รองรับการกรองตามวันที่จริง ระดับ และสถานะ)
  const filteredIncidents = useMemo(() => {
    return incidents.filter((inc) => {
      const matchSearch = searchTerm
        ? (inc.condition + inc.owner + (inc.rule || '')).toLowerCase().includes(searchTerm.toLowerCase())
        : true;
      const lvl = (inc.level || '').toLowerCase();
      const matchSeverity =
        severityFilter === 'All'
          ? true
          : severityFilter === 'Critical'
            ? (lvl === 'critical' || lvl === 'high')
            : lvl === severityFilter.toLowerCase();
      const matchStatus =
        statusFilter === 'All'
          ? true
          : (inc.status || '').toLowerCase() === statusFilter.toLowerCase();
      const matchDate = dateFilter === 'Today' ? Boolean(inc.isToday) : true;
      return matchSearch && matchSeverity && matchStatus && matchDate;
    });
  }, [incidents, searchTerm, severityFilter, statusFilter, dateFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredIncidents.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedIncidents = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredIncidents.slice(start, start + PAGE_SIZE);
  }, [filteredIncidents, safePage]);
  const showingFrom = filteredIncidents.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const showingTo = Math.min(safePage * PAGE_SIZE, filteredIncidents.length);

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
              {summaryCounts.critical} {isThai ? 'กำลังเกิดขึ้น' : 'Active'}
            </span>
          </div>
          <div className="my-2">
            <span className="text-[56px] leading-[60px] font-bold text-[#131b2e] tracking-tight tabular-nums">
              {summaryCounts.critical}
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
              {summaryCounts.warning} {isThai ? 'รอดำเนินการ' : 'Pending'}
            </span>
          </div>
          <div className="my-2">
            <span className="text-[56px] leading-[60px] font-bold text-[#131b2e] tracking-tight tabular-nums">
              {summaryCounts.warning}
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

        {/* Resolved Today */}
        <div className="bg-white rounded-3xl p-6 shadow-xs flex flex-col justify-between relative overflow-hidden transition-all duration-200 hover:shadow-md border border-[#eaedff]">
          <div className="flex items-center justify-between">
            <span className="text-[14px] font-medium text-[#434655] uppercase tracking-wider">
              {isThai ? 'แก้ไขแล้ววันนี้' : 'Resolved Today'}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#d3e4fe] text-[#004ac6] text-[11px] font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-[#004ac6]" />
              {isThai ? 'ปกติ' : 'Normal'}
            </span>
          </div>
          <div className="my-2">
            <span className="text-[56px] leading-[60px] font-bold text-[#131b2e] tracking-tight tabular-nums">
              {summaryCounts.resolved}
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
              {incidents.some((inc) => inc.status === 'Open' || inc.status === 'Active' || inc.status === 'Acknowledged' || inc.status === 'เปิดอยู่' || inc.status === 'รับทราบแล้ว') && (
                <button
                  type="button"
                  onClick={handleResolveAllActive}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Check size={14} />
                  <span>{isThai ? 'เคลียร์แจ้งเตือนที่ค้างทั้งหมด' : 'Resolve All Active'}</span>
                </button>
              )}
              <span className="text-[12px] font-medium text-[#434655] uppercase tracking-wider">
                {filteredIncidents.length} {isThai ? 'บันทึกเหตุการณ์' : 'Events logged'}
              </span>
            </div>
          </div>

          {/* Search and Filters Bar matching Stitch Sub-state */}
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
                  <span>{isThai ? `สถานะ: แก้ไขแล้ว ✕` : `Status: ${statusFilter} ✕`}</span>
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
            <table className="w-full text-left text-[14px]">
              <thead>
                <tr className="bg-[#f2f3ff] text-[#434655] text-[12px] uppercase tracking-wider font-medium">
                  <th className="py-3 px-4">{isThai ? 'เวลา' : 'Time'}</th>
                  <th className="py-3 px-4">{isThai ? 'ระดับ' : 'Level'}</th>
                  <th className="py-3 px-4">{isThai ? 'สภาวะตรวจพบ' : 'Condition'}</th>
                  <th className="py-3 px-4">{isThai ? 'กฎการตรวจวัด' : 'Rule'}</th>
                  <th className="py-3 px-4">{isThai ? 'สถานะ' : 'Status'}</th>
                  <th className="py-3 px-4">{isThai ? 'ผู้รับผิดชอบ' : 'Owner'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eaedff]/60">
                {paginatedIncidents.map((inc) => {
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
                    : (inc.level === 'เฝ้าระวัง' ? 'Warning' : inc.level === 'วิกฤต' ? 'Critical' : inc.level);
                  const displayStatus = isThai
                    ? (inc.status === 'Open' ? 'เปิดอยู่' : inc.status === 'Acknowledged' ? 'รับทราบแล้ว' : 'แก้ไขแล้ว')
                    : (inc.status === 'เปิดอยู่' ? 'Open' : inc.status === 'รับทราบแล้ว' ? 'Acknowledged' : inc.status === 'แก้ไขแล้ว' ? 'Resolved' : inc.status);
                  const displayTime = isThai
                    ? String(inc.time || '').replace('Today', 'วันนี้').replace('Yesterday', 'เมื่อวาน')
                    : String(inc.time || '').replace('วันนี้', 'Today').replace('เมื่อวาน', 'Yesterday');
                  let displayCondition = inc.condition || '';
                  // แปลงจำนวนวินาทีขนาดใหญ่ (เช่น Offline นาน 1222594s) ให้อ่านง่ายเป็น วัน/ชั่วโมง
                  displayCondition = displayCondition.replace(/Offline นาน (\d+)s/, (_, secStr) => {
                    const sec = parseInt(secStr, 10);
                    if (sec >= 86400) {
                      const days = Math.floor(sec / 86400);
                      const hrs = Math.floor((sec % 86400) / 3600);
                      return isThai ? `Offline นาน ${days} วัน ${hrs} ชม.` : `Offline for ${days}d ${hrs}h`;
                    }
                    if (sec >= 3600) {
                      return isThai ? `Offline นาน ${Math.floor(sec / 3600)} ชม.` : `Offline for ${Math.floor(sec / 3600)}h`;
                    }
                    return isThai ? `Offline นาน ${Math.floor(sec / 60)} นาที` : `Offline for ${Math.floor(sec / 60)}m`;
                  });
                  if (!isThai) {
                    if (displayCondition?.includes('สูงเกินวิกฤต')) {
                      displayCondition = displayCondition.replace('สูงเกินวิกฤต:', 'Critical:').replace('(เกณฑ์', '(Threshold').replace(')', ' ppb)');
                    } else if (displayCondition?.includes('สูงเกินปกติ')) {
                      displayCondition = displayCondition.replace('สูงเกินปกติ:', 'Elevated:').replace('(เกณฑ์', '(Threshold').replace(')', ' ppb)');
                    }
                  } else {
                    if (displayCondition?.includes('Transient VOC spike')) {
                      displayCondition = 'ระดับไอระเหย TVOC สูงชั่วคราวในห้องพ่นสี 1 (142 ppb)';
                    } else if (displayCondition?.includes('Exhaust velocity')) {
                      displayCondition = 'ตรวจสอบความเร็วลมระบายอากาศอยู่ในเกณฑ์ปกติ';
                    } else if (displayCondition?.includes('auto-calibration')) {
                      displayCondition = 'การสอบเทียบแผงเซนเซอร์อัตโนมัติเสร็จสมบูรณ์';
                    } else if (displayCondition?.includes('differential pressure') || displayCondition?.includes('Filter pressure')) {
                      displayCondition = 'แรงดันตกคร่อมตัวกรองเกินเกณฑ์กำหนด';
                    } else if (displayCondition?.includes('valve cycle')) {
                      displayCondition = 'ตรวจสอบรอบการทำงานวาล์วชุดดักจับตัวทำละลาย';
                    }
                  }

                  return (
                    <tr
                      key={inc.id}
                      onClick={() => setSelectedIncident(inc)}
                      className={`group cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#e2e7ff]'
                          : 'hover:bg-[#f2f3ff]'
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
                      <td className="py-4 px-4 text-xs font-mono text-[#505f76] whitespace-nowrap">{inc.rule || 'TVOC > 200 ppb'}</td>
                      <td className="py-4 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[12px] font-semibold ${inc.statusBg} ${inc.statusText}`}
                        >
                          {displayStatus}
                        </span>
                      </td>
                      <td className="py-4 px-4 whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <span
                            className={`w-6 h-6 rounded-full text-[10px] font-bold flex items-center justify-center ${
                              inc.id === 204
                                ? 'bg-[#004ac6] text-white'
                                : 'bg-[#e2e7ff] text-[#004ac6]'
                            }`}
                          >
                            {inc.ownerInitials}
                          </span>
                          <span
                            className={`text-[12px] ${
                              inc.id === 204
                                ? 'font-medium text-[#131b2e]'
                                : 'font-normal text-[#434655]'
                            }`}
                          >
                            {inc.owner}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Table Footer with real pagination */}
          <div className="flex items-center justify-between pt-4 mt-3 border-t border-[#eaedff] text-xs text-[#505f76]">
            <span>
              {isThai ? (
                <>แสดง <strong className="font-semibold text-[#131b2e]">{showingFrom}-{showingTo}</strong> จาก <strong className="font-semibold text-[#131b2e]">{filteredIncidents.length}</strong> รายการ</>
              ) : (
                <>Showing <strong className="font-semibold text-[#131b2e]">{showingFrom}-{showingTo}</strong> of <strong className="font-semibold text-[#131b2e]">{filteredIncidents.length}</strong> incidents</>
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
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                <button
                  key={pageNum}
                  type="button"
                  onClick={() => setCurrentPage(pageNum)}
                  className={`w-7 h-7 rounded-xl font-medium flex items-center justify-center transition-colors cursor-pointer ${
                    safePage === pageNum ? 'bg-[#004ac6] text-white shadow-xs' : 'hover:bg-[#f2f3ff] text-[#131b2e]'
                  }`}
                >
                  {pageNum}
                </button>
              ))}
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
          resetDrawer={resetDrawer}
          actionSelection={actionSelection}
          setActionSelection={setActionSelection}
          ownerSelection={ownerSelection}
          setOwnerSelection={setOwnerSelection}
          mitigationNote={mitigationNote}
          setMitigationNote={setMitigationNote}
          handleAcknowledge={handleAcknowledge}
          handleResolve={handleResolve}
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
