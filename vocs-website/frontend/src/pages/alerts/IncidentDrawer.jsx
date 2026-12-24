import React from 'react';
import { X, Lock, ShieldCheck, Clock, AlertTriangle } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { formatOfflineAlertMessage, isOfflineAlert } from '../../utils/offlineAlertFormat';
import ComboBox from '../../components/ui/ComboBox';

function getAlertUnit(text) {
  const upper = String(text || '').trim().toUpperCase();
  if (upper.startsWith('PM25') || upper.startsWith('PM2.5') || upper.startsWith('PM10')) return 'µg/m³';
  if (upper.startsWith('TVOC')) return 'ppb';
  if (upper.startsWith('ECO2') || upper.startsWith('CO2')) return 'ppm';
  if (upper.startsWith('MICS') || upper.startsWith('NO2') || upper.startsWith('NH3')) return 'mV';
  if (upper.startsWith('MQ2') || upper.startsWith('MQ3') || upper.startsWith('MQ8') || upper.startsWith('MQ135')) return 'ADC';
  if (upper.startsWith('TEMP')) return '°C';
  if (upper.startsWith('RH') || upper.startsWith('HUM')) return '%RH';
  return '';
}

export function formatAlertCondition(incident, { nowMs, isThai }) {
  if (!incident) return '';
  if (isOfflineAlert(incident)) {
    return formatOfflineAlertMessage(incident, { nowMs, isThai });
  }
  let text = incident.condition || incident.message || '';
  if (!isThai) {
    const unit = getAlertUnit(text);
    const unitSuffix = unit ? ` ${unit})` : ')';
    if (text.includes('สูงเกินวิกฤต')) {
      text = text
        .replace('สูงเกินวิกฤต:', 'Critical:')
        .replace('(เกณฑ์', '(Threshold')
        .replace(/\)$/, unitSuffix);
    } else if (text.includes('สูงเกินปกติ')) {
      text = text
        .replace('สูงเกินปกติ:', 'Elevated:')
        .replace('(เกณฑ์', '(Threshold')
        .replace(/\)$/, unitSuffix);
    } else if (text.includes('ต่ำกว่าเกณฑ์')) {
      // CO and NH3: the voltage falls as gas rises
      text = text
        .replace('ต่ำกว่าเกณฑ์วิกฤต:', 'Below critical limit:')
        .replace('ต่ำกว่าเกณฑ์เตือน:', 'Below warning limit:')
        .replace('(เกณฑ์', '(Threshold')
        .replace(/\)$/, unitSuffix);
    } else if (text.includes('AI ตรวจพบ')) {
      text = text.replace('AI ตรวจพบ', 'AI detected');
    }
  } else {
    if (text.includes('Transient VOC spike')) {
      text = 'ระดับไอระเหย TVOC สูงชั่วคราวในห้องพ่นสี';
    } else if (text.includes('Exhaust velocity')) {
      text = 'ตรวจสอบความเร็วลมระบายอากาศ';
    } else if (text.includes('auto-calibration')) {
      text = 'การสอบเทียบแผงเซนเซอร์อัตโนมัติ';
    } else if (text.includes('differential pressure') || text.includes('Filter pressure')) {
      text = 'แรงดันตกคร่อมตัวกรองเกินเกณฑ์กำหนด';
    } else if (text.includes('valve cycle')) {
      text = 'ตรวจสอบรอบการทำงานวาล์วชุดดักจับตัวทำละลาย';
    }
  }
  return text;
}

