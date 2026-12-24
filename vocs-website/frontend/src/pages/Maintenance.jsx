import React, { useState, useEffect } from 'react';
import {
  Wrench, Plus, History, CheckCircle2, AlertCircle
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import apiClient from '../services/apiClient';

import SensorsTab from './maintenance/SensorsTab';
import WorkOrdersTab from './maintenance/WorkOrdersTab';
import LogDrawer from './maintenance/LogDrawer';
import WorkOrderDrawer from './maintenance/WorkOrderDrawer';
import HistoryDrawer from './maintenance/HistoryDrawer';
import CalibrationModal from './maintenance/CalibrationModal';

export default function Maintenance() {
  const { user } = useAuth();
  const { t, isThai } = useLanguage();
  const [activeTab, setActiveTab] = useState('sensors'); // 'sensors' | 'workorders'
  const [expandedRow, setExpandedRow] = useState(null);

  // Drawers and Modals
  const [isAddLogOpen, setIsAddLogOpen] = useState(false);
  const [isHistoryDrawerOpen, setIsHistoryDrawerOpen] = useState(false);
  const [isWorkOrderDrawerOpen, setIsWorkOrderDrawerOpen] = useState(false);
  const [calibModalSensor, setCalibModalSensor] = useState(null);
  const [selectedFilter, setSelectedFilter] = useState(null);
  const [toastMsg, setToastMsg] = useState(null);
  const [toastIsError, setToastIsError] = useState(false);

  // Add Log form
  const [logType, setLogType] = useState('Zero Calibration');
  const [logSensor, setLogSensor] = useState('MQ-3 (Alcohol / Benzene / Thinner)');
  const [logDate] = useState(() => new Date().toISOString().slice(0, 10));
  const currentTechnician = user?.full_name || user?.username || '—';
  const [logNote, setLogNote] = useState('');

  // Add Work Order form
  const [woTitle, setWoTitle] = useState('');
  const [woAssignee, setWoAssignee] = useState(user?.full_name || user?.username || '');
  const [woDueDate, setWoDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  });
  const [woPriority, setWoPriority] = useState('Medium');
  const [woNote, setWoNote] = useState('');

  // Confirm Calibrate modal form
  const [calibStandard, setCalibStandard] = useState('Zero-Air Baseline (Clean Ambient Air)');
  const canManage = user?.role === 'admin' || user?.role === 'engineer';

  function escapeHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(msg, isError = false) {
    setToastIsError(isError);
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  }

  // 3 Filter Cards (populated from /api/maintenance/status; Fiberglass Paint Arrestor is the real installed filter)
  const [filters, setFilters] = useState([
    {
      key: 'fiberglass',
      name: 'Fiberglass Paint Arrestor',
      labelTh: 'แผงกรองใยแก้ว (Paint Arrestor)',
      percent: null,
      desc: 'Fiberglass overspray paint arrestor tracked via real replacement date + PMS5003 PM2.5 loading proxy (and ΔP when installed)',
      installed: '—',
      lifespan: '60 days',
      stage: 'Installed · Spray Booth Exhaust',
      isInstalled: true,
      canReplace: true,
    },
    {
      key: 'carbon',
      name: 'Carbon filter',
      labelTh: 'ชั้นกรองถ่านกัมมันต์',
      percent: null,
      desc: 'Not installed in current spray booth (optional future VOC adsorption stage)',
      installed: '—',
      lifespan: '120 days',
      stage: 'Not Installed',
      isInstalled: false,
      canReplace: false,
    },
    {
      key: 'uv',
      name: 'UV lamp',
      labelTh: 'ชุดหลอด UV / PCO',
      percent: null,
      desc: 'Not installed in current spray booth (optional future oxidation stage)',
      installed: '—',
      lifespan: '365 days',
      stage: 'Not Installed',
      isInstalled: false,
      canReplace: false,
    },
  ]);

  const [sensors, setSensors] = useState([]);

  const [workOrders, setWorkOrders] = useState([]);

  function mapSensorsFromBackend(sensorList) {
    if (!Array.isArray(sensorList)) return [];
    return sensorList.map((s) => {
      const driftPct = typeof s.drift === 'number' ? `${(s.drift * 100).toFixed(1)}%` : '—';
      const calibrated = Boolean(s.calibrated ?? typeof s.lastCalDaysAgo === 'number');
      const isDueSoon = Boolean(
        s.calOverdue || (typeof s.hi === 'number' && typeof s.warnHI === 'number' && s.hi <= s.warnHI)
      );
      return {
        id: s.id,
        backendId: s.id,
        name: s.label || s.id,
        gasType: Array.isArray(s.measurands) ? s.measurands.join(', ') : (s.type || '—'),
        serial: s.pin || s.type || '—',
        last: typeof s.lastCalDaysAgo === 'number'
          ? (isThai ? `${s.lastCalDaysAgo} วันที่แล้ว` : `${s.lastCalDaysAgo} days ago`)
          : (isThai ? 'ยังไม่เคยสอบเทียบ' : 'Not calibrated'),
        lastCalDate: s.lastCalDate || null,
        technician: s.lastCalibratedBy || s.technician || '—',
        drift: driftPct,
        runtimeHours: typeof s.runtimeHours === 'number' ? s.runtimeHours : null,
        spanGas: s.lastStandard || s.notes || '—',
        lastStandard: s.lastStandard || null,
        next: typeof s.nextCalDays === 'number'
          ? (isThai ? `ในอีก ${s.nextCalDays} วัน` : `In ${s.nextCalDays} days`)
          : '—',
        calibrated,
        status: !calibrated ? 'Uncalibrated' : (isDueSoon ? 'Due soon' : 'Calibrated'),
        isDueSoon,
        hi: s.hi,
        rul: s.rul,
      };
    });
  }

  function applyMaintenanceStatus(st) {
    if (!st) return;
    if (st.filter) {
      const f = st.filter;
      const fg = f.fiberglass ?? f;
      const fgHi = fg?.hi ?? null;
      const carbonComp = f.carbon ?? f.components?.carbon;
      const uvComp = f.uv ?? f.components?.uv;
      setFilters((prev) => [
        {
          ...prev[0],
          percent: fgHi !== null ? Math.round(fgHi) : null,
          installed: fg?.replacedDate || '—',
          lifespan: fg?.lifespan ? `${fg.lifespan} days` : prev[0].lifespan,
          lifespanDays: fg?.lifespan ?? 60,
          rul: fg?.rul ?? null,
          dataSource: fg?.data_source || null,
          pmStats: fg?.pm_stats || null,
          breakthrough: Boolean(fg?.breakthrough_detected),
        },
        {
          ...prev[1],
          percent: carbonComp?.hi != null ? Math.round(carbonComp.hi) : null,
          lifespan: carbonComp?.lifespan ? `${carbonComp.lifespan} days` : prev[1].lifespan,
        },
        {
          ...prev[2],
          percent: uvComp?.hi != null ? Math.round(uvComp.hi) : null,
          lifespan: uvComp?.lifespan ? `${uvComp.lifespan} days` : prev[2].lifespan,
        },
      ]);
    }
    if (Array.isArray(st.sensors)) {
      setSensors(mapSensorsFromBackend(st.sensors));
    }
  }

  function mapWorkOrder(wo) {
    const cl = wo.checklist && typeof wo.checklist === 'object' ? wo.checklist : {};
    const assignee = cl.assignee || cl.technician || wo.performed_by || '—';
    const dueDate = cl.due_date || cl.date || wo.completed_at || wo.created_at || '—';
    const priority = cl.priority || null;
    const rawStatus = String(wo.status || 'OPEN').toUpperCase();
    const isCompleted = rawStatus === 'COMPLETED';
    const isInProgress = rawStatus === 'IN_PROGRESS';
    const statusLabel = isCompleted
      ? (isThai ? 'เสร็จสิ้น' : 'Completed')
      : isInProgress
        ? (isThai ? 'กำลังดำเนินการ' : 'In Progress')
        : (isThai ? 'รอดำเนินการ' : 'Open');
    const statusColor = isCompleted
      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
      : isInProgress
        ? 'bg-sky-50 text-sky-700 border border-sky-200/80'
        : 'bg-amber-50 text-amber-800 border border-amber-200/80';
    const numericId = typeof wo.id === 'number'
      ? wo.id
      : (typeof wo.id === 'string' && /^\d+$/.test(wo.id) ? Number(wo.id) : null);
    return {
      rawId: numericId,
      id: wo.id ? (typeof wo.id === 'string' && wo.id.startsWith('WO-') ? wo.id : `WO-${String(wo.id).padStart(4, '0')}`) : 'WO-0001',
      title: wo.title || 'General Maintenance Task',
      assignee,
      dueDate,
      priority,
      rawStatus,
      status: statusLabel,
      statusColor,
      signedOffBy: wo.performed_by || '—',
      notes: wo.notes || '',
    };
  }

  useEffect(() => {
    let isMounted = true;
    async function loadMaintenanceData() {
      try {
        const [st, woList] = await Promise.all([
          apiClient.get('/api/maintenance/status').catch(() => null),
          apiClient.get('/api/maintenance/work-orders?limit=20').catch(() => null),
        ]);

        if (st && isMounted) {
          applyMaintenanceStatus(st);
        }

        if (Array.isArray(woList) && isMounted) {
          setWorkOrders(woList.map(mapWorkOrder));
        }
      } catch (err) {
        console.warn('Maintenance live fetch notice:', err);
      }
    }

    loadMaintenanceData();
    return () => { isMounted = false; };
  }, []);

  async function handleSaveLog(e) {
    e.preventDefault();
    try {
      const res = await apiClient.post('/api/maintenance/work-orders', {
        box_id: 'BOX-001',
        task_type: logType,
        title: `${logType} — ${logSensor}`,
        checklist: { date: logDate, technician: currentTechnician, sensor: logSensor },
        notes: logNote || 'Scheduled calibration logged via Maintenance Console',
      });
      const newWo = mapWorkOrder({
        id: res?.work_order_id,
        title: `${logType} — ${logSensor}`,
        performed_by: res?.performed_by || currentTechnician,
        status: 'COMPLETED',
        checklist: res?.checklist || { date: logDate, technician: currentTechnician, sensor: logSensor },
        notes: res?.notes || logNote || 'Scheduled calibration logged via Maintenance Console',
      });
      setWorkOrders((prev) => [newWo, ...prev]);
      setLogNote('');
      setIsAddLogOpen(false);
      showToast('Maintenance log recorded successfully ✓');
    } catch (err) {
      showToast(err.message || 'Failed to record maintenance log', true);
    }
  }

  async function handleSaveWorkOrder(e) {
    e.preventDefault();
    if (!woTitle.trim()) return;
    try {
      const res = await apiClient.post('/api/maintenance/work-orders', {
        box_id: 'BOX-001',
        task_type: 'preventive-maintenance',
        title: woTitle.trim(),
        status: 'OPEN',
        checklist: { due_date: woDueDate, assignee: woAssignee, priority: woPriority },
        notes: woNote || `Work order assigned to ${woAssignee} due on ${woDueDate}`,
      });
      const newWo = mapWorkOrder({
        id: res?.work_order_id,
        title: woTitle.trim(),
        performed_by: res?.performed_by || currentTechnician,
        status: res?.work_order_status || 'OPEN',
        checklist: res?.checklist || { due_date: woDueDate, assignee: woAssignee, priority: woPriority },
        notes: res?.notes || woNote || `Work order assigned to ${woAssignee} due on ${woDueDate}`,
      });
      setWorkOrders((prev) => [newWo, ...prev]);
      setIsWorkOrderDrawerOpen(false);
      setWoTitle('');
      setWoNote('');
      showToast(isThai ? 'สร้างใบสั่งงานสำเร็จ ✓' : 'Work order created successfully ✓');
    } catch (err) {
      showToast(err.message || 'Failed to create work order', true);
    }
  }

  async function handleUpdateWorkOrderStatus(wo, nextStatus) {
    if (!wo?.rawId) return;
    try {
      const res = await apiClient.patch(`/api/maintenance/work-orders/${wo.rawId}`, {
        status: nextStatus,
      });
      setWorkOrders((prev) =>
        prev.map((item) =>
          item.rawId === wo.rawId
            ? mapWorkOrder({
                id: item.rawId,
                title: item.title,
                performed_by: res?.performed_by || currentTechnician,
                status: res?.work_order_status || nextStatus,
                checklist: { assignee: item.assignee, due_date: item.dueDate, priority: item.priority },
                notes: item.notes,
              })
            : item
        )
      );
      showToast(
        isThai
          ? `อัปเดตสถานะใบสั่งงาน ${wo.id} เรียบร้อย ✓`
          : `Updated ${wo.id} status to ${nextStatus} ✓`
      );
    } catch (err) {
      showToast(err.message || (isThai ? 'อัปเดตสถานะไม่สำเร็จ' : 'Failed to update work order status'), true);
    }
  }

  async function handleReplaceFilter(lifespanDays = 60) {
    try {
      const res = await apiClient.post('/api/maintenance/replace-filter', {
        lifespan_days: Number(lifespanDays) || 60,
      });
      if (res?.data) {
        applyMaintenanceStatus(res.data);
      }
      setSelectedFilter(null);
      showToast(
        isThai
          ? `บันทึกเปลี่ยนแผงกรองใยแก้วแล้ว (${res?.replaced_date || 'วันนี้'}) ✓`
          : `Fiberglass filter replacement recorded (${res?.replaced_date || 'today'}) ✓`
      );
    } catch (err) {
      showToast(err.message || (isThai ? 'บันทึกไม่สำเร็จ' : 'Failed to record filter replacement'), true);
    }
  }

  async function handleConfirmCalibration() {
    if (!calibModalSensor) return;
    const sensorId = calibModalSensor.backendId || calibModalSensor.id;
    try {
      const res = await apiClient.post(`/api/maintenance/calibrate/${encodeURIComponent(sensorId)}`, {
        standard: calibStandard,
      });
      if (res?.data?.sensors) {
        setSensors(
          mapSensorsFromBackend(res.data.sensors).map((s) =>
            s.id === sensorId
              ? { ...s, technician: currentTechnician, lastStandard: res.standard || calibStandard }
              : s
          )
        );
      } else {
        setSensors((prev) =>
          prev.map((s) =>
            s.id === calibModalSensor.id
              ? {
                  ...s,
                  last: new Date().toISOString().slice(0, 10),
                  next: 'in 90 days',
                  status: 'Calibrated',
                  calibrated: true,
                  isDueSoon: false,
                  drift: '0.0%',
                  technician: currentTechnician,
                  lastStandard: calibStandard,
                  spanGas: calibStandard,
                }
              : s
          )
        );
      }
      showToast(`Sensor ${calibModalSensor.name} calibrated successfully ✓`);
      setCalibModalSensor(null);
    } catch (err) {
      showToast(err.message || `Calibration failed for ${calibModalSensor.name}`, true);
    }
  }

  function handleDownloadCertificate(sensorOrName) {
    const isObj = sensorOrName && typeof sensorOrName === 'object';
    const sensorName = isObj ? sensorOrName.name : String(sensorOrName || 'Sensor');
    const certTechnician = (isObj && sensorOrName.technician && sensorOrName.technician !== '—')
      ? sensorOrName.technician
      : currentTechnician;
    const certStandard = (isObj && sensorOrName.lastStandard) ? sensorOrName.lastStandard : calibStandard;
    const issuedAt = new Date().toISOString().slice(0, 10);
    const certHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Calibration Certificate - ${escapeHtml(sensorName)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; color: #131b2e; max-width: 680px; margin: 40px auto; padding: 32px; border: 2px solid #004ac6; border-radius: 16px; }
  h1 { color: #004ac6; font-size: 22px; margin: 0 0 6px; }
  .sub { color: #505f76; font-size: 13px; margin-bottom: 24px; }
  table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 14px; }
  td { padding: 10px 12px; border-bottom: 1px solid #eaedff; }
  td:first-child { font-weight: 600; color: #505f76; width: 42%; }
  .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; background: #ecfdf5; color: #047857; font-weight: 700; font-size: 12px; }
</style>
</head>
<body>
  <h1>Sensor Calibration Certificate</h1>
  <div class="sub">VOC / E-Nose Telemetry Platform • Calibration Log</div>
  <table>
    <tr><td>Sensor / Record</td><td>${escapeHtml(sensorName)}</td></tr>
    <tr><td>Device Node</td><td>BOX-001 (Paint Spray Chamber 1)</td></tr>
    <tr><td>Reference Standard</td><td>${escapeHtml(certStandard)}</td></tr>
    <tr><td>Calibration Technician</td><td>${escapeHtml(certTechnician)}</td></tr>
    <tr><td>Issued Date</td><td>${escapeHtml(issuedAt)}</td></tr>
    <tr><td>Verification Status</td><td><span class="badge">PASS / CALIBRATED</span></td></tr>
  </table>
</body>
</html>`;
    const blob = new Blob([certHtml], { type: 'text/html;charset=utf-8' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const safeName = String(sensorName).replace(/[^a-zA-Z0-9_-]+/g, '_');
    link.download = `Calibration_Certificate_${safeName}_${issuedAt}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
    showToast(`Downloaded Calibration Certificate for ${sensorName} ✓`);
  }

  return (
    <div className="flex flex-col w-full max-w-7xl mx-auto gap-8">
      {/* Header with 3 Action Buttons */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col">
          <h1 className="text-[20px] font-semibold text-[#131b2e] leading-snug">
            {t('maintenance', 'Maintenance')}
          </h1>
          <span className="text-[14px] text-[#434655] font-normal">
            {t('filterLifeSensorCalib', 'Filter life & sensor calibration')}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            id="btn-add-log"
            onClick={() => setIsAddLogOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-[#004ac6] text-white text-[14px] font-medium shadow-xs hover:bg-[#003ea8] transition-all cursor-pointer"
          >
            <Plus size={18} />
            <span>{t('addLog', 'Add log')}</span>
          </button>

          <button
            type="button"
            id="btn-history-drawer"
            onClick={() => setIsHistoryDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-white text-[#004ac6] border border-[#eaedff] text-[14px] font-medium shadow-xs hover:bg-[#f2f3ff] transition-colors cursor-pointer"
          >
            <History size={18} />
            <span>{t('calibrationHistory', 'Calibration History')}</span>
          </button>

          <button
            type="button"
            id="btn-add-work-order"
            onClick={() => setIsWorkOrderDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-[#f2f3ff] text-[#004ac6] text-[14px] font-medium shadow-xs hover:bg-[#e2e7ff] transition-all cursor-pointer"
          >
            <Wrench size={18} />
            <span>{t('addWorkOrder', 'Add work order')}</span>
          </button>
        </div>
      </div>

      {/* 3 Filter Progress Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {filters.map((f) => (
          <div
            key={f.key || f.name}
            className="bg-white rounded-3xl p-8 shadow-xs border border-[#eaedff] flex flex-col justify-between"
          >
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[14px] font-medium uppercase text-[#434655] tracking-wider">
                  {isThai ? (f.labelTh || f.name) : f.name}
                </span>
                {!f.isInstalled && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600">
                    {isThai ? 'ไม่ได้ติดตั้ง' : 'Not installed'}
                  </span>
                )}
              </div>
              <span className="text-[56px] font-bold text-[#131b2e] leading-none tabular-nums tracking-tight">
                {f.percent !== null && f.percent !== undefined ? `${f.percent}%` : '—'}
              </span>
              <div className="w-full bg-[#e2e7ff] rounded-full h-1.5 overflow-hidden">
                <div
                  className="bg-[#004ac6] h-1.5 rounded-full transition-all duration-500"
                  style={{ width: `${f.percent ?? 0}%` }}
                />
              </div>
              {f.isInstalled && (
                <span className="text-[12px] text-[#505f76]">
                  {f.percent !== null && f.percent !== undefined
                    ? (isThai
                      ? `เปลี่ยนล่าสุด ${f.installed} · คงเหลือ ~${f.rul ?? '—'} วัน`
                      : `Replaced ${f.installed} · ~${f.rul ?? '—'}d left`)
                    : (isThai
                      ? 'ยังไม่ได้บันทึกวันเปลี่ยนแผงกรอง'
                      : 'No replacement date recorded yet')}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSelectedFilter(f)}
              className="mt-6 text-[14px] font-medium text-[#004ac6] inline-flex items-center gap-1 hover:translate-x-0.5 transition-transform text-left cursor-pointer"
            >
              {t('viewDetails', 'View details')} <span aria-hidden="true">→</span>
            </button>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex items-center justify-between border-b border-[#eaedff] pb-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            id="tab-sensors"
            onClick={() => setActiveTab('sensors')}
            className={`px-4 py-2 rounded-2xl font-medium text-[14px] transition-all cursor-pointer ${
              activeTab === 'sensors'
                ? 'bg-[#004ac6] text-white shadow-xs'
                : 'text-[#505f76] hover:text-[#131b2e] hover:bg-[#f2f3ff]'
            }`}
          >
            {t('sensorsAndFilters', 'Sensors & Filters')}
          </button>
          <button
            type="button"
            id="tab-workorders"
            onClick={() => setActiveTab('workorders')}
            className={`px-4 py-2 rounded-2xl font-medium text-[14px] transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'workorders'
                ? 'bg-[#004ac6] text-white shadow-xs'
                : 'text-[#505f76] hover:text-[#131b2e] hover:bg-[#f2f3ff]'
            }`}
          >
            <span>{t('workOrders', 'Work orders')}</span>
            <span
              className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                activeTab === 'workorders' ? 'bg-white/20 text-white' : 'bg-[#eaedff] text-[#004ac6]'
              }`}
            >
              {workOrders.length}
            </span>
          </button>
        </div>
      </div>

      {/* Tab Panels */}
      {activeTab === 'sensors' && (
        <SensorsTab
          sensors={sensors}
          expandedRow={expandedRow}
          setExpandedRow={setExpandedRow}
          handleDownloadCertificate={handleDownloadCertificate}
          setCalibModalSensor={setCalibModalSensor}
          setIsHistoryDrawerOpen={setIsHistoryDrawerOpen}
          canManage={canManage}
        />
      )}

      {activeTab === 'workorders' && (
        <WorkOrdersTab
          workOrders={workOrders}
          canManage={canManage}
          onUpdateStatus={handleUpdateWorkOrderStatus}
        />
      )}

      {/* Drawers & Modals */}
      <LogDrawer
        isOpen={isAddLogOpen}
        onClose={() => setIsAddLogOpen(false)}
        logType={logType}
        setLogType={setLogType}
        logSensor={logSensor}
        setLogSensor={setLogSensor}
        logNote={logNote}
        setLogNote={setLogNote}
        onSubmit={handleSaveLog}
      />

      <WorkOrderDrawer
        isOpen={isWorkOrderDrawerOpen}
        onClose={() => setIsWorkOrderDrawerOpen(false)}
        woTitle={woTitle}
        setWoTitle={setWoTitle}
        woAssignee={woAssignee}
        setWoAssignee={setWoAssignee}
        woDueDate={woDueDate}
        setWoDueDate={setWoDueDate}
        woPriority={woPriority}
        setWoPriority={setWoPriority}
        woNote={woNote}
        setWoNote={setWoNote}
        onSubmit={handleSaveWorkOrder}
      />

      <HistoryDrawer
        isOpen={isHistoryDrawerOpen}
        onClose={() => setIsHistoryDrawerOpen(false)}
        workOrders={workOrders}
        handleDownloadCertificate={handleDownloadCertificate}
      />

      <CalibrationModal
        calibModalSensor={calibModalSensor}
        setCalibModalSensor={setCalibModalSensor}
        calibStandard={calibStandard}
        setCalibStandard={setCalibStandard}
        handleConfirmCalibration={handleConfirmCalibration}
        selectedFilter={selectedFilter}
        setSelectedFilter={setSelectedFilter}
        canManageFilter={user?.role === 'admin' || user?.role === 'engineer'}
        onReplaceFilter={handleReplaceFilter}
      />

      {/* Toast Notification */}
      {toastMsg && (
        <div
          className={`fixed bottom-6 right-6 z-50 px-5 py-3 rounded-2xl shadow-xl flex items-center gap-3 text-[13px] font-medium border border-white/10 ${
            toastIsError ? 'bg-rose-700 text-white' : 'bg-[#131b2e] text-white'
          }`}
        >
          {toastIsError ? (
            <AlertCircle size={18} className="text-rose-200" />
          ) : (
            <CheckCircle2 size={18} className="text-emerald-400" />
          )}
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
