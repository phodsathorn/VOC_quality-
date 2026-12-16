import { useState, useEffect } from 'react';
import {
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Cpu,
  Cloud,
  Download,
  ChevronDown,
  ChevronUp,
  Trophy,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import apiClient from '../services/apiClient';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

const STAGE_ORDER = ['cleaning', 'features', 'benchmarking', 'completed'];

function getStageIndex(stage) {
  if (stage === 'queued') return 0;
  const idx = STAGE_ORDER.indexOf(stage);
  return idx >= 0 ? idx : 0;
}

export default function ModelTrainingCard({ onToast }) {
  const { user } = useAuth();
  const { t } = useLanguage();

  const role = String(user?.role || '').toLowerCase();
  const canTrain = role === 'admin' || role === 'engineer';

  const [modelStatus, setModelStatus] = useState(null);
  const [jobId, setJobId] = useState(null);
  const [job, setJob] = useState(null);
  const [isStarting, setIsStarting] = useState(false);
  const [isActivating, setIsActivating] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [showCompareTable, setShowCompareTable] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .get('/api/model/status')
      .then((data) => {
        if (!cancelled) setModelStatus(data);
      })
      .catch(() => {
        // Non-blocking status lookup on mount
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const jobStatus = job?.status;
  const isRunning =
    isStarting ||
    (jobStatus === 'queued' || jobStatus === 'running');

  // Poll job progress every 1.2s while queued/running
  useEffect(() => {
    if (!jobId) return undefined;
    if (jobStatus === 'completed' || jobStatus === 'failed') {
      return undefined;
    }

    let cancelled = false;
    const poll = async () => {
      try {
        const res = await apiClient.get(`/api/model/train/${jobId}`);
        if (cancelled) return;
        setJob(res);
        if (res.status === 'failed') {
          setErrorMsg(res.error || t('mlTrainFailed', 'Training failed'));
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err.message || t('mlTrainFailed', 'Training failed'));
          setJob((prev) => (prev ? { ...prev, status: 'failed' } : null));
        }
      }
    };

    const timer = setInterval(poll, 1200);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [jobId, jobStatus, t]);

  async function handleStartTraining() {
    if (!canTrain || isRunning) return;
    setErrorMsg(null);
    setShowCompareTable(false);
    setIsStarting(true);
    try {
      const started = await apiClient.post('/api/model/train', {});
      setJobId(started.job_id);
      setJob({
        job_id: started.job_id,
        status: started.status || 'queued',
        stage: started.stage || 'queued',
        progress: started.progress ?? 5,
        models: [],
        activated: false,
      });
    } catch (err) {
      const msg = err.message || t('mlTrainFailed', 'Training failed');
      setErrorMsg(msg);
      if (onToast) onToast(msg, true);
    } finally {
      setIsStarting(false);
    }
  }

  async function handleActivateCloud() {
    if (!canTrain || !job?.job_id || job.status !== 'completed' || isActivating) return;
    setErrorMsg(null);
    setIsActivating(true);
    try {
      const res = await apiClient.post(`/api/model/train/${job.job_id}/activate`, {});
      setJob((prev) => (prev ? { ...prev, activated: true } : prev));
      setModelStatus((prev) => ({
        ...(prev || {}),
        loaded: Boolean(res?.loaded),
        meta: res?.meta || prev?.meta || {},
      }));
      if (onToast) onToast(t('mlActivateSuccess', 'Winning model activated on Cloud'));
    } catch (err) {
      const msg = err.message || t('mlTrainFailed', 'Training failed');
      setErrorMsg(msg);
      if (onToast) onToast(msg, true);
    } finally {
      setIsActivating(false);
    }
  }

  async function handleDownloadEdgeHeader() {
    if (!canTrain || !job?.job_id || job.status !== 'completed' || isDownloading) return;
    setErrorMsg(null);
    setIsDownloading(true);
    try {
      const headerText = await apiClient.get(`/api/model/train/${job.job_id}/edge-header`);
      const blob = new Blob([String(headerText)], { type: 'text/x-chdr;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'voc_edge_model.h';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      if (onToast) onToast(t('mlEdgeDownloadSuccess', 'Downloaded voc_edge_model.h for ESP32'));
    } catch (err) {
      const msg = err.message || t('mlTrainFailed', 'Training failed');
      setErrorMsg(msg);
      if (onToast) onToast(msg, true);
    } finally {
      setIsDownloading(false);
    }
  }

  const activeMeta = modelStatus?.meta || {};
  const activeModelBadge = modelStatus?.loaded
    ? activeMeta.model_name
      ? `${activeMeta.model_name}${activeMeta.macro_f1 != null ? ` · F1 ${activeMeta.macro_f1}%` : ''}`
      : modelStatus.artifact || 'voc_model.pkl'
    : t('mlNoActiveModel', 'No active model (Mock mode)');

  const steps = [
    { key: 'cleaning', label: t('mlStepClean', 'Clean Data') },
    { key: 'features', label: t('mlStepFeatures', 'Physics Features') },
    { key: 'benchmarking', label: t('mlStepBenchmark', '4-Model Benchmark') },
    { key: 'completed', label: t('mlStepExport', 'Export Ready') },
  ];
  const currentStageIdx = getStageIndex(job?.stage || 'queued');

  const cleaning = job?.cleaning_summary;
  const droppedTotal =
    cleaning != null
      ? Number(cleaning.dropped_invalid ?? 0) + Number(cleaning.dropped_transition_edges ?? 0)
      : 0;
  const classCount = cleaning?.classes ? Object.keys(cleaning.classes).length : 0;
  const edgeKb =
    job?.edge_summary?.flash_bytes != null
      ? (job.edge_summary.flash_bytes / 1024).toFixed(2)
      : null;

  return (
    <section className="rounded-3xl border border-[#eaedff] bg-white p-6 shadow-xs flex flex-col gap-5">
      {/* Header Row */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#e2e7ff] text-[#004ac6] flex items-center justify-center shrink-0">
            <Sparkles size={20} />
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[16px] font-semibold text-[#131b2e] tracking-tight">
                {t('mlTrainingTitle', 'AI Model Training & Benchmark')}
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                  modelStatus?.loaded
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-[#f2f3ff] text-[#505f76] border-[#eaedff]'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    modelStatus?.loaded ? 'bg-emerald-500' : 'bg-[#737686]'
                  }`}
                />
                <span>
                  {t('mlActiveCloudModel', 'Active Cloud Model')}: {activeModelBadge}
                </span>
              </span>
            </div>
            <p className="text-[12px] text-[#505f76]">
              {t(
                'mlTrainingSubtitle',
                'Auto-clean sensor data, evaluate 4 models, deploy to Cloud or export for ESP32'
              )}
            </p>
          </div>
        </div>

        {/* Single Primary CTA */}
        <div className="flex flex-col items-start md:items-end gap-1.5 shrink-0">
          <button
            type="button"
            disabled={!canTrain || isRunning}
            onClick={() => handleStartTraining()}
            className={`px-5 py-2.5 rounded-2xl text-[13px] font-semibold flex items-center gap-2 transition-all shadow-xs ${
              !canTrain || isRunning
                ? 'bg-[#e2e7ff] text-[#505f76] cursor-not-allowed'
                : 'bg-[#004ac6] text-white hover:bg-[#003ea8] cursor-pointer active:scale-[0.99]'
            }`}
          >
            {isRunning ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
            <span>
              {isRunning
                ? t('mlTrainingRunning', 'Training in progress...')
                : t('mlTrainCta', 'Clean Data & Train Models')}
            </span>
          </button>
          {!canTrain && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[#505f76]">
              <ShieldAlert size={12} />
              <span>
                {t(
                  'mlRoleRequiredHint',
                  'Requires Admin or Engineer role to train and deploy models'
                )}
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Inline Error Banner */}
      {errorMsg && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 flex items-start gap-2.5 text-[13px] text-rose-800"
        >
          <AlertTriangle size={16} className="text-rose-600 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Live Progress Stepper (shown while running) */}
      {isRunning && (
        <div className="rounded-2xl border border-[#eaedff] bg-[#f8f9ff] p-4 flex flex-col gap-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {steps.map((step, idx) => {
              const done = idx < currentStageIdx;
              const active = idx === currentStageIdx;
              return (
                <div
                  key={step.key}
                  className={`flex items-center gap-2 text-[12px] font-medium ${
                    active
                      ? 'text-[#004ac6] font-semibold'
                      : done
                      ? 'text-[#131b2e]'
                      : 'text-[#737686]'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${
                      done
                        ? 'bg-emerald-100 text-emerald-700'
                        : active
                        ? 'bg-[#004ac6] text-white'
                        : 'bg-[#eaedff] text-[#505f76]'
                    }`}
                  >
                    {done ? '✓' : idx + 1}
                  </span>
                  <span className="truncate">{step.label}</span>
                </div>
              );
            })}
          </div>
          <div className="w-full h-1.5 bg-[#eaedff] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#004ac6] transition-all duration-300"
              style={{ width: `${Math.max(5, Math.min(100, Number(job?.progress ?? 10)))}%` }}
            />
          </div>
        </div>
      )}

      {/* Completed Results View */}
      {job?.status === 'completed' && (
        <div className="flex flex-col gap-4">
          {/* Compact Cleaning Summary Pills */}
          {cleaning && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-1 rounded-full bg-[#f2f3ff] text-[#131b2e] text-[12px] font-medium">
                <span className="text-[#505f76]">{t('mlSummaryRawClean', 'Raw → Clean')}: </span>
                <span className="font-mono font-semibold">
                  {cleaning.raw_rows} → {cleaning.clean_rows}
                </span>
              </span>
              <span className="px-3 py-1 rounded-full bg-[#f2f3ff] text-[#131b2e] text-[12px] font-medium">
                <span className="text-[#505f76]">{t('mlSummaryDropped', 'Dropped')}: </span>
                <span className="font-mono font-semibold">{droppedTotal}</span>
              </span>
              <span className="px-3 py-1 rounded-full bg-[#f2f3ff] text-[#131b2e] text-[12px] font-medium">
                <span className="text-[#505f76]">{t('mlSummarySessions', 'Sessions')}: </span>
                <span className="font-mono font-semibold">{cleaning.sessions_used}</span>
              </span>
              <span className="px-3 py-1 rounded-full bg-[#f2f3ff] text-[#131b2e] text-[12px] font-medium">
                <span className="text-[#505f76]">{t('mlSummaryClasses', 'Classes')}: </span>
                <span className="font-mono font-semibold">{classCount}</span>
              </span>
            </div>
          )}

          {/* Winner Highlight Card + Edge ESP32 Comparison */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 rounded-2xl border border-[#dbe1ff] bg-[#f8f9ff] p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#e2e7ff] text-[#004ac6] text-[11px] font-semibold">
                    <Trophy size={12} />
                    <span>{t('mlWinnerBadge', 'Best Cloud Model')}</span>
                  </span>
                  <h3 className="text-[18px] font-semibold text-[#131b2e] mt-1.5">
                    {job.winner?.name}
                  </h3>
                </div>
                <span className="text-[11px] font-mono text-[#505f76] bg-white px-2.5 py-1 rounded-xl border border-[#eaedff]">
                  {t('mlCvMethod', 'Validation')}: {job.cv_strategy}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-white border border-[#eaedff] p-3">
                  <div className="text-[11px] text-[#505f76] font-medium">
                    {t('mlMacroF1', 'Macro-F1')}
                  </div>
                  <div className="text-[22px] font-semibold text-[#004ac6] font-mono tabular-nums">
                    {job.winner?.macro_f1}%
                  </div>
                </div>
                <div className="rounded-xl bg-white border border-[#eaedff] p-3">
                  <div className="text-[11px] text-[#505f76] font-medium">
                    {t('mlAccuracy', 'Accuracy')}
                  </div>
                  <div className="text-[22px] font-semibold text-[#131b2e] font-mono tabular-nums">
                    {job.winner?.accuracy}%
                  </div>
                </div>
              </div>
            </div>

            {/* Compact Edge ESP32 Comparison & Actions */}
            <div className="lg:col-span-5 rounded-2xl border border-[#eaedff] bg-white p-5 flex flex-col justify-between gap-4">
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#131b2e]">
                    <Cpu size={15} className="text-[#004ac6]" />
                    <span>{t('mlEdgeComparison', 'Edge ESP32 (C99)')}</span>
                  </span>
                  {edgeKb && (
                    <span className="text-[11px] font-mono text-[#505f76]">
                      {t('mlFlashFootprint', 'Flash')}: {edgeKb} KB
                    </span>
                  )}
                </div>
                <div className="flex items-baseline gap-4 text-[13px] font-mono">
                  <span className="text-[#131b2e]">
                    F1: <strong>{job.edge_summary?.macro_f1}%</strong>
                  </span>
                  <span className="text-[#505f76]">
                    Acc: <strong>{job.edge_summary?.accuracy}%</strong>
                  </span>
                </div>
              </div>

              {/* 2 Action Buttons */}
              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  disabled={!canTrain || isActivating || job.activated}
                  onClick={() => handleActivateCloud()}
                  className={`flex-1 py-2.5 px-4 rounded-2xl text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-all ${
                    job.activated
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                      : !canTrain || isActivating
                      ? 'bg-[#e2e7ff] text-[#505f76] cursor-not-allowed'
                      : 'bg-[#004ac6] text-white hover:bg-[#003ea8] cursor-pointer shadow-xs'
                  }`}
                >
                  {job.activated ? (
                    <CheckCircle2 size={15} />
                  ) : isActivating ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <Cloud size={15} />
                  )}
                  <span>
                    {job.activated
                      ? t('mlActivatedCloud', 'Activated on Cloud')
                      : isActivating
                      ? t('mlActivating', 'Activating...')
                      : t('mlActivateCloud', 'Activate on Cloud')}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!canTrain || isDownloading}
                  onClick={() => handleDownloadEdgeHeader()}
                  className={`flex-1 py-2.5 px-4 rounded-2xl text-[12px] font-semibold flex items-center justify-center gap-1.5 border transition-all ${
                    !canTrain || isDownloading
                      ? 'bg-[#f8f9ff] text-[#737686] border-[#eaedff] cursor-not-allowed'
                      : 'bg-white text-[#131b2e] border-[#c3c6d7] hover:bg-[#f2f3ff] cursor-pointer'
                  }`}
                >
                  {isDownloading ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                  <span>
                    {isDownloading
                      ? t('mlDownloadingEdge', 'Downloading...')
                      : t('mlDownloadEdge', 'Download ESP32 (.h)')}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Expandable 4-Model Benchmark Table (collapsed by default) */}
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => setShowCompareTable((prev) => !prev)}
              className="self-start inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#004ac6] hover:underline cursor-pointer"
            >
              {showCompareTable ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              <span>
                {showCompareTable
                  ? t('mlHideModels', 'Hide Model Comparison')
                  : t('mlCompareModels', 'Compare All 4 Models')}
              </span>
            </button>

            {showCompareTable && Array.isArray(job.models) && job.models.length > 0 && (
              <div className="overflow-x-auto rounded-2xl border border-[#eaedff]">
                <table className="w-full text-left text-[12px] border-collapse">
                  <thead className="bg-[#f2f3ff] text-[#505f76] font-semibold text-[11px]">
                    <tr>
                      <th className="py-2.5 px-4">{t('mlColModel', 'Model')}</th>
                      <th className="py-2.5 px-3">{t('mlMacroF1', 'Macro-F1')}</th>
                      <th className="py-2.5 px-3">{t('mlAccuracy', 'Accuracy')}</th>
                      <th className="py-2.5 px-3">{t('mlColTime', 'Time (ms)')}</th>
                      <th className="py-2.5 px-3">{t('mlColTarget', 'Target')}</th>
                      <th className="py-2.5 px-4 text-right">{t('mlColWinner', 'Winner')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eaedff] text-[#131b2e]">
                    {job.models.map((m) => (
                      <tr
                        key={m.key}
                        className={m.is_winner ? 'bg-[#f8f9ff]' : 'hover:bg-[#f8f9ff]/60'}
                      >
                        <td className="py-2.5 px-4 font-semibold">{m.name}</td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-[#004ac6]">
                          {m.macro_f1}%
                        </td>
                        <td className="py-2.5 px-3 font-mono">{m.accuracy}%</td>
                        <td className="py-2.5 px-3 font-mono text-[#505f76]">{m.train_time_ms}</td>
                        <td className="py-2.5 px-3">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-medium bg-[#f2f3ff] text-[#505f76]">
                            {m.target}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          {m.is_winner ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                              <Trophy size={11} />
                              <span>{t('mlColWinner', 'Winner')}</span>
                            </span>
                          ) : (
                            <span className="text-[#737686]">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