export default function IncidentDrawer({
  selectedIncident,
  nowMs,
  resetDrawer,
  actionSelection,
  setActionSelection,
  mitigationNote,
  setMitigationNote,
  handleAcknowledge,
  handleInProgress,
  handleResolve,
  handleVerify,
}) {
  const { isThai } = useLanguage();
  const { user } = useAuth();
  const canMutate = ['admin', 'engineer', 'operator'].includes(user?.role || 'viewer');
  const canVerify = ['admin', 'engineer'].includes(user?.role || 'viewer');

  const formatClock = (isoOrDate) => {
    if (!isoOrDate) return null;
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (isNaN(d.getTime())) return null;
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  };

  const eventDate = selectedIncident?.created_at ? new Date(selectedIncident.created_at) : null;
  const hasValidEventDate = eventDate && !isNaN(eventDate.getTime());
  const eventTimeLabel = hasValidEventDate
    ? formatClock(eventDate)
    : (String(selectedIncident?.time || '').match(/\d{2}:\d{2}/)?.[0] || '—');
  const ackTimeLabel = formatClock(selectedIncident?.acknowledged_at);
  const inProgressTimeLabel = formatClock(selectedIncident?.in_progress_at);
  const resolvedTimeLabel = formatClock(selectedIncident?.resolved_at);
  const verifiedTimeLabel = formatClock(selectedIncident?.verified_at);

  const status = selectedIncident?.status || 'Active';
  const stageOrder = {
    Active: 1,
    Open: 1,
    Acknowledged: 2,
    'In progress': 3,
    Resolved: 4,
    Verified: 5,
  };
  const currentStage = stageOrder[status] || 1;
  const isAcknowledged = currentStage >= 2 || Boolean(selectedIncident?.acknowledged_at);
  const isInProgress = currentStage >= 3 || Boolean(selectedIncident?.in_progress_at);
  const isResolved = currentStage >= 4 || Boolean(selectedIncident?.resolved_at);
  const isVerified = currentStage >= 5 || Boolean(selectedIncident?.verified_at);
  const isOpen = currentStage < 4;

  const selectResetStyle = {
    appearance: 'none',
    WebkitAppearance: 'none',
    MozAppearance: 'none',
    backgroundImage: 'none',
  };

  const displayLevel = (lvl) => {
    if (!isThai) return lvl || 'Normal';
    if (lvl === 'Critical') return 'วิกฤต';
    if (lvl === 'High') return 'ความเสี่ยงสูง';
    if (lvl === 'Warning') return 'เฝ้าระวัง';
    if (lvl === 'Advisory') return 'ข้อแนะนำ';
    return 'ปกติ';
  };

  // Real SLA computation from backend fields
  const remSec = selectedIncident?.remaining_sla_seconds;
  const slaTargetMin = selectedIncident?.slaTarget ?? 10;
  const isBreached = Boolean(selectedIncident?.is_sla_breached) || (isOpen && remSec != null && remSec <= 0);
  const formatRemaining = (sec) => {
    if (sec == null) return '—';
    const abs = Math.abs(Math.round(sec));
    const m = Math.floor(abs / 60);
    const s = abs % 60;
    const str = isThai
      ? (m > 0 ? `${m} นาที ${s} วินาที` : `${s} วินาที`)
      : (m > 0 ? `${m}m ${s}s` : `${s}s`);
    if (sec < 0) return isThai ? `เกินกำหนด ${str}` : `Overdue ${str}`;
    return isThai ? `เหลือ ${str}` : `${str} left`;
  };
  const slaProgressPct =
    remSec != null && slaTargetMin > 0
      ? Math.min(100, Math.max(0, 100 - (remSec / (slaTargetMin * 60)) * 100))
      : 0;

  return (
    <div
      className="lg:col-span-4 bg-white rounded-3xl p-6 sm:p-8 shadow-xs border border-[#eaedff] flex flex-col justify-between transition-all duration-300"
      id="incident-drawer"
    >
      <div>
        {/* Header + Close button */}
        <div className="flex items-start justify-between pb-4">
          <div className="flex flex-col">
            <h3 className="text-[18px] font-semibold text-[#131b2e] leading-snug">
              {selectedIncident
                ? (() => {
                    const liveCond = formatAlertCondition(selectedIncident, { nowMs, isThai });
                    return isThai
                      ? `เหตุการณ์ #${selectedIncident.id}: ${liveCond}`
                      : `Incident #${selectedIncident.id}: ${liveCond || selectedIncident.title}`;
                  })()
                : (isThai ? 'รายละเอียดเหตุการณ์' : 'Incident Details')}
            </h3>
            <span className="text-[14px] text-[#434655] mt-1 font-normal">
              {selectedIncident
                ? (isThai
                    ? `${String(selectedIncident.time || '').replace('Today', 'วันนี้').replace('Yesterday', 'เมื่อวาน')} • ระดับ: ${displayLevel(selectedIncident.level)}`
                    : `${String(selectedIncident.time || '').replace('วันนี้', 'Today').replace('เมื่อวาน', 'Yesterday')} • Level: ${selectedIncident.level || 'Normal'}`)
                : (isThai ? 'เลือกเหตุการณ์จากตารางเพื่อดูรายละเอียด' : 'Select an incident from the log')}
            </span>
          </div>
          <button
            type="button"
            onClick={resetDrawer}
            className="p-1 rounded-full text-[#434655] hover:text-[#131b2e] hover:bg-[#eaedff] transition-colors cursor-pointer"
            aria-label="Dismiss panel"
          >
            <X size={20} />
          </button>
        </div>

        {selectedIncident && (
          <div className="flex flex-col gap-4 mt-3">
            {/* Sub-State SLA Card (Real backend remaining_sla_seconds & is_sla_breached) */}
            <div className={`p-3.5 rounded-2xl flex flex-col gap-1.5 border ${isBreached ? 'bg-rose-50/70 border-rose-200' : 'bg-[#f2f3ff] border-[#eaedff]'}`}>
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#434655] flex items-center gap-1.5">
                  <Clock size={13} />
                  {isThai ? 'การตอบสนองตาม SLA' : 'SLA Response'}
                </span>
                <span className={`font-semibold ${isBreached ? 'text-[#ba1a1a]' : 'text-[#059669]'}`}>
                  {isOpen
                    ? formatRemaining(remSec)
                    : (isBreached
                        ? (isThai ? 'เกินกำหนด SLA' : 'SLA Breached')
                        : (isThai ? 'ปิดงานตามเกณฑ์ SLA' : 'Within SLA'))}
                </span>
              </div>
              <div className="w-full bg-[#eaedff] h-1.5 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${isBreached ? 'bg-[#ba1a1a]' : 'bg-[#059669]'}`}
                  style={{ width: `${isBreached ? 100 : slaProgressPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-[#505f76]">
                <span>
                  {isThai ? `เป้าหมาย ${slaTargetMin} นาที` : `Target: ${slaTargetMin} min`}
                  {isBreached && (
                    <span className="ml-1.5 text-[#ba1a1a] font-semibold">
                      • {isThai ? 'เกินเวลา' : 'Breached'}
                    </span>
                  )}
                </span>
                <span>
                  {isThai ? 'ยกระดับ: หัวหน้างาน, กลุ่ม LINE' : 'Escalates: Supervisor, LINE'}
                </span>
              </div>
            </div>

            {/* Trigger & Rule Metadata Card (replaces hardcoded fake SVG sparkline) */}
            <div className="bg-[#f2f3ff] p-3.5 rounded-2xl flex flex-col gap-2 border border-[#eaedff]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#131b2e]">
                  {isThai ? 'ข้อมูลกฎการตรวจจับ' : 'Detection Rule & Context'}
                </span>
                <span className="text-[11px] font-mono text-[#004ac6] font-semibold">
                  {selectedIncident.box_id || 'BOX-001'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11.5px]">
                <div className="bg-white/80 rounded-xl px-3 py-2 border border-[#eaedff]">
                  <span className="text-[#505f76] block text-[10px] uppercase">{isThai ? 'กฎที่ตรวจพบ' : 'Rule'}</span>
                  <span className="font-mono font-semibold text-[#131b2e]">{selectedIncident.rule || '—'}</span>
                </div>
                <div className="bg-white/80 rounded-xl px-3 py-2 border border-[#eaedff]">
                  <span className="text-[#505f76] block text-[10px] uppercase">{isThai ? 'แหล่งที่มา' : 'Source'}</span>
                  <span className="font-medium text-[#131b2e]">{selectedIncident.source_screen || 'System'}</span>
                </div>
              </div>
            </div>

            {/* 5-Stage Incident Timeline with separated per-stage actors */}
            <div className="flex flex-col gap-2 pt-1">
              <span className="text-[12px] uppercase tracking-wider text-[#505f76] font-semibold">
                {isThai ? 'ลำดับเหตุการณ์ (5 ขั้นตอน)' : 'Incident Timeline (5-Stage)'}
              </span>
              <div className="relative pl-5 flex flex-col gap-3 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-[2px] before:bg-[#eaedff]">
                {/* Stage 1: Created */}
                <div className="relative flex items-start gap-2">
                  <span className="absolute -left-5 top-1 w-2.5 h-2.5 rounded-full bg-[#10b981] ring-2 ring-white" />
                  <div className="flex flex-col text-xs">
                    <span className="font-medium text-[#131b2e]">
                      {isThai ? 'ตรวจพบเหตุการณ์' : 'Created'}{' '}
                      <span className="text-[11px] text-[#505f76] font-normal">• {eventTimeLabel}</span>
                    </span>
                    <span className="text-[11px] text-[#505f76]">
                      {isThai ? `เงื่อนไข: ${selectedIncident.rule || '—'}` : `Rule: ${selectedIncident.rule || '—'}`}
                    </span>
                  </div>
                </div>

                {/* Stage 2: Acknowledged */}
                <div className="relative flex items-start gap-2">
                  <span className={`absolute -left-5 top-1 w-2.5 h-2.5 rounded-full ring-2 ring-white ${isAcknowledged ? 'bg-[#10b981]' : 'border-2 border-[#c3c6d7] bg-white'}`} />
                  <div className="flex flex-col text-xs">
                    <span className={`font-medium ${isAcknowledged ? 'text-[#131b2e]' : 'text-[#505f76]'}`}>
                      {isThai ? 'รับทราบเหตุการณ์' : 'Acknowledged'}
                      {ackTimeLabel && <span className="text-[11px] text-[#505f76] font-normal"> • {ackTimeLabel}</span>}
                    </span>
                    <span className="text-[11px] text-[#505f76]">
                      {selectedIncident.acknowledged_by
                        ? selectedIncident.acknowledged_by
                        : (isAcknowledged
                            ? (isThai ? 'ข้ามขั้นตอนรับทราบ' : 'Skipped / auto-progressed')
                            : (isThai ? 'รอผู้รับผิดชอบกดรับทราบ' : 'Awaiting acknowledgement'))}
                    </span>
                  </div>
                </div>

                {/* Stage 3: In progress */}
                <div className="relative flex items-start gap-2">
                  <span className={`absolute -left-5 top-1 w-2.5 h-2.5 rounded-full ring-2 ring-white ${isInProgress ? 'bg-[#10b981]' : 'border-2 border-[#c3c6d7] bg-white'}`} />
                  <div className="flex flex-col text-xs">
                    <span className={`font-medium ${isInProgress ? 'text-[#131b2e]' : 'text-[#505f76]'}`}>
                      {isThai ? 'กำลังแก้ไข' : 'In progress'}
                      {inProgressTimeLabel && <span className="text-[11px] text-[#505f76] font-normal"> • {inProgressTimeLabel}</span>}
                    </span>
                    <span className="text-[11px] text-[#505f76]">
                      {selectedIncident.in_progress_by
                        ? selectedIncident.in_progress_by
                        : (isInProgress
                            ? (isThai ? 'ดำเนินการแก้ไขแล้ว' : 'Action taken')
                            : (isThai ? 'รอเริ่มดำเนินการ' : 'Pending action'))}
                    </span>
                  </div>
                </div>

                {/* Stage 4: Resolved */}
                <div className="relative flex items-start gap-2">
                  <span className={`absolute -left-5 top-1 w-2.5 h-2.5 rounded-full ring-2 ring-white ${isResolved ? 'bg-[#10b981]' : isAcknowledged ? 'bg-[#004ac6] animate-pulse' : 'border-2 border-[#c3c6d7] bg-white'}`} />
                  <div className="flex flex-col text-xs">
                    <span className={`font-medium ${isResolved ? 'text-[#10b981]' : isAcknowledged ? 'text-[#004ac6]' : 'text-[#505f76]'}`}>
                      {isThai ? 'แก้ไขเสร็จสิ้น' : 'Resolved'}
                      {resolvedTimeLabel && <span className="text-[11px] text-[#505f76] font-normal"> • {resolvedTimeLabel}</span>}
                    </span>
                    <span className="text-[11px] text-[#505f76]">
                      {selectedIncident.resolved_by
                        ? selectedIncident.resolved_by
                        : (isResolved
                            ? (isThai ? 'แก้ไขเสร็จสิ้น' : 'Resolved')
                            : (isThai ? 'รอดำเนินการให้เสร็จสิ้น' : 'Pending completion'))}
                    </span>
                  </div>
                </div>

                {/* Stage 5: Verified */}
                <div className="relative flex items-start gap-2">
                  <span className={`absolute -left-5 top-1 w-2.5 h-2.5 rounded-full ring-2 ring-white ${isVerified ? 'bg-[#059669]' : 'border-2 border-[#c3c6d7] bg-white'}`} />
                  <div className="flex flex-col text-xs">
                    <span className={`font-medium ${isVerified ? 'text-[#059669]' : 'text-[#505f76]'}`}>
                      {isThai ? 'ตรวจสอบยืนยันแล้ว' : 'Verified'}
                      {verifiedTimeLabel && <span className="text-[11px] text-[#505f76] font-normal"> • {verifiedTimeLabel}</span>}
                    </span>
                    <span className="text-[11px] text-[#505f76]">
                      {selectedIncident.verified_by
                        ? `${selectedIncident.verified_by} ✓`
                        : (isVerified
                            ? (isThai ? 'ยืนยันเรียบร้อย ✓' : 'Verified ✓')
                            : (isThai ? 'รอวิศวกร/ผู้ดูแลตรวจสอบ' : 'Awaiting verification'))}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Action Taken ComboBox (Free-type + Presets) */}
        <div className="mt-5 flex flex-col gap-1.5">
          <div className="flex justify-between items-center">
            <label
              className="text-[12px] uppercase tracking-wider text-[#434655] font-medium"
              htmlFor="incident-action"
            >
              {isThai ? 'การดำเนินการแก้ไข' : 'Action taken'}
            </label>
            <span className="text-[10px] text-[#004ac6] font-medium">
              {isThai ? 'พิมพ์เองหรือเลือกได้' : 'Type or pick'}
            </span>
          </div>
          <ComboBox
            id="incident-action"
            value={actionSelection}
            onChange={setActionSelection}
            disabled={!canMutate}
            isThai={isThai}
            className="font-normal"
            placeholder={
              isThai
                ? 'พิมพ์วิธีแก้ไขปัญหาหน้างาน หรือเลือกจากรายการ...'
                : 'Type corrective action or choose preset...'
            }
            options={[
              {
                value: isThai ? 'เร่งพัดลมดูดอากาศ 100% (ฉุกเฉิน)' : 'Exhaust fan boosted to 100%',
                label: isThai ? 'เร่งพัดลมดูดอากาศ 100% (ฉุกเฉิน)' : 'Exhaust fan boosted to 100%',
              },
              {
                value: isThai ? 'ตรวจสอบห้องพ่นสีด้วยตนเอง' : 'Manual booth inspection',
                label: isThai ? 'ตรวจสอบห้องพ่นสีด้วยตนเอง' : 'Manual booth inspection',
              },
              {
                value: isThai ? 'บันทึกการเปลี่ยนแผ่นกรอง' : 'Filter replacement logged',
                label: isThai ? 'บันทึกการเปลี่ยนแผ่นกรอง' : 'Filter replacement logged',
              },
              {
                value: isThai ? 'ยกเลิกการเตือน (สัญญาณรบกวน)' : 'False positive dismissed',
                label: isThai ? 'ยกเลิกการเตือน (สัญญาณรบกวน)' : 'False positive dismissed',
              },
            ]}
          />
        </div>

        {/* Locked Acting User Display (Strict attribution to logged-in user) */}
        <div className="mt-4 flex flex-col gap-1.5">
          <span className="text-[12px] uppercase tracking-wider text-[#434655] font-medium">
            {isThai ? 'ผู้ดำเนินการ (บัญชีที่เข้าสู่ระบบ)' : 'Acting User (Logged-in)'}
          </span>
          <div className="w-full bg-[#f2f3ff] text-[#131b2e] rounded-2xl py-2.5 px-4 text-[13px] font-medium flex items-center justify-between border border-[#eaedff]">
            <span>{user?.username || '—'} ({user?.role || 'viewer'})</span>
            <Lock size={14} className="text-[#505f76]" />
          </div>
        </div>

        {/* Mitigation Note */}
        <div className="mt-4 flex flex-col gap-1.5">
          <label
            className="text-[12px] uppercase tracking-wider text-[#434655] font-medium"
            htmlFor="incident-note"
          >
            {isThai ? 'บันทึกผลการแก้ไข' : 'Mitigation note'}
          </label>
          <textarea
            id="incident-note"
            rows={3}
            value={mitigationNote}
            onChange={(e) => setMitigationNote(e.target.value)}
            disabled={!canMutate}
            placeholder={isThai ? 'บันทึกการแก้ไขหรือหลักฐานเพิ่มเติม...' : 'Add mitigation note or root-cause details...'}
            className="w-full bg-[#f2f3ff] text-[#131b2e] rounded-2xl p-4 text-[14px] font-normal focus:outline-none focus:ring-2 focus:ring-[#004ac6]/20 resize-none disabled:opacity-60"
          />
        </div>
      </div>

      {/* Action Buttons: 5-stage transitions */}
      {selectedIncident && canMutate ? (
        <div className="pt-6 flex flex-col gap-2.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              id="btn-ack"
              onClick={() => handleAcknowledge()}
              disabled={currentStage !== 1}
              className={`flex-1 py-2.5 px-3 rounded-2xl font-medium text-[13px] transition-colors text-center ${
                currentStage !== 1
                  ? 'bg-[#eaedff] text-[#54647a] opacity-60 cursor-not-allowed'
                  : 'bg-[#eaedff] text-[#131b2e] hover:bg-[#dbe1ff] cursor-pointer'
              }`}
            >
              {isAcknowledged
                ? (isThai ? 'รับทราบแล้ว ✓' : 'Acknowledged ✓')
                : (isThai ? 'รับทราบ' : 'Acknowledge')}
            </button>
            <button
              type="button"
              id="btn-in-progress"
              onClick={() => handleInProgress()}
              disabled={currentStage > 2}
              className={`flex-1 py-2.5 px-3 rounded-2xl font-medium text-[13px] transition-colors text-center ${
                currentStage > 2
                  ? 'bg-[#eaedff] text-[#54647a] opacity-60 cursor-not-allowed'
                  : 'bg-sky-50 text-sky-800 border border-sky-200 hover:bg-sky-100 cursor-pointer'
              }`}
            >
              {isInProgress
                ? (isThai ? 'กำลังแก้ไข ✓' : 'In progress ✓')
                : (isThai ? 'เริ่มแก้ไข' : 'In progress')}
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              id="btn-resolve"
              onClick={() => handleResolve()}
              disabled={isResolved}
              className={`flex-1 py-3 px-4 rounded-2xl font-medium text-[14px] shadow-xs transition-all text-center ${
                isResolved
                  ? 'bg-[#059669] text-white opacity-90 cursor-default'
                  : 'bg-[#004ac6] text-white hover:bg-[#003ea8] cursor-pointer'
              }`}
            >
              {isResolved
                ? (isThai ? 'แก้ไขแล้ว ✓' : 'Resolved ✓')
                : (isThai ? 'บันทึกว่าแก้ไขเสร็จสิ้น' : 'Mark resolved')}
            </button>

            {status === 'Resolved' && canVerify && (
              <button
                type="button"
                id="btn-verify"
                onClick={() => handleVerify()}
                className="flex-1 py-3 px-4 rounded-2xl font-medium text-[14px] bg-emerald-700 text-white hover:bg-emerald-800 shadow-xs transition-all text-center cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                <ShieldCheck size={16} />
                <span>{isThai ? 'ยืนยันปิดงาน' : 'Verify'}</span>
              </button>
            )}
          </div>
        </div>
      ) : selectedIncident && !canMutate ? (
        <div className="pt-6 text-center text-xs text-[#505f76] bg-[#f8f9ff] rounded-2xl py-3 border border-[#eaedff]">
          {isThai ? 'โหมดอ่านอย่างเดียว (ไม่มีสิทธิ์ดำเนินการ)' : 'Read-only view (action restricted)'}
        </div>
      ) : null}
    </div>
  );
}
