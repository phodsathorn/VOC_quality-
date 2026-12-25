import { evaluatePurgeReadiness } from '../../utils/purgeReadiness';
import { normalizeSampleTag } from '../../utils/sampleTag';
import { buildDosePayload, compoundNameProblem } from '../../utils/experimentDose';
import { useEffect, useRef, useState } from 'react';
import apiClient from '../../services/apiClient';

// 1-click 4-stage auto test (baseline -> push-pull exposure -> static hold -> smart purge).
// Extracted from pages/DataCollection.jsx (2026-12-20); logic unchanged.
export default function useAutoTestProtocol(ctx) {
  const {
    activeSessionId,
    compound,
    chamberL,
    concentration,
    currentTempC,
    defaultOperatorName,
    handleCaptureBaseline,
    handleResetPeaks,
    handleSetFans,
    isSampling,
    lang,
    liquidMl,
    liveTelemetryRef,
    loadSessions,
    note,
    operator,
    sampleId,
    setActiveSessionId,
    setIsSampling,
    setTimerSeconds,
    showToast,
  } = ctx;

  // ─── Automated 4-Stage VOC Test Protocol State ───
  const [autoPreset, setAutoPreset] = useState('quick');

  // 'quick' (3 min) | 'standard' (10 min)
  const [autoDurations, setAutoDurations] = useState({ s1: 20, s2: 60, s3: 60, s4: 40 });

  const [smartPurge, setSmartPurge] = useState(true);

  // Closed-loop purge back to pre-run baseline
  const [smartPurgeTargetPct, setSmartPurgeTargetPct] = useState(85);

  const [smartPurgeMaxSec, setSmartPurgeMaxSec] = useState(360);

  const [requireAiClean, setRequireAiClean] = useState(false);

  // Optional AI Clean Air >= 80% confirmation
  const [showAutoConfig, setShowAutoConfig] = useState(false);

  const [autoTest, setAutoTest] = useState(null);

  // { stageIdx: 0..3, remaining: number, total: number, label: string, purgeStatus?: object }
  const autoAbortRef = useRef(false);

  const autoSkipPurgeRef = useRef(false);

  const autoSessionIdRef = useRef(null);

  // Cancel any running auto-protocol if component unmounts
  useEffect(() => {
    return () => {
      autoAbortRef.current = true;
    };
  }, []);

  function selectAutoPreset(presetKey) {
    setAutoPreset(presetKey);
    if (presetKey === 'standard') {
      setAutoDurations({ s1: 60, s2: 180, s3: 180, s4: 180 });
    } else {
      setAutoDurations({ s1: 20, s2: 60, s3: 60, s4: 40 });
    }
  }

  async function setExperimentAlertMute(muted, durationSec = 1200, reason = 'Auto-Test Protocol') {
    try {
      await apiClient.post('/api/experiment/alert-mute', {
        box_id: 'BOX-001',
        muted,
        duration_sec: durationSec,
        reason,
      });
    } catch {
      // Best-effort: backend also auto-mutes during active training sessions
    }
  }

  async function abortAutoProtocol() {
    autoAbortRef.current = true;
    autoSkipPurgeRef.current = false;
    const openSid = autoSessionIdRef.current || activeSessionId;
    autoSessionIdRef.current = null;
    setAutoTest(null);
    if (openSid) {
      try {
        await apiClient.patch(`/api/training/sessions/${openSid}/end`, {});
      } catch { /* ignore */ }
      setActiveSessionId(null);
      setIsSampling(false);
      await loadSessions();
    }
    await handleSetFans(false, false, 'STAGE1_BASELINE_OFF');
    await setExperimentAlertMute(false, 0, 'Auto-Test Aborted');
    showToast(
      lang === 'TH'
        ? 'ยกเลิกการทดสอบอัตโนมัติ ปิดบันทึก ปิดพัดลม และคืนระบบแจ้งเตือนแล้ว'
        : 'Auto-test aborted, recording stopped, fans OFF, alerts restored',
      true
    );
  }

  async function startAutoProtocol() {
    const cleanCompound = String(compound || '').trim();
    if (!cleanCompound) {
      showToast(
        lang === 'TH' ? 'กรุณาระบุชื่อสารเคมีก่อนเริ่มทดสอบอัตโนมัติ' : 'Please enter or select a chemical compound first',
        true
      );
      return;
    }
    if (compoundNameProblem(cleanCompound) === 'quantity') {
      showToast(lang === 'TH' ? 'ชื่อสารห้ามมีปริมาตรหรือหน่วย (เช่น 0.2 ml) ให้ใส่ปริมาตรในช่อง "ปริมาตรสาร (ml)" แทน' : 'Keep quantities out of the compound name (e.g. 0.2 ml); use the "Liquid volume (ml)" field instead', true);
      return;
    }
    if (isSampling || autoTest) return;

    autoAbortRef.current = false;
    autoSkipPurgeRef.current = false;
    autoSessionIdRef.current = null;

    const stages = [
      {
        idx: 0,
        sec: Math.max(5, Number(autoDurations.s1) || 20),
        titleTh: '1. วัดอากาศสะอาดก่อนเริ่ม (Baseline เป้าหมายของรอบนี้)',
        titleEn: '1. Pre-Run Clean-Air Baseline (Target for Purge)',
      },
      {
        idx: 1,
        sec: Math.max(5, Number(autoDurations.s2) || 60),
        titleTh: '2. ดูดสารเข้า Chamber 2 + บันทึกค่า (เปิดพัดลมดูดเข้า)',
        titleEn: '2. Exposure + Recording (Intake ON)',
      },
      {
        idx: 2,
        sec: Math.max(5, Number(autoDurations.s3) || 60),
        titleTh: '3. แช่สารให้นิ่ง + บันทึกค่า (ปิดพัดลมทั้งหมด)',
        titleEn: '3. Static Equilibrium Hold + Recording (All Fans OFF)',
      },
      {
        idx: 3,
        sec: smartPurge ? Math.max(30, Number(smartPurgeMaxSec) || 360) : Math.max(5, Number(autoDurations.s4) || 40),
        titleTh: smartPurge
          ? `4. ระบายอากาศอัตโนมัติจนสะอาด ≥ ${smartPurgeTargetPct}% เทียบอากาศก่อนเริ่ม`
          : '4. ระบายอากาศทิ้ง 100% (เปิดพัดลมทั้ง 2 ตัว)',
        titleEn: smartPurge
          ? `4. Smart Purge until Clean ≥ ${smartPurgeTargetPct}% vs Pre-Run Baseline`
          : '4. Purge Exhaust 100% (Both Fans ON)',
      },
    ];

    const waitStage = async (stage) => {
      for (let rem = stage.sec; rem > 0; rem -= 1) {
        if (autoAbortRef.current) return false;
        setAutoTest({
          stageIdx: stage.idx,
          remaining: rem,
          total: stage.sec,
          label: lang === 'TH' ? stage.titleTh : stage.titleEn,
        });
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      return !autoAbortRef.current;
    };

    try {
      // Mute all Alerts / LINE OA / Email for the entire experiment + smart purge window
      const totalMuteBudget = Math.max(
        600,
        stages[0].sec + stages[1].sec + stages[2].sec + stages[3].sec + 120
      );
      await setExperimentAlertMute(true, totalMuteBudget, `Auto-Test: ${cleanCompound}`);

      // Stage 1: Baseline (All OFF) -> Reset peaks -> Capture Pre-Run Clean Air R0 as Purge Target
      await handleSetFans(false, false, 'STAGE1_BASELINE_OFF');
      handleResetPeaks();
      if (!(await waitStage(stages[0]))) return;
      // Only readings from this stage (fans off): a short stage has few of them.
      const preRunBaseline = handleCaptureBaseline({ windowSec: stages[0].sec, minFrames: 1 });
      if (!preRunBaseline) {
        throw new Error(
          lang === 'TH'
            ? 'หยุดการทดสอบ: บันทึก R0 ไม่ได้ เพราะกล่องออฟไลน์หรือไม่มีค่าจากเซนเซอร์'
            : 'Test stopped: R0 could not be captured because the box is offline or sends no reading'
        );
      }

      // Stage 2: Exposure (Chamber 2 Intake Fan ON) + Start DB Recording Session
      await handleSetFans(false, true, 'STAGE2_EXPOSURE_PUSH_PULL');
      const dose = buildDosePayload({ compound: cleanCompound, concentration, liquidMl, chamberL, tempC: currentTempC });
      const combinedNote = `[AUTO-4STAGE] ${(note || '').trim()}`.trim();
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
      autoSessionIdRef.current = createdId;
      setActiveSessionId(createdId);
      setTimerSeconds(0);
      setIsSampling(true);

      if (!(await waitStage(stages[1]))) return;

      // Stage 3: Static Equilibrium Hold (All Fans OFF) — vapor settles steadily on MOS heaters while recording continues
      await handleSetFans(false, false, 'STAGE3_STATIC_HOLD_OFF');
      if (!(await waitStage(stages[2]))) return;

      // Stage 4: Stop DB Recording FIRST (keep dataset pure!), then Purge Exhaust (both fans ON)
      if (autoSessionIdRef.current) {
        await apiClient.patch(`/api/training/sessions/${autoSessionIdRef.current}/end`, {});
        autoSessionIdRef.current = null;
      }
      setActiveSessionId(null);
      setIsSampling(false);
      await loadSessions();

      await handleSetFans(true, true, 'STAGE4_PURGE_ALL');
      let purgeResult = { reachedClean: true, cleanlinessPct: 100, elapsedSec: stages[3].sec };

      if (smartPurge) {
        const minFlushSec = 15;
        const holdCleanSec = 10;
        const maxSec = stages[3].sec;
        let consecutiveClean = 0;
        let reachedClean = false;
        let lastEval = evaluatePurgeReadiness(liveTelemetryRef.current, preRunBaseline, {
          targetCleanPct: smartPurgeTargetPct,
          requireAiClean,
          aiMinConfidence: 80,
        });

        for (let elapsed = 0; elapsed < maxSec; elapsed += 1) {
          if (autoAbortRef.current) return;
          if (autoSkipPurgeRef.current) {
            reachedClean = lastEval.isReady;
            break;
          }
          lastEval = evaluatePurgeReadiness(liveTelemetryRef.current, preRunBaseline, {
            targetCleanPct: smartPurgeTargetPct,
            requireAiClean,
            aiMinConfidence: 80,
          });
          if (elapsed >= minFlushSec && lastEval.isReady) {
            consecutiveClean += 1;
          } else {
            consecutiveClean = 0;
          }
          setAutoTest({
            stageIdx: 3,
            remaining: maxSec - elapsed,
            total: maxSec,
            label: lang === 'TH' ? stages[3].titleTh : stages[3].titleEn,
            purgeStatus: {
              ...lastEval,
              elapsedSec: elapsed,
              targetPct: smartPurgeTargetPct,
              consecutiveClean,
              holdCleanSec,
            },
          });
          if (consecutiveClean >= holdCleanSec) {
            reachedClean = true;
            purgeResult = { reachedClean: true, cleanlinessPct: lastEval.cleanlinessPct, elapsedSec: elapsed };
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        if (!reachedClean) {
          purgeResult = { reachedClean: false, cleanlinessPct: lastEval.cleanlinessPct, elapsedSec: maxSec };
        }
      } else if (!(await waitStage(stages[3]))) {
        return;
      }

      // Finish: All Fans OFF cleanly + restore live Alerts / LINE OA / Email
      await handleSetFans(false, false, 'STAGE1_BASELINE_OFF');
      await setExperimentAlertMute(false, 0, 'Auto-Test Completed');
      setAutoTest(null);
      if (smartPurge && !purgeResult.reachedClean) {
        showToast(
          lang === 'TH'
            ? `⚠️ บันทึก "${cleanCompound}" เสร็จแล้ว แต่ครบเวลาระบายสูงสุด (${purgeResult.cleanlinessPct}% / เป้า ${smartPurgeTargetPct}%) — แนะนำเปิดฝาช่วยระบายก่อนเริ่มรอบถัดไป`
            : `⚠️ "${cleanCompound}" saved, but max purge time reached (${purgeResult.cleanlinessPct}% / target ${smartPurgeTargetPct}%) — open lid to vent before next run`,
          true
        );
      } else {
        showToast(
          lang === 'TH'
            ? `✅ ทดสอบสาร "${cleanCompound}" เสร็จสมบูรณ์! ห้องเซนเซอร์สะอาด ${purgeResult.cleanlinessPct}% พร้อมเริ่มรอบถัดไป และคืนระบบแจ้งเตือนแล้ว`
            : `✅ "${cleanCompound}" complete! Chamber ${purgeResult.cleanlinessPct}% clean — ready for next run (alerts restored).`
        );
      }
    } catch (err) {
      if (autoSessionIdRef.current) {
        try {
          await apiClient.patch(`/api/training/sessions/${autoSessionIdRef.current}/end`, {});
        } catch { /* ignore */ }
        autoSessionIdRef.current = null;
      }
      setActiveSessionId(null);
      setIsSampling(false);
      setAutoTest(null);
      await handleSetFans(false, false, 'STAGE1_BASELINE_OFF');
      await setExperimentAlertMute(false, 0, 'Auto-Test Error');
      showToast(
        err?.message || (lang === 'TH' ? 'เกิดข้อผิดพลาดระหว่างทดสอบอัตโนมัติ' : 'Auto-test protocol failed'),
        true
      );
    }
  }

  return {
    abortAutoProtocol,
    autoDurations,
    autoPreset,
    autoSkipPurgeRef,
    autoTest,
    requireAiClean,
    selectAutoPreset,
    setAutoDurations,
    setAutoPreset,
    setRequireAiClean,
    setShowAutoConfig,
    setSmartPurge,
    setSmartPurgeMaxSec,
    setSmartPurgeTargetPct,
    showAutoConfig,
    smartPurge,
    smartPurgeMaxSec,
    smartPurgeTargetPct,
    startAutoProtocol,
  };
}
