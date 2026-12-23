import { useState, useEffect, useMemo } from 'react';
import {
  Download, FileText, ArrowRight, ArrowLeft, Calendar, X,
  Clock, Check, ChevronLeft, ChevronRight, Info, AlertCircle, Database
} from 'lucide-react';
import { API } from '../config';
import apiClient from '../services/apiClient';
import { useLanguage } from '../context/LanguageContext';
import { useSettings } from '../context/SettingsContext';

export default function History() {
  const { isThai } = useLanguage();
  const { thresholds } = useSettings();
  const tvocWarnThreshold = Number(thresholds?.tvoc?.warn ?? 200);
  const [activeRange, setActiveRange] = useState('7d');
  const [isFullTable, setIsFullTable] = useState(false);
  const [isCustomPopoverOpen, setIsCustomPopoverOpen] = useState(false);
  const [isExportPopoverOpen, setIsExportPopoverOpen] = useState(false);
  const [showThreshold, setShowThreshold] = useState(true);
  const [intervalOption, setIntervalOption] = useState('1 hour');
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return d.toISOString().slice(0, 10);
  });
  const [customTo, setCustomTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedMetrics, setSelectedMetrics] = useState({
    tvoc: true,
    pm25: true,
    eco2: false,
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [toastMsg, setToastMsg] = useState(null);
  const [toastError, setToastError] = useState(false);

  const [trendRows, setTrendRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(null);
  const [exportingType, setExportingType] = useState(null);

  function showToast(msg, isErr = false) {
    setToastError(isErr);
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  }

  useEffect(() => {
    let active = true;
    async function loadTrends() {
      setLoading(true);
      setFetchError(null);
      let resolution = 'hourly';
      let limit = 24;
      const todayStr = new Date().toISOString().slice(0, 10);
      let dateFrom = todayStr;
      let dateTo = todayStr;
      if (activeRange === 'today') {
        resolution = 'hourly';
        limit = 24;
      } else if (activeRange === '7d') {
        resolution = intervalOption === '1 day' ? 'daily' : 'hourly';
        limit = resolution === 'daily' ? 7 : 168;
        const d = new Date();
        d.setDate(d.getDate() - 7);
        dateFrom = d.toISOString().slice(0, 10);
      } else if (activeRange === '30d') {
        resolution = 'daily';
        limit = 30;
        const d = new Date();
        d.setDate(d.getDate() - 30);
        dateFrom = d.toISOString().slice(0, 10);
      } else {
        resolution = intervalOption === '1 day' ? 'daily' : 'hourly';
        limit = resolution === 'daily' ? 30 : 168;
        dateFrom = customFrom;
        dateTo = customTo;
      }

      try {
        const data = await apiClient.get('/api/readings/trends', {
          params: {
            box_id: 'BOX-001',
            resolution,
            limit,
            ...(dateFrom ? { date_from: dateFrom } : {}),
            ...(dateTo ? { date_to: dateTo } : {}),
          },
        });
        if (!active) return;
        const arr = Array.isArray(data) ? data : [];
        setTrendRows(arr);
        setCurrentPage(1);
      } catch (err) {
        if (!active) return;
        setFetchError(err.message || 'Failed to load telemetry trends');
        setTrendRows([]);
      } finally {
        if (active) setLoading(false);
      }
    }
    loadTrends();
    return () => {
      active = false;
    };
  }, [activeRange, intervalOption, customFrom, customTo]);

  const dataPoints = useMemo(() => {
    return trendRows.map((r) => {
      const tvocAvg = Number(r.tvoc_avg ?? 0);
      const tvocMin = Number(r.tvoc_min ?? tvocAvg);
      const tvocMax = Number(r.tvoc_max ?? tvocAvg);
      const pm25Val = Number(r.pm25_max ?? r.pm25_avg ?? 0);
      const eco2Val = Number(r.eco2_avg ?? 0);
      const isWarning = Boolean(r.is_warning);
      const rawP95 = r.p95 ?? r.tvoc_p95;
      const samples = Number(r.sample_count ?? 0);
      return {
        timestamp: r.timestamp || '—',
        tvocAvg,
        tvocMin,
        tvocMax,
        pm25Val,
        eco2Val,
        min: `${tvocMin.toFixed(1)} ppb`,
        max: `${tvocMax.toFixed(1)} ppb`,
        avg: `${tvocAvg.toFixed(1)} ppb`,
        pm25: `${pm25Val.toFixed(1)} µg/m³`,
        eco2: `${Math.round(eco2Val)} ppm`,
        level: isWarning ? 'Warning' : 'Normal',
        levelTh: isWarning ? 'เฝ้าระวัง' : 'ปกติ',
        levelColor: isWarning
          ? 'bg-amber-50 text-amber-800 border border-amber-200/80'
          : 'bg-emerald-50 text-emerald-700 border border-emerald-200/80',
        dot: isWarning ? 'bg-amber-500' : 'bg-emerald-500',
        p95: rawP95 != null ? `${Number(rawP95).toFixed(1)} ppb` : '—',
        samples: samples.toLocaleString(),
        isWarning,
      };
    });
  }, [trendRows]);

  const pageSize = isFullTable ? 10 : 5;
  const totalPages = Math.max(1, Math.ceil(dataPoints.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return dataPoints.slice(start, start + pageSize);
  }, [dataPoints, safePage, pageSize]);

  async function handleBackendExport(format) {
    setIsExportPopoverOpen(false);
    setExportingType(format);
    try {
      const token = localStorage.getItem('voc_auth_token') || '';
      const params = new URLSearchParams({ box_id: 'BOX-001' });
      const fmtIso = (d) => d.toISOString().slice(0, 10);
      const today = new Date();
      if (activeRange === 'custom' && customFrom && customTo) {
        params.set('date_from', customFrom);
        params.set('date_to', customTo);
      } else if (activeRange === 'today') {
        params.set('date_from', fmtIso(today));
        params.set('date_to', fmtIso(today));
      } else if (activeRange === '7d' || activeRange === '30d') {
        const days = activeRange === '7d' ? 6 : 29;
        const from = new Date(today);
        from.setDate(from.getDate() - days);
        params.set('date_from', fmtIso(from));
        params.set('date_to', fmtIso(today));
      }
      const endpoint = format === 'pdf' ? '/api/export/pdf' : '/api/export/csv';
      const res = await fetch(`${API}${endpoint}?${params.toString()}`, {
        method: 'GET',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('voc:auth-expired'));
      }
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        const detail = Array.isArray(errData.detail)
          ? errData.detail.map((d) => d?.msg || JSON.stringify(d)).join(', ')
          : errData.detail;
        throw new Error(detail || `Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const contentType = res.headers.get('content-type') || '';
      const ext = format === 'pdf' ? (contentType.includes('html') ? 'html' : 'pdf') : 'csv';
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `voc_telemetry_${activeRange}.${ext}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
      showToast(
        format === 'pdf'
          ? (isThai ? `ส่งออกรายงาน ${ext.toUpperCase()} สำเร็จ ✓` : `Exported ${ext.toUpperCase()} Compliance Report ✓`)
          : (isThai ? 'ส่งออกไฟล์ CSV สำเร็จ ✓' : 'Exported CSV file ✓')
      );
    } catch (err) {
      showToast(err.message || (isThai ? 'ส่งออกไฟล์ไม่สำเร็จ' : 'Export failed'), true);
    } finally {
      setExportingType(null);
    }
  }

  function handleSelectRange(mode) {
    setActiveRange(mode);
    setCurrentPage(1);
    if (mode === 'custom') {
      setIsCustomPopoverOpen(true);
    } else {
      setIsCustomPopoverOpen(false);
    }
  }

  const selectedMetricsCount = Object.values(selectedMetrics).filter(Boolean).length;

  // Build SVG polylines dynamically from real trend rows & selectedMetrics
  const chartData = useMemo(() => {
    if (dataPoints.length === 0) return null;
    const width = 700; // x from 50 to 750
    const height = 150; // y from 20 to 170
    const xStart = 50;
    const yBottom = 170;

    const allVals = [];
    dataPoints.forEach((d) => {
      if (selectedMetrics.tvoc) allVals.push(d.tvocAvg);
      if (selectedMetrics.pm25) allVals.push(d.pm25Val);
      if (selectedMetrics.eco2) allVals.push(d.eco2Val);
    });
    const maxVal = Math.max(120, ...(allVals.length ? allVals : [120])) * 1.1;

    const getX = (idx) => {
      if (dataPoints.length === 1) return xStart + width / 2;
      return xStart + (idx / (dataPoints.length - 1)) * width;
    };
    const getY = (val) => yBottom - (Math.max(0, val) / maxVal) * height;

    const buildPath = (getter) =>
      dataPoints
        .map((d, idx) => `${idx === 0 ? 'M' : 'L'} ${getX(idx).toFixed(1)} ${getY(getter(d)).toFixed(1)}`)
        .join(' ');

    const tvocPath = selectedMetrics.tvoc ? buildPath((d) => d.tvocAvg) : '';
    const pm25Path = selectedMetrics.pm25 ? buildPath((d) => d.pm25Val) : '';
    const eco2Path = selectedMetrics.eco2 ? buildPath((d) => d.eco2Val) : '';

    // Select up to 6 x-axis labels
    const labelCount = Math.min(6, dataPoints.length);
    const xLabels = [];
    for (let i = 0; i < labelCount; i++) {
      const idx = labelCount === 1 ? 0 : Math.round((i * (dataPoints.length - 1)) / (labelCount - 1));
      const rawTs = dataPoints[idx].timestamp;
      const shortTs = rawTs.length > 10 ? rawTs.slice(5) : rawTs;
      xLabels.push({ x: getX(idx), text: shortTs });
    }

    const thresholdY = getY(tvocWarnThreshold);
    return {
      maxVal,
      tvocPath,
      pm25Path,
      eco2Path,
      thresholdY,
      xLabels,
      getX,
      getY,
    };
  }, [dataPoints, selectedMetrics, tvocWarnThreshold]);

  return (
    <div className="flex flex-col w-full max-w-7xl mx-auto gap-6 select-none">
      {/* ── Top Controls: Range Toggle + Interval + Export ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {/* Range Selector Pill Group */}
          <div className="relative inline-flex p-1 bg-[#eaedff] rounded-full shadow-2xs border border-[#dae2fd]">
            {[
              { id: 'today', label: isThai ? 'วันนี้' : 'Today' },
              { id: '7d', label: isThai ? '7 วัน' : '7 days' },
              { id: '30d', label: isThai ? '30 วัน' : '30 days' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectRange(item.id)}
                className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                  activeRange === item.id
                    ? 'bg-white text-[#004ac6] shadow-xs'
                    : 'text-[#434655] hover:text-[#131b2e]'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleSelectRange('custom')}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeRange === 'custom'
                  ? 'bg-white text-[#004ac6] shadow-xs'
                  : 'text-[#434655] hover:text-[#131b2e]'
              }`}
            >
              <span>{isThai ? 'กำหนดเอง' : 'Custom'}</span>
              <Calendar size={14} />
            </button>

            {/* Custom Date Popover */}
            {isCustomPopoverOpen && (
              <div className="absolute top-12 left-0 z-50 w-80 bg-white rounded-2xl p-4 shadow-xl border border-[#eaedff] flex flex-col gap-3">
                <div className="flex items-center justify-between pb-2 border-b border-[#eaedff]">
                  <span className="text-xs font-bold text-[#131b2e]">
                    {isThai ? 'กำหนดช่วงวันที่' : 'Custom Date Range'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsCustomPopoverOpen(false)}
                    className="p-1 rounded-full text-[#505f76] hover:bg-[#eaedff] cursor-pointer"
                  >
                    <X size={16} />
                  </button>
                </div>
                <div className="flex flex-col gap-2 text-xs">
                  <label className="flex flex-col gap-1">
                    <span className="text-[#505f76] font-medium">{isThai ? 'จากวันที่' : 'From'}</span>
                    <input
                      type="date"
                      value={customFrom}
                      onChange={(e) => setCustomFrom(e.target.value)}
                      className="px-3 py-1.5 rounded-xl bg-[#f2f3ff] border border-[#c3c6d7] text-[#131b2e]"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[#505f76] font-medium">{isThai ? 'ถึงวันที่' : 'To'}</span>
                    <input
                      type="date"
                      value={customTo}
                      onChange={(e) => setCustomTo(e.target.value)}
                      className="px-3 py-1.5 rounded-xl bg-[#f2f3ff] border border-[#c3c6d7] text-[#131b2e]"
                    />
                  </label>
                </div>
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#eaedff]">
                  <button
                    type="button"
                    onClick={() => setIsCustomPopoverOpen(false)}
                    className="px-3 py-1 rounded-full text-[#505f76] hover:text-[#131b2e] text-[12px] font-medium cursor-pointer"
                  >
                    {isThai ? 'ยกเลิก' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsCustomPopoverOpen(false);
                      showToast(isThai ? `เลือกช่วงวันที่ ${customFrom} ถึง ${customTo}` : `Applied range: ${customFrom} – ${customTo}`);
                    }}
                    className="px-3.5 py-1 rounded-full bg-[#004ac6] text-white hover:bg-[#003ea8] text-[12px] font-medium shadow-xs cursor-pointer"
                  >
                    {isThai ? 'นำไปใช้' : 'Apply'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Interval selector */}
          <div className="inline-flex items-center gap-2 bg-[#f2f3ff] px-3.5 py-1.5 rounded-full shadow-2xs border border-[#eaedff] text-xs">
            <Clock size={14} className="text-[#505f76]" />
            <span className="text-[#505f76]">{isThai ? 'ความถี่:' : 'Interval:'}</span>
            <select
              value={intervalOption}
              onChange={(e) => setIntervalOption(e.target.value)}
              className="font-bold text-[#004ac6] bg-transparent outline-none cursor-pointer"
            >
              <option value="1 hour">{isThai ? 'ทุก 1 ชั่วโมง' : '1 hour'}</option>
              <option value="1 day">{isThai ? 'ทุก 1 วัน' : '1 day'}</option>
            </select>
          </div>
        </div>

        {/* Actions: Export CSV & Export PDF */}
        <div className="flex items-center gap-3">
          <div className="relative">
            <button
              type="button"
              disabled={exportingType === 'csv'}
              onClick={() => setIsExportPopoverOpen((prev) => !prev)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white text-[#131b2e] hover:bg-[#eaedff] transition-colors shadow-2xs border border-[#eaedff] text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <Download size={14} className="text-[#505f76]" />
              <span>{exportingType === 'csv' ? (isThai ? 'กำลังส่งออก...' : 'Exporting...') : (isThai ? 'ส่งออก CSV' : 'Export CSV')}</span>
            </button>

            {isExportPopoverOpen && (
              <div className="absolute right-0 top-full mt-2 w-72 bg-white rounded-2xl p-4 shadow-xl border border-[#eaedff] z-50 flex flex-col gap-2.5">
                <div className="flex items-center justify-between pb-1.5 border-b border-[#eaedff]">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76]">
                    {isThai ? 'ส่งออกข้อมูล CSV จากฐานข้อมูล' : 'Database CSV Export'}
                  </span>
                  <Info size={14} className="text-[#505f76]" />
                </div>
                <div className="mt-1 text-[11px] text-[#131b2e] font-mono leading-relaxed bg-[#f2f3ff] p-2.5 rounded-xl border border-[#eaedff]">
                  Timestamp, Box ID, TVOC, eCO2, PM2.5, Temp, RH, SHA-256 Provenance
                </div>
                <button
                  type="button"
                  onClick={() => handleBackendExport('csv')}
                  className="w-full mt-2 py-2 bg-[#004ac6] text-white rounded-xl text-xs font-semibold hover:bg-[#003ea8] transition-colors cursor-pointer"
                >
                  {isThai ? 'ดาวน์โหลด CSV ตอนนี้' : 'Download CSV Now'}
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={exportingType === 'pdf'}
            onClick={() => handleBackendExport('pdf')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white text-[#131b2e] hover:bg-[#eaedff] transition-colors shadow-2xs border border-[#eaedff] text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            <FileText size={14} className="text-[#505f76]" />
            <span>{exportingType === 'pdf' ? (isThai ? 'กำลังส่งออก...' : 'Exporting...') : (isThai ? 'ส่งออกรายงาน (HTML/PDF)' : 'Export Report (HTML/PDF)')}</span>
          </button>
        </div>
      </div>

      {/* ── Main Trend Chart Card ── */}
      <div className="relative w-full bg-white rounded-3xl p-6 sm:p-8 shadow-xs overflow-hidden border border-[#eaedff]">
        <div className="absolute -top-24 -right-24 w-72 h-72 bg-gradient-to-br from-[#004ac6]/5 via-[#dbe1ff]/10 to-transparent rounded-full pointer-events-none blur-2xl" />

        {/* Card Header + Legends */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div className="flex flex-col">
            <span className="text-[12px] uppercase text-[#505f76] font-semibold tracking-wider">
              {isThai ? 'แนวโน้มโทรมาตร' : 'Telemetry Trend'}
            </span>
            <h2 className="text-[20px] font-bold text-[#131b2e] mt-0.5">
              {isThai ? 'แนวโน้มคุณภาพอากาศจากฐานข้อมูล' : 'Historical Telemetry Trends'}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            {selectedMetrics.tvoc && (
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#004ac6]" />
                <span className="text-xs font-medium text-[#505f76]">TVOC (ppb)</span>
              </div>
            )}
            {selectedMetrics.pm25 && (
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#10b981]" />
                <span className="text-xs font-medium text-[#505f76]">PM2.5 (µg/m³)</span>
              </div>
            )}
            {selectedMetrics.eco2 && (
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#f59e0b]" />
                <span className="text-xs font-medium text-[#505f76]">eCO2 (ppm)</span>
              </div>
            )}
            {showThreshold && selectedMetrics.tvoc && (
              <div className="flex items-center gap-2">
                <span className="w-4 h-0.5 bg-[#ba1a1a]" />
                <span className="text-xs font-medium text-[#ba1a1a]">
                  {isThai ? `เกณฑ์เตือน (${tvocWarnThreshold} ppb)` : `Threshold (${tvocWarnThreshold} ppb)`}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Metric selection bar & Show Threshold Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-4 border-b border-[#eaedff]">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76] mr-1">
              {isThai ? 'ตัวชี้วัด:' : 'Metrics:'}
            </span>
            <button
              type="button"
              onClick={() => setSelectedMetrics((prev) => ({ ...prev, tvoc: !prev.tvoc }))}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[12px] font-semibold shadow-2xs transition-all cursor-pointer ${
                selectedMetrics.tvoc ? 'bg-[#004ac6] text-white' : 'bg-[#eaedff] text-[#505f76]'
              }`}
            >
              {selectedMetrics.tvoc && <Check size={14} />}
              <span>TVOC</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedMetrics((prev) => ({ ...prev, pm25: !prev.pm25 }))}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[12px] font-semibold shadow-2xs transition-all cursor-pointer ${
                selectedMetrics.pm25 ? 'bg-[#10b981] text-white' : 'bg-[#eaedff] text-[#505f76]'
              }`}
            >
              {selectedMetrics.pm25 && <Check size={14} />}
              <span>PM2.5</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedMetrics((prev) => ({ ...prev, eco2: !prev.eco2 }))}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[12px] font-semibold shadow-2xs transition-all cursor-pointer ${
                selectedMetrics.eco2 ? 'bg-[#f59e0b] text-white' : 'bg-[#eaedff] text-[#505f76]'
              }`}
            >
              {selectedMetrics.eco2 && <Check size={14} />}
              <span>eCO2</span>
            </button>
            <span className="text-[11px] text-[#505f76] ml-1">({selectedMetricsCount}/3 {isThai ? 'เลือกแล้ว' : 'selected'})</span>
          </div>

          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={showThreshold}
              onChange={(e) => setShowThreshold(e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-8 h-4 bg-[#c3c6d7] peer-focus:outline-none rounded-full peer peer-checked:bg-[#004ac6] after:content-[''] after:absolute after:top-[2px] after:left-[2px] peer-checked:after:left-[18px] after:bg-white after:rounded-full after:h-3 after:w-3 after:transition-all" />
            <span className="ml-2.5 text-[12px] font-semibold text-[#131b2e] select-none">
              {isThai ? 'แสดงเส้นเกณฑ์ความปลอดภัย' : 'Show threshold'}
            </span>
          </label>
        </div>

        {/* Dynamic SVG Trend Chart or Empty State */}
        {loading ? (
          <div className="w-full h-72 flex items-center justify-center text-sm text-[#505f76]">
            {isThai ? 'กำลังโหลดข้อมูลแนวโน้ม...' : 'Loading telemetry trends...'}
          </div>
        ) : fetchError ? (
          <div className="w-full h-72 flex flex-col items-center justify-center gap-2 text-rose-600 text-sm">
            <AlertCircle size={24} />
            <span>{fetchError}</span>
          </div>
        ) : !chartData || dataPoints.length === 0 ? (
          <div className="w-full h-72 flex flex-col items-center justify-center gap-2 text-[#505f76] bg-[#faf8ff] rounded-2xl border border-dashed border-[#c3c6d7]">
            <Database size={28} className="text-[#737686]" />
            <span className="text-sm font-semibold text-[#131b2e]">
              {isThai ? 'ยังไม่มีข้อมูลบันทึกย้อนหลังในช่วงเวลานี้' : 'No historical telemetry records for this period'}
            </span>
            <span className="text-xs text-[#505f76]">
              {isThai ? 'เมื่ออุปกรณ์ส่งข้อมูลเข้าสู่ฐานข้อมูล กราฟแนวโน้มจะแสดงผลอัตโนมัติ' : 'Trend charts will populate automatically once telemetry is stored.'}
            </span>
          </div>
        ) : (
          <div className="w-full h-72 relative">
            <svg
              aria-label="Historical telemetry trend chart"
              className="w-full h-full overflow-visible"
              preserveAspectRatio="none"
              viewBox="0 0 760 220"
            >
              {[0, 0.33, 0.66, 1].map((frac, idx) => {
                const y = 170 - frac * 150;
                const val = Math.round(frac * chartData.maxVal);
                return (
                  <g key={idx}>
                    <line stroke="#eaedff" strokeDasharray="3 4" strokeWidth="1" x1="50" x2="750" y1={y} y2={y} />
                    <text className="text-[11px] fill-[#505f76] font-mono" x="8" y={y + 4}>{val}</text>
                  </g>
                );
              })}

              {showThreshold && selectedMetrics.tvoc && chartData.thresholdY >= 15 && chartData.thresholdY <= 175 && (
                <line
                  stroke="#ba1a1a"
                  strokeDasharray="4 4"
                  strokeOpacity="0.5"
                  strokeWidth="1.5"
                  x1="50"
                  x2="750"
                  y1={chartData.thresholdY}
                  y2={chartData.thresholdY}
                />
              )}

              {selectedMetrics.tvoc && chartData.tvocPath && (
                <path
                  d={chartData.tvocPath}
                  fill="none"
                  stroke="#004ac6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2.5"
                />
              )}
              {selectedMetrics.pm25 && chartData.pm25Path && (
                <path
                  d={chartData.pm25Path}
                  fill="none"
                  stroke="#10b981"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2.5"
                />
              )}
              {selectedMetrics.eco2 && chartData.eco2Path && (
                <path
                  d={chartData.eco2Path}
                  fill="none"
                  stroke="#f59e0b"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2.5"
                />
              )}

              {dataPoints.length <= 35 && selectedMetrics.tvoc && dataPoints.map((d, idx) => (
                <circle
                  key={`t-${idx}`}
                  cx={chartData.getX(idx)}
                  cy={chartData.getY(d.tvocAvg)}
                  r="3.5"
                  fill="white"
                  stroke={d.isWarning ? '#ba1a1a' : '#004ac6'}
                  strokeWidth="2"
                />
              ))}

              {chartData.xLabels.map((lbl, idx) => (
                <text
                  key={idx}
                  className="text-[11px] fill-[#505f76] font-medium"
                  textAnchor="middle"
                  x={lbl.x}
                  y="205"
                >
                  {lbl.text}
                </text>
              ))}
            </svg>
          </div>
        )}
      </div>

      {/* ── Table Card: Summary View vs Full Expanded View ── */}
      <div className="w-full bg-white rounded-3xl p-6 sm:p-8 shadow-xs overflow-hidden border border-[#eaedff]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4">
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold uppercase text-[#505f76] tracking-wider">
                {isFullTable ? (isThai ? 'การตรวจสอบโทรมาตรฉบับเต็ม' : 'Full Telemetry Audit') : (isThai ? 'ประวัติบันทึกข้อมูล' : 'Historical Logs')}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[#e2e7ff] text-[#004ac6] text-[11px] font-bold">
                {dataPoints.length} {isThai ? 'รายการ' : 'records'}
              </span>
            </div>
            <h3 className="text-lg font-bold text-[#131b2e] mt-0.5">
              {isFullTable ? (isThai ? 'บันทึกโทรมาตรเซนเซอร์ฉบับเต็ม' : 'Complete Sensor Telemetry Log') : (isThai ? 'สรุปภาพรวมข้อมูล' : 'Telemetry Summary Breakdown')}
            </h3>
          </div>

          <button
            type="button"
            onClick={() => {
              setIsFullTable(!isFullTable);
              setCurrentPage(1);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#f2f3ff] text-[#004ac6] hover:bg-[#eaedff] transition-colors text-xs font-semibold cursor-pointer group"
          >
            {isFullTable ? (
              <>
                <ArrowLeft size={16} className="group-hover:-translate-x-0.5 transition-transform" />
                <span>{isThai ? 'ย่อกลับเป็นสรุป' : 'Collapse to summary view'}</span>
              </>
            ) : (
              <>
                <span>{isThai ? 'ดูตารางเต็มฉบับสมบูรณ์' : 'View full table'}</span>
                <ArrowRight size={16} className="group-hover:translate-x-0.5 transition-transform" />
              </>
            )}
          </button>
        </div>

        {dataPoints.length === 0 ? (
          <div className="py-10 text-center text-sm text-[#505f76]">
            {isThai ? 'ไม่มีรายการข้อมูลในตาราง' : 'No telemetry records available.'}
          </div>
        ) : !isFullTable ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-[#f2f3ff] text-[#505f76] font-semibold uppercase tracking-wider">
                  <th className="py-3 px-4">{isThai ? 'วัน/เวลา' : 'Timestamp'}</th>
                  {selectedMetrics.tvoc && <th className="py-3 px-4">{isThai ? 'TVOC เฉลี่ย' : 'Avg TVOC'}</th>}
                  {selectedMetrics.pm25 && <th className="py-3 px-4">{isThai ? 'PM2.5' : 'PM2.5'}</th>}
                  {selectedMetrics.eco2 && <th className="py-3 px-4">eCO2</th>}
                  <th className="py-3 px-4">{isThai ? 'ระดับสถานะ' : 'Level'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eaedff] text-[#131b2e]">
                {paginatedRows.map((row, i) => (
                  <tr key={i} className="hover:bg-[#f2f3ff]/40 transition-colors">
                    <td className="py-3.5 px-4 font-semibold font-mono">{row.timestamp}</td>
                    {selectedMetrics.tvoc && (
                      <td className={`py-3.5 px-4 tabular-nums ${row.isWarning ? 'font-bold text-[#ba1a1a]' : 'font-medium'}`}>
                        {row.avg}
                      </td>
                    )}
                    {selectedMetrics.pm25 && (
                      <td className="py-3.5 px-4 tabular-nums text-[#505f76]">{row.pm25}</td>
                    )}
                    {selectedMetrics.eco2 && (
                      <td className="py-3.5 px-4 tabular-nums text-[#505f76]">{row.eco2}</td>
                    )}
                    <td className="py-3.5 px-4">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-semibold ${row.levelColor}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${row.dot}`} />
                        {isThai ? row.levelTh : row.level}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-[#f2f3ff] text-[#505f76] font-semibold uppercase tracking-wider">
                  <th className="py-3 px-4">{isThai ? 'วัน/เวลา' : 'Timestamp'}</th>
                  <th className="py-3 px-4">{isThai ? 'TVOC ต่ำสุด' : 'Min TVOC'}</th>
                  <th className="py-3 px-4">{isThai ? 'TVOC สูงสุด' : 'Max TVOC'}</th>
                  <th className="py-3 px-4">{isThai ? 'TVOC เฉลี่ย' : 'Avg TVOC'}</th>
                  <th className="py-3 px-4">PM2.5</th>
                  <th className="py-3 px-4">eCO2</th>
                  <th className="py-3 px-4">{isThai ? 'ระดับ' : 'Level'}</th>
                  <th className="py-3 px-4">P95</th>
                  <th className="py-3 px-4 text-right">{isThai ? 'จำนวนตัวอย่าง' : 'Samples'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eaedff] text-[#131b2e]">
                {paginatedRows.map((row, i) => (
                  <tr key={i} className={`hover:bg-[#f2f3ff]/40 transition-colors ${row.isWarning ? 'bg-[#ffdbcd]/15' : ''}`}>
                    <td className="py-3.5 px-4 font-semibold font-mono">{row.timestamp}</td>
                    <td className="py-3.5 px-4 tabular-nums text-[#505f76]">{row.min}</td>
                    <td className="py-3.5 px-4 tabular-nums text-[#505f76]">{row.max}</td>
                    <td className={`py-3.5 px-4 tabular-nums ${row.isWarning ? 'font-bold text-[#ba1a1a]' : 'font-semibold'}`}>
                      {row.avg}
                    </td>
                    <td className="py-3.5 px-4 tabular-nums text-[#505f76]">{row.pm25}</td>
                    <td className="py-3.5 px-4 tabular-nums text-[#505f76]">{row.eco2}</td>
                    <td className="py-3.5 px-4">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-semibold ${row.levelColor}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${row.dot}`} />
                        {isThai ? row.levelTh : row.level}
                      </span>
                    </td>
                    <td className={`py-3.5 px-4 tabular-nums ${row.isWarning ? 'font-bold text-[#ba1a1a]' : 'text-[#131b2e]'}`}>{row.p95}</td>
                    <td className="py-3.5 px-4 text-right font-mono text-[#505f76]">{row.samples}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        {dataPoints.length > 0 && (
          <div className="mt-4 pt-3 border-t border-[#eaedff] flex items-center justify-between">
            <span className="text-[12px] text-[#505f76]">
              {isThai
                ? `แสดง ${(safePage - 1) * pageSize + 1}–${Math.min(safePage * pageSize, dataPoints.length)} จาก ${dataPoints.length} รายการ`
                : `Showing ${(safePage - 1) * pageSize + 1}–${Math.min(safePage * pageSize, dataPoints.length)} of ${dataPoints.length} records`}
            </span>
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="w-7 h-7 rounded-full text-[#505f76] hover:bg-[#eaedff] text-xs font-semibold flex items-center justify-center transition-colors cursor-pointer disabled:opacity-30"
                aria-label="Previous page"
              >
                <ChevronLeft size={14} />
              </button>
              <span className="px-2 text-xs font-semibold text-[#131b2e]">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="w-7 h-7 rounded-full text-[#505f76] hover:bg-[#eaedff] text-xs font-semibold flex items-center justify-center transition-colors cursor-pointer disabled:opacity-30"
                aria-label="Next page"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Toast Feedback */}
      {toastMsg && (
        <div
          className={`fixed bottom-6 right-6 px-5 py-3 rounded-2xl shadow-xl flex items-center gap-2 text-[14px] z-50 ${
            toastError ? 'bg-rose-700 text-white' : 'bg-[#131b2e] text-white'
          }`}
        >
          {toastError ? <AlertCircle size={18} /> : <Check size={18} className="text-[#00CC66]" />}
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
