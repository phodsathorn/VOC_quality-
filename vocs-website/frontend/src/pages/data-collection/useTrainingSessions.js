import { normalizeSampleTag, resolveSessionTag } from '../../utils/sampleTag';
import { buildDosePayload, compoundNameProblem } from '../../utils/experimentDose';
import { useCallback, useEffect, useState } from 'react';
import apiClient from '../../services/apiClient';

// Training sessions: list, start/stop manual recording, relabel, flag, delete, CSV export.
// Extracted from pages/DataCollection.jsx (2026-12-20); logic unchanged.
export default function useTrainingSessions(ctx) {
  const {
    activeSessionId,
    compound,
    chamberL,
    concentration,
    currentTempC,
    defaultOperatorName,
    isSampling,
    lang,
    liquidMl,
    note,
    operator,
    sampleId,
    setActiveSessionId,
    setIsSampling,
    setSampleId,
    setTimerSeconds,
    showToast,
  } = ctx;

  const [pastSessions, setPastSessions] = useState([]);

  // Load real past sessions from backend if available
  const loadSessions = useCallback(async () => {
    try {
      const list = await apiClient.get('/api/training/sessions');
      if (Array.isArray(list)) {
        const mapped = list.map((s) => {
          const isSuspect = String(s.quality_flag || 'OK').toUpperCase() === 'SUSPECT';
          const upperLabel = String(s.label || 'UNKNOWN').toUpperCase();
          return {
            id: `SMP-${s.id}`,
            dbId: s.id,
            tag: resolveSessionTag(s),
            volume: s.liquid_volume != null ? `${s.liquid_volume} ${s.volume_unit || ''}`.trim() : '',
            compound: upperLabel,
            compoundTh: upperLabel,
            quality: isSuspect ? 'Suspect' : 'OK',
            isSuspect,
            operator: s.operator || '—',
            profile: 'P-Standard',
          };
        });
        setPastSessions(mapped);
      }
    } catch (err) {
      console.warn('Training sessions load notice:', err);
    }
  }, []);

  useEffect(() => {
    loadSessions();
    // Restore active recording session from backend on mount so page refresh never leaves a zombie open session
    let cancelled = false;
    apiClient.get('/api/active-session?box_id=BOX-001')
      .then((res) => {
        if (!cancelled && res?.active && res?.session_id) {
          setActiveSessionId(res.session_id);
          if (res.sample_tag) setSampleId(res.sample_tag);
          setIsSampling(true);
        }
      })
      .catch(() => { /* ignore */ });
    return () => { cancelled = true; };
  }, [loadSessions, setSampleId, setActiveSessionId, setIsSampling]);

  async function toggleSampling() {
    const nextState = !isSampling;

    if (nextState) {
      const cleanCompound = String(compound || '').trim();
      if (!cleanCompound) {
        showToast(
          lang === 'TH' ? 'กรุณาระบุชื่อสารเคมีก่อนเริ่มเก็บตัวอย่าง' : 'Please enter or select a chemical compound first',
          true
        );
        return;
      }
      if (compoundNameProblem(cleanCompound) === 'quantity') {
        showToast(lang === 'TH' ? 'ชื่อสารห้ามมีปริมาตรหรือหน่วย (เช่น 0.2 ml) ให้ใส่ปริมาตรในช่อง "ปริมาตรสาร (ml)" แทน' : 'Keep quantities out of the compound name (e.g. 0.2 ml); use the "Liquid volume (ml)" field instead', true);
        return;
      }
      setTimerSeconds(0);
      const dose = buildDosePayload({ compound: cleanCompound, concentration, liquidMl, chamberL, tempC: currentTempC });
      const combinedNote = (note || '').trim() || undefined;
      try {
        const created = await apiClient.post('/api/training/sessions', {
          box_id: 'BOX-001',
          label: cleanCompound.toUpperCase(),
          sample_tag: normalizeSampleTag(sampleId) || undefined,
          note: combinedNote,
          target_ppm: dose.target_ppm,
          liquid_volume: dose.liquid_volume,
          volume_unit: dose.volume_unit,
          chamber_volume_l: dose.chamber_volume_l,
          operator: (operator || defaultOperatorName || '').trim() || undefined,
        });
        const createdId = created?.id ?? null;
        setActiveSessionId(createdId);
        setIsSampling(true);
        showToast(lang === 'TH' ? 'เริ่มกระบวนการบันทึกข้อมูลตัวอย่างแล้ว...' : 'Started data acquisition session...');
      } catch (err) {
        showToast(err.message || (lang === 'TH' ? 'เริ่มบันทึกข้อมูลไม่สำเร็จ' : 'Failed to start session'), true);
      }
    } else {
      try {
        if (activeSessionId) {
          await apiClient.patch(`/api/training/sessions/${activeSessionId}/end`, {});
        }
        setIsSampling(false);
        const finishedId = activeSessionId;
        setActiveSessionId(null);
        showToast(lang === 'TH' ? 'สิ้นสุดการเก็บตัวอย่างและบันทึกข้อมูลแล้ว ✓' : 'Acquisition stopped and sample saved ✓');
        if (finishedId) {
          await loadSessions();
        } else {
          const newSession = {
            id: sampleId,
            dbId: null,
            compound,
            compoundTh: compound,
            quality: 'OK',
            isSuspect: false,
            profile: 'P-Standard',
          };
          setPastSessions((prev) => [newSession, ...prev]);
        }
      } catch (err) {
        showToast(err.message || (lang === 'TH' ? 'หยุดบันทึกข้อมูลไม่สำเร็จ' : 'Failed to stop session'), true);
      }
    }
  }

  async function handleRelabel(id) {
    const target = pastSessions.find((s) => s.id === id);
    if (!target) return;
    const newCompound = prompt(lang === 'TH' ? 'ระบุชื่อสารเคมีใหม่:' : 'Enter new chemical compound:', target.compound);
    if (!newCompound || !newCompound.trim()) return;
    const trimmed = newCompound.trim().toUpperCase();
    try {
      if (target.dbId) {
        await apiClient.patch(`/api/training/sessions/${target.dbId}`, { label: trimmed });
      }
      setPastSessions((prev) =>
        prev.map((s) => (s.id === id ? { ...s, compound: trimmed, compoundTh: trimmed } : s))
      );
      showToast(lang === 'TH' ? 'อัปเดตป้ายชื่อตัวอย่างแล้ว ✓' : 'Sample relabeled successfully ✓');
    } catch (err) {
      showToast(err.message || (lang === 'TH' ? 'อัปเดตป้ายชื่อไม่สำเร็จ' : 'Failed to relabel session'), true);
    }
  }

  async function handleDelete(id) {
    const target = pastSessions.find((s) => s.id === id);
    const name = [id, lang === 'TH' ? target?.compoundTh : target?.compound].filter(Boolean).join(' · ');
    const confirmed = window.confirm(
      lang === 'TH'
        ? `ลบรอบเก็บข้อมูล ${name} ถาวรหรือไม่?\nกู้คืนไม่ได้ และค่าที่วัดไว้จะไม่ผูกกับรอบนี้อีก`
        : `Permanently delete session ${name}?\nThis cannot be undone, and its readings will no longer be linked to a session.`
    );
    if (!confirmed) return;
    try {
      if (target?.dbId) {
        await apiClient.delete(`/api/training/sessions/${target.dbId}`);
      }
      setPastSessions((prev) => prev.filter((s) => s.id !== id));
      showToast(lang === 'TH' ? 'ลบข้อมูลตัวอย่างแล้ว' : 'Sample deleted');
    } catch (err) {
      showToast(err.message || (lang === 'TH' ? 'ลบข้อมูลตัวอย่างไม่สำเร็จ' : 'Failed to delete session'), true);
    }
  }

  async function handleFlag(id) {
    const target = pastSessions.find((s) => s.id === id);
    if (!target) return;
    const nextSuspect = !target.isSuspect;
    try {
      if (target.dbId) {
        await apiClient.patch(`/api/training/sessions/${target.dbId}/flag`, {
          is_suspect: nextSuspect,
          quality_flag: nextSuspect ? 'SUSPECT' : 'OK',
        });
      }
      setPastSessions((prev) =>
        prev.map((s) =>
          s.id === id
            ? { ...s, quality: nextSuspect ? 'Suspect' : 'OK', isSuspect: nextSuspect }
            : s
        )
      );
      showToast(lang === 'TH' ? 'อัปเดตสถานะคุณภาพแล้ว ✓' : 'Sample quality flag updated ✓');
    } catch (err) {
      showToast(err.message || (lang === 'TH' ? 'อัปเดตสถานะคุณภาพไม่สำเร็จ' : 'Failed to update quality flag'), true);
    }
  }

  function handleExportCsv() {
    const csvContent =
      'data:text/csv;charset=utf-8,' +
      'Session_ID,Sample_Tag,Compound,Quality,Profile\n' +
      pastSessions
        .map((s) => `${s.id},"${String(s.tag || '').replace(/"/g, '""')}",${s.compound},${s.quality},${s.profile}`)
        .join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', 'past_acquisition_runs.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast(lang === 'TH' ? 'ส่งออกไฟล์ CSV สำเร็จแล้ว ✓' : 'Exported CSV successfully ✓');
  }

  return {
    handleDelete,
    handleExportCsv,
    handleFlag,
    handleRelabel,
    loadSessions,
    pastSessions,
    toggleSampling,
  };
}
