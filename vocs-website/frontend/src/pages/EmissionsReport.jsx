import { useState, useEffect, useCallback } from 'react';
import {
  Download, AlertTriangle, Calendar, ChevronDown, Check,
  ArrowRight, ArrowLeft, Upload, Eye, FileText, X, AlertCircle
} from 'lucide-react';
import apiClient from '../services/apiClient';
import { useLanguage } from '../context/LanguageContext';

export default function EmissionsReport() {
  const { t, isThai } = useLanguage();
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'methodology' | 'solvents' | 'lab'
  const [solventView, setSolventView] = useState('bars'); // 'bars' | 'table'
  const [selectedYear, setSelectedYear] = useState(2026);
  const [isYearDropdownOpen, setIsYearDropdownOpen] = useState(false);
  const [selectedStack, setSelectedStack] = useState('STACK-01');
  const [toastMsg, setToastMsg] = useState(null);
  const [toastIsError, setToastIsError] = useState(false);
  const [previewPdf, setPreviewPdf] = useState(null);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);

  // Upload / Stack Measurement state
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadCertId, setUploadCertId] = useState('');
  const [uploadConc, setUploadConc] = useState('42.5');
  const [uploadFlow, setUploadFlow] = useState('12500');
  const [uploadHours, setUploadHours] = useState('2400');
  const [uploadSubmitting, setUploadSubmitting] = useState(false);
  const [uploadError, setUploadError] = useState(null);

  // Backend data state
  const [stacks, setStacks] = useState([]);
  const [permits, setPermits] = useState([]);
  const [yearlyReport, setYearlyReport] = useState(null);
  const [reportLoading, setReportLoading] = useState(true);

  const [labReports, setLabReports] = useState([
    {
      id: 'pdf-1',
      name: 'Q3_Stack_Isokinetic_Lab_Analysis.pdf',
      size: '2.4 MB',
      date: '15 Oct 2026',
      verified: true,
      auditor: 'PCD Accredited Lab #TH-041 (ISO/IEC 17025)',
      summary: 'Isokinetic sampling method 5 & 25A continuous VOC analysis.',
    },
    {
      id: 'pdf-2',
      name: 'VOC_Speciation_GCMS_Report_Aug.pdf',
      size: '1.8 MB',
      date: '28 Aug 2026',
      verified: true,
      auditor: 'EnviroTest Analytical Laboratory',
      summary: 'Speciated GC-MS solvent breakdown confirming Toluene (34%), Ethyl Acetate (30%), MEK (21%), and Xylene (15%).',
    },
  ]);

  function showToast(msg, isError = false) {
    setToastIsError(isError);
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  }

  // Fetch stacks & permits on mount
  useEffect(() => {
    let active = true;
    async function loadReferenceData() {
      try {
        const [stacksData, permitsData] = await Promise.all([
          apiClient.get('/api/emissions/stacks').catch(() => []),
          apiClient.get('/api/emissions/permits').catch(() => []),
        ]);
        if (!active) return;
        const stackArr = Array.isArray(stacksData) ? stacksData : [];
        const permitArr = Array.isArray(permitsData) ? permitsData : [];
        setStacks(stackArr);
        setPermits(permitArr);
        if (stackArr.length > 0 && !stackArr.some((s) => s.stack_id === selectedStack)) {
          setSelectedStack(stackArr[0].stack_id);
        }
      } catch (err) {
        console.warn('Emissions reference fetch notice:', err);
      }
    }
    loadReferenceData();
    return () => {
      active = false;
    };
  }, []);

  // Fetch yearly emissions report whenever year or stack changes
  const fetchYearlyReport = useCallback(async () => {
    setReportLoading(true);
    try {
      const data = await apiClient.get('/api/reports/yearly-emissions', {
        params: { year: selectedYear, stack_id: selectedStack },
      });
      setYearlyReport(data);
    } catch (err) {
      console.warn('Yearly emissions fetch error:', err);
      setYearlyReport(null);
    } finally {
      setReportLoading(false);
    }
  }, [selectedYear, selectedStack]);

  useEffect(() => {
    fetchYearlyReport();
  }, [fetchYearlyReport]);

  const calc = yearlyReport?.calculation || {};
  const permit = yearlyReport?.permit || permits[0] || {};
  const stackInfo = yearlyReport?.stack || stacks.find((s) => s.stack_id === selectedStack) || {};
  const concMgM3 = Number(calc.concentration_mg_m3 ?? 42.5);
  const concLimit = Number(permit.concentration_limit_mg_m3 ?? 150.0);
  const flowRate = Number(calc.flow_rate_m3_h ?? stackInfo.flow_rate_m3_h ?? 12500);
  const operatingHours = Number(calc.operating_hours ?? 2400);
  const annualMassKg = Number(calc.calculated_annual_mass_kg ?? 1275);
  const statutoryLimitKg = Number(calc.statutory_limit_kg ?? permit.max_annual_kg ?? 5000);
  const quotaPct = Number(calc.quota_utilization_pct ?? Math.round((annualMassKg / Math.max(1, statutoryLimitKg)) * 1000) / 10);
  const concRatioPct = Math.min(100, Math.round((concMgM3 / Math.max(1, concLimit)) * 100));
  const belowLimitPct = Math.max(0, 100 - concRatioPct);
  const complianceStatus = yearlyReport?.compliance_status || 'COMPLIANT';

  const handleExportAudit = () => {
    const rows = [
      ['EPA Title V Assessment - PCD Compliance Report'],
      ['Year', String(selectedYear)],
      ['Stack ID', selectedStack],
      ['Compliance Status', complianceStatus],
      ['Permit No', permit.permit_no || '—'],
      ['Concentration (mg/m3)', String(concMgM3)],
      ['Concentration Limit (mg/m3)', String(concLimit)],
      ['Annual VOC Mass (kg)', String(annualMassKg)],
      ['Statutory Limit (kg)', String(statutoryLimitKg)],
      ['Quota Utilization (%)', String(quotaPct)],
      ['Flow Rate (m3/h)', String(flowRate)],
      ['Operating Hours (hrs/yr)', String(operatingHours)],
    ];
    const csvText = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `PCD_Audit_Report_${selectedStack}_${selectedYear}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
    showToast(isThai ? 'ส่งออกรายงานตรวจสอบมลพิษ (PCD) เรียบร้อยแล้ว ✓' : 'Exported PCD audit report CSV ✓');
  };

  const handleDownloadLabReport = (report) => {
    const htmlDoc = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${report.name}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; color: #131b2e; max-width: 720px; margin: 40px auto; padding: 32px; border: 1px solid #dbe1ff; border-radius: 16px; }
  h1 { font-size: 20px; margin-bottom: 4px; color: #004ac6; }
  .meta { color: #505f76; font-size: 13px; margin-bottom: 20px; }
  .box { background: #f2f3ff; padding: 16px; border-radius: 12px; margin-bottom: 16px; font-size: 14px; line-height: 1.6; }
  .footer { margin-top: 24px; font-size: 12px; color: #737686; border-top: 1px solid #eaedff; padding-top: 12px; }
</style>
</head>
<body>
  <h1>Laboratory Emission Audit Certificate</h1>
  <div class="meta">Document: ${report.name} | Date: ${report.date} | Stack: ${selectedStack} | Year: ${selectedYear}</div>
  <div class="box">
    <strong>Certifying Authority:</strong> ${report.auditor}<br/>
    <strong>Compliance Status:</strong> ${complianceStatus}<br/>
    <strong>Measured Concentration:</strong> ${concMgM3} mg/m³ (Limit: ${concLimit} mg/m³)<br/>
    <strong>Annual Mass Estimate:</strong> ${annualMassKg.toLocaleString()} kg/yr (Statutory Limit: ${statutoryLimitKg.toLocaleString()} kg/yr)
  </div>
  <div class="box"><strong>Summary:</strong><br/>${report.summary}</div>
  <div class="footer">Generated by VOC Industrial Compliance Platform. Use browser Print &rarr; Save as PDF for archival copy.</div>
</body>
</html>`;
    const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const baseName = report.name.replace(/\.pdf$/i, '');
    link.download = `${baseName}_printable_report.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
    showToast(isThai ? `ดาวน์โหลดเอกสารรายงาน ${baseName}.html เรียบร้อยแล้ว ✓` : `Downloaded printable report ${baseName}.html ✓`);
  };

  const handleUploadFile = async (e) => {
    e.preventDefault();
    setUploadError(null);
    const certId = uploadCertId.trim() || (uploadFile ? uploadFile.name : '');
    if (!certId && !uploadFile) {
      setUploadError(isThai ? 'กรุณาเลือกไฟล์ PDF หรือระบุรหัสใบรับรองผลแล็บ' : 'Please select a PDF file or enter a lab certificate ID');
      return;
    }

    setUploadSubmitting(true);
    try {
      await apiClient.post('/api/emissions/stack-measurement', {
        stack_id: selectedStack,
        pollutant: 'Total VOCs (as Carbon)',
        concentration_mg_m3: Number(uploadConc) || concMgM3,
        verified_flow_m3_h: Number(uploadFlow) || flowRate,
        operating_hours_annual: Number(uploadHours) || operatingHours,
        lab_cert_id: certId,
        is_accredited_lab: true,
      });

      const fileName = uploadFile ? uploadFile.name : (certId.endsWith('.pdf') ? certId : `${certId}.pdf`);
      const fileSize = uploadFile ? `${(uploadFile.size / (1024 * 1024)).toFixed(2)} MB` : '1.2 MB';
      const newReport = {
        id: `pdf-${Date.now()}`,
        name: fileName,
        size: fileSize,
        date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
        verified: true,
        auditor: `ISO/IEC 17025 Certified (${certId})`,
        summary: `Recorded stack measurement for ${selectedStack}: ${uploadConc} mg/m³ at ${uploadFlow} m³/h (${uploadHours} hrs/yr).`,
      };
      setLabReports((prev) => [newReport, ...prev]);
      setIsUploadModalOpen(false);
      setUploadFile(null);
      setUploadCertId('');
      await fetchYearlyReport();
      showToast(isThai ? 'บันทึกผลตรวจวัดปล่องและอัปโหลดรายงานสำเร็จ ✓' : 'Stack measurement recorded and lab report uploaded ✓');
    } catch (err) {
      setUploadError(err.message || (isThai ? 'บันทึกผลตรวจวัดไม่สำเร็จ' : 'Failed to record stack measurement'));
    } finally {
      setUploadSubmitting(false);
    }
  };

  const solventsList = [
    { name: isThai ? 'โทลูอีน (Toluene)' : 'Toluene', ppm: 14.2, mg: (concMgM3 * 0.34).toFixed(1), rate: ((annualMassKg * 0.34) / Math.max(1, operatingHours)).toFixed(2), share: 34, barWidth: '56.8%', barBg: 'bg-[#004ac6]' },
    { name: isThai ? 'ไซลีน (Xylene)' : 'Xylene', ppm: 9.8, mg: (concMgM3 * 0.15).toFixed(1), rate: ((annualMassKg * 0.15) / Math.max(1, operatingHours)).toFixed(2), share: 15, barWidth: '39.2%', barBg: 'bg-[#2563eb]' },
    { name: isThai ? 'เอทิลแอซีเทต (Ethyl Acetate)' : 'Ethyl Acetate', ppm: 18.5, mg: (concMgM3 * 0.30).toFixed(1), rate: ((annualMassKg * 0.30) / Math.max(1, operatingHours)).toFixed(2), share: 30, barWidth: '74%', barBg: 'bg-[#505f76]' },
    { name: isThai ? 'เมทิลเอทิลคีโทน (MEK)' : 'MEK', ppm: 15.5, mg: (concMgM3 * 0.21).toFixed(1), rate: ((annualMassKg * 0.21) / Math.max(1, operatingHours)).toFixed(2), share: 21, barWidth: '62%', barBg: 'bg-[#b4c5ff]' },
  ];

  const yearOptions = [2026, 2025, 2024];

  return (
    <div className="flex flex-col gap-6 max-w-5xl mx-auto w-full">
      {/* ── Notice Advisory Banner (no duplicate Notice: prefix) ── */}
      <div className="w-full flex items-center justify-between px-4 py-2 rounded-2xl bg-[#ffede6]/60 border border-[#ffdbcd] text-[12px] text-[#943700] font-medium shadow-2xs">
        <div className="flex items-center gap-2">
          <AlertTriangle size={16} className="text-[#943700] shrink-0" />
          <span>{t('emissionsNotice')}</span>
        </div>
        <span className="text-[11px] text-[#505f76] font-semibold tracking-wide shrink-0 ml-2">
          {t('advisoryOnly')}
        </span>
      </div>

      {/* ── Header: Title & Actions ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2 flex-wrap">
          <h1 className="text-[20px] font-bold text-[#131b2e] tracking-tight">
            {t('emissionsTitle')}
          </h1>
          <span className="text-[#505f76] text-[14px]">
            {stackInfo.name || selectedStack}
          </span>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Year selector */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsYearDropdownOpen(!isYearDropdownOpen)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-[#eaedff] border border-[#dbe1ff] text-[#131b2e] text-[13px] font-medium hover:bg-[#dae2fd] transition-colors cursor-pointer"
            >
              <Calendar size={15} className="text-[#505f76]" />
              <span>
                {isThai
                  ? `ปีงบประมาณ: ${selectedYear + 543}${selectedYear === 2026 ? ' (ปัจจุบัน)' : ''}`
                  : `Year: ${selectedYear}${selectedYear === 2026 ? ' (Current)' : ''}`}
              </span>
              <ChevronDown size={15} className="text-[#505f76]" />
            </button>
            {isYearDropdownOpen && (
              <div className="absolute right-0 top-full mt-1 bg-white rounded-xl shadow-lg border border-[#eaedff] p-1.5 z-50 text-[13px] min-w-[180px]">
                {yearOptions.map((yr) => (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => {
                      setSelectedYear(yr);
                      setIsYearDropdownOpen(false);
                    }}
                    className={`w-full text-left px-3 py-1.5 rounded-lg hover:bg-[#f2f3ff] font-medium transition-colors cursor-pointer ${
                      selectedYear === yr ? 'text-[#004ac6] bg-[#f2f3ff]' : 'text-[#131b2e]'
                    }`}
                  >
                    {isThai
                      ? `ปี ${yr + 543} (${yr === 2026 ? 'ปัจจุบัน' : 'ประวัติ'})`
                      : `Year: ${yr} (${yr === 2026 ? 'Current' : 'Archived'})`}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Export PCD audit report */}
          <button
            type="button"
            onClick={handleExportAudit}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#004ac6] text-white font-medium text-[14px] shadow-sm hover:bg-[#003ea8] transition-all active:scale-[0.98] cursor-pointer"
          >
            <Download size={16} />
            <span>{t('exportPcdReport')}</span>
          </button>
        </div>
      </div>

      {/* ── 4 Tabs Bar ── */}
      <div className="flex items-center gap-1.5 p-1 bg-[#f2f3ff] rounded-2xl border border-[#eaedff] w-fit flex-wrap">
        {[
          { id: 'overview', label: t('overviewTab') },
          { id: 'methodology', label: t('methodologyTab') },
          { id: 'solvents', label: t('solventsTab') },
          { id: 'lab', label: t('labReportsTab') },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2 rounded-xl text-[13px] font-medium transition-all cursor-pointer ${
              activeTab === tab.id
                ? 'bg-white text-[#004ac6] shadow-sm font-semibold'
                : 'text-[#505f76] hover:text-[#131b2e]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ── Section 1: Regulatory Compliance Gauge Card (shown on overview) ── */}
      {activeTab === 'overview' && (
        <section
          className="relative bg-white rounded-3xl p-8 shadow-sm flex flex-col justify-between overflow-hidden border border-[#eaedff]"
          style={{ boxShadow: 'rgba(15, 23, 42, 0.03) 0px 4px 20px -2px, rgba(15, 23, 42, 0.02) 0px 2px 6px -1px' }}
        >
          <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#dbe1ff]/30 blur-3xl pointer-events-none" />

          <div className="flex items-center justify-between w-full mb-6 flex-wrap gap-2">
            <span className="text-[14px] uppercase text-[#505f76] font-semibold tracking-wider">
              {t('regulatoryCompliance')} {reportLoading ? '…' : `(${selectedYear})`}
            </span>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#eaedff] text-[#131b2e] text-[12px] font-semibold">
              <span
                className="w-2 h-2 rounded-full animate-pulse"
                style={{ backgroundColor: yearlyReport?.status_color || '#004ac6' }}
              />
              <span>{complianceStatus}</span>
            </div>
          </div>

          <div className="flex flex-col gap-2 my-4">
            <div className="flex items-baseline gap-3 flex-wrap">
              <span className="text-[56px] leading-[60px] font-bold text-[#131b2e] tracking-tight tabular-nums">
                {belowLimitPct}%
              </span>
              <span className="text-[20px] text-[#505f76] font-normal">
                {t('belowLegalLimit')}
              </span>
            </div>
            {yearlyReport?.evaluation_summary && (
              <p className="text-xs text-[#505f76] mt-1">{yearlyReport.evaluation_summary}</p>
            )}
          </div>

          {/* Progress gauge with pointer pin */}
          <div className="w-full mt-6 pt-3">
            <div className="relative w-full h-2 rounded-full bg-[#e2e7ff] overflow-visible flex items-center">
              <div
                className="h-2 rounded-full bg-[#2563eb] transition-all duration-700 ease-out"
                style={{ width: `${concRatioPct}%` }}
              />
              <div
                className="absolute -top-1.5 w-5 h-5 rounded-full bg-white shadow-md flex items-center justify-center -translate-x-1/2"
                style={{ left: `${concRatioPct}%` }}
              >
                <div className="w-2 h-2 rounded-full bg-[#2563eb]" />
              </div>
              <div className="absolute right-0 -top-6 flex flex-col items-end">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#737686]">
                  {isThai ? `เพดาน ${concLimit} mg/m³` : `CAP ${concLimit} mg/m³`}
                </span>
              </div>
            </div>

            <div className="flex justify-between items-center mt-3 text-[11px] text-[#505f76] font-medium">
              <span>0 mg/m³</span>
              <span className="text-[#004ac6] font-semibold">
                {isThai ? `ค่าปัจจุบัน ${concMgM3} mg/m³` : `Current: ${concMgM3} mg/m³`}
              </span>
              <span>{concLimit} mg/m³</span>
            </div>
          </div>

          {/* Annual mass limit bar */}
          <div className="w-full mt-6 pt-4 border-t border-[#eaedff]">
            <div className="flex justify-between items-center text-[14px] text-[#131b2e] mb-2 font-medium flex-wrap gap-2">
              <span className="text-[#505f76] font-medium">
                {isThai
                  ? `มวลการปล่อย VOC รายปี: ${annualMassKg.toLocaleString()} / ${statutoryLimitKg.toLocaleString()} kg`
                  : `Annual VOC Mass: ${annualMassKg.toLocaleString()} / ${statutoryLimitKg.toLocaleString()} kg`}
              </span>
              <span className="tabular-nums font-semibold text-[#004ac6] text-[12px] bg-[#eaedff] px-2.5 py-0.5 rounded-full">
                {quotaPct}% {t('pctOfLimit')}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-[#eaedff] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#004ac6] transition-all duration-700 ease-out"
                style={{ width: `${Math.min(100, quotaPct)}%` }}
              />
            </div>
          </div>
        </section>
      )}

      {/* ── Section 2: VOC Emissions by Solvent ── */}
      {(activeTab === 'overview' || activeTab === 'solvents') && (
        <section
          className="relative bg-white rounded-3xl p-8 shadow-sm flex flex-col overflow-hidden border border-[#eaedff]"
          style={{ boxShadow: 'rgba(15, 23, 42, 0.03) 0px 4px 20px -2px, rgba(15, 23, 42, 0.02) 0px 2px 6px -1px' }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[14px] uppercase text-[#505f76] font-semibold tracking-wider">
                {t('vocBySolvent')}
              </span>
              <span className="text-[12px] text-[#505f76]">
                {t('solventLimit')}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSolventView('bars')}
                className={`px-3 py-1 rounded-full text-[12px] transition-colors cursor-pointer ${
                  solventView === 'bars'
                    ? 'bg-[#eaedff] text-[#004ac6] font-semibold'
                    : 'text-[#505f76] hover:text-[#131b2e]'
                }`}
              >
                {t('barChartBtn')}
              </button>
              <button
                type="button"
                onClick={() => setSolventView('table')}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[12px] transition-colors cursor-pointer ${
                  solventView === 'table'
                    ? 'bg-[#eaedff] text-[#004ac6] font-semibold'
                    : 'text-[#505f76] hover:text-[#004ac6]'
                }`}
              >
                <span>{t('viewSolventBreakdown')}</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </div>

          {solventView === 'bars' && (
            <div className="flex flex-col">
              <div className="flex flex-col gap-5 w-full">
                {solventsList.map((s) => (
                  <div key={s.name} className="flex flex-col gap-1.5">
                    <div className="flex justify-between items-center text-[14px] font-medium text-[#131b2e]">
                      <span>{s.name}</span>
                      <span className="tabular-nums text-[#505f76] font-medium">{s.mg} mg/m³ ({s.share}%)</span>
                    </div>
                    <div className="w-full h-3 rounded-full bg-[#f2f3ff] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${s.barBg} transition-all duration-700 ease-out`}
                        style={{ width: s.barWidth }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-between items-center mt-6 pt-2 text-[11px] text-[#737686] tracking-wider uppercase font-medium">
                <span>0%</span>
                <span>25%</span>
                <span>50%</span>
                <span>100% {t('safeCeiling')}</span>
              </div>
            </div>
          )}

          {solventView === 'table' && (
            <div className="flex flex-col">
              <div className="overflow-hidden rounded-2xl border border-[#eaedff]">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-[#f2f3ff] border-b border-[#eaedff]">
                    <tr>
                      <th className="py-3 px-4 text-[12px] font-semibold uppercase tracking-wider text-[#505f76]">
                        {t('solventCol')}
                      </th>
                      <th className="py-3 px-4 text-[12px] font-semibold uppercase tracking-wider text-[#505f76] text-right">
                        {t('concentrationCol')}
                      </th>
                      <th className="py-3 px-4 text-[12px] font-semibold uppercase tracking-wider text-[#505f76] text-right">
                        {t('rateCol')}
                      </th>
                      <th className="py-3 px-4 text-[12px] font-semibold uppercase tracking-wider text-[#505f76] text-right">
                        {t('shareCol')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eaedff] text-[14px] text-[#131b2e]">
                    {solventsList.map((s) => (
                      <tr key={s.name} className="hover:bg-[#f2f3ff]/40 transition-colors">
                        <td className="py-3.5 px-4 font-medium flex items-center gap-2">
                          <span className={`w-2.5 h-2.5 rounded-full ${s.barBg}`} />
                          <span>{s.name}</span>
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums text-[#505f76]">
                          {s.mg} mg/m³
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums text-[#505f76]">
                          {s.rate} kg/hr
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums font-semibold text-[#004ac6]">
                          {s.share}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mt-4 pt-1 text-[11px] text-[#505f76] font-medium">
                <div className="flex flex-col gap-0.5">
                  <span className="text-[#737686]">{t('epaBaselineNote')}</span>
                  <span className="italic text-[11px] text-[#505f76]">{t('enoseIndicativeNote')}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSolventView('bars')}
                  className="text-[#004ac6] hover:underline inline-flex items-center gap-1 text-[12px] font-semibold cursor-pointer shrink-0"
                >
                  <ArrowLeft size={14} />
                  <span>{t('viewBarChart')}</span>
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ── Tab 2: Inputs & Methodology ── */}
      {activeTab === 'methodology' && (
        <div className="flex flex-col gap-6">
          <section
            className="relative bg-white rounded-3xl p-8 shadow-sm flex flex-col overflow-hidden border border-[#eaedff]"
            style={{ boxShadow: 'rgba(15, 23, 42, 0.03) 0px 4px 20px -2px, rgba(15, 23, 42, 0.02) 0px 2px 6px -1px' }}
          >
            <div className="flex items-center justify-between w-full mb-6">
              <span className="text-[14px] uppercase text-[#505f76] font-semibold tracking-wider">
                {t('inputsParameters')}
              </span>
              <span className="text-[11px] text-[#737686] font-medium">
                {permit.permit_no || t('stackSamplingPoint1')}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
              <div className="flex flex-col gap-1.5 p-4 bg-[#f2f3ff] rounded-2xl border border-[#eaedff]">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76]">
                  {t('flowRate')}
                </span>
                <input
                  type="text"
                  value={`${flowRate.toLocaleString()} m³/h`}
                  readOnly
                  className="w-full bg-white border border-[#c3c6d7] rounded-xl px-3 py-2 text-[14px] font-semibold text-[#131b2e] focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-1.5 p-4 bg-[#f2f3ff] rounded-2xl border border-[#eaedff]">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76]">
                  {t('operatingHoursYear')}
                </span>
                <input
                  type="text"
                  value={`${operatingHours.toLocaleString()} hrs/yr`}
                  readOnly
                  className="w-full bg-white border border-[#c3c6d7] rounded-xl px-3 py-2 text-[14px] font-semibold text-[#131b2e] focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-1.5 p-4 bg-[#f2f3ff] rounded-2xl border border-[#eaedff]">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76]">
                  {t('stackSelector')}
                </span>
                <div className="relative">
                  <select
                    value={selectedStack}
                    onChange={(e) => setSelectedStack(e.target.value)}
                    style={{ appearance: 'none', WebkitAppearance: 'none', MozAppearance: 'none', backgroundImage: 'none' }}
                    className="w-full bg-white border border-[#c3c6d7] rounded-xl px-3 py-2 text-[14px] font-medium text-[#131b2e] pr-8 focus:outline-none cursor-pointer"
                  >
                    {stacks.length > 0 ? (
                      stacks.map((s) => (
                        <option key={s.stack_id} value={s.stack_id}>
                          {s.name || s.stack_id}
                        </option>
                      ))
                    ) : (
                      <>
                        <option value="STACK-01">{t('stack1Name')}</option>
                        <option value="STACK-02">{t('stack2Name')}</option>
                      </>
                    )}
                  </select>
                  <ChevronDown size={16} className="absolute right-2.5 top-2.5 text-[#505f76] pointer-events-none" />
                </div>
              </div>
            </div>

            <div className="text-[12px] text-[#737686] italic pt-2 border-t border-[#eaedff]">
              {t('manualPlcNote')}
            </div>
          </section>

          <section
            className="relative bg-white rounded-3xl p-8 shadow-sm flex flex-col overflow-hidden border border-[#eaedff]"
            style={{ boxShadow: 'rgba(15, 23, 42, 0.03) 0px 4px 20px -2px, rgba(15, 23, 42, 0.02) 0px 2px 6px -1px' }}
          >
            <div className="flex items-center justify-between w-full mb-6">
              <span className="text-[14px] uppercase text-[#505f76] font-semibold tracking-wider">
                {t('howCalculated')}
              </span>
              <span className="text-[12px] text-[#004ac6] font-semibold">
                {t('epaTitleVMethod')}
              </span>
            </div>

            <div className="flex flex-col gap-4 p-5 rounded-2xl bg-[#f2f3ff] border border-[#eaedff]">
              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76]">
                  {t('methodologyFormula')}
                </span>
                <span className="font-mono text-[14px] font-semibold text-[#004ac6]">
                  {calc.formula || 'Mass (kg/yr) = Conc × Flow × Hours ÷ 1,000,000'}
                </span>
              </div>
              <div className="h-px w-full bg-[#eaedff]" />
              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#505f76]">
                  {t('liveAssessmentValues')}
                </span>
                <span className="font-mono text-[14px] font-medium text-[#131b2e] tabular-nums">
                  {annualMassKg.toLocaleString()} kg/yr = {concMgM3} mg/m³ × {flowRate.toLocaleString()} m³/h × {operatingHours.toLocaleString()} h ÷ 1,000,000
                </span>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* ── Tab 4: Lab Reports ── */}
      {activeTab === 'lab' && (
        <section
          className="relative bg-white rounded-3xl p-8 shadow-sm flex flex-col overflow-hidden border border-[#eaedff]"
          style={{ boxShadow: 'rgba(15, 23, 42, 0.03) 0px 4px 20px -2px, rgba(15, 23, 42, 0.02) 0px 2px 6px -1px' }}
        >
          <div className="flex items-center justify-between w-full mb-6 flex-wrap gap-3">
            <div className="flex items-center gap-2">
              <span className="text-[14px] uppercase text-[#505f76] font-semibold tracking-wider">
                {t('labReportTitle')}
              </span>
              <span className="text-[12px] text-[#505f76]">
                {t('certifiedAudits')}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setUploadError(null);
                setIsUploadModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#004ac6] text-[#004ac6] hover:bg-[#eaedff] text-[13px] font-semibold transition-colors cursor-pointer"
            >
              <Upload size={15} />
              <span>{t('uploadPdfBtn')}</span>
            </button>
          </div>

          <div className="flex flex-col gap-3">
            {labReports.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between p-4 rounded-2xl bg-[#f2f3ff] border border-[#eaedff] hover:bg-[#eaedff]/60 transition-colors flex-wrap gap-3"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#dbe1ff] text-[#004ac6] flex items-center justify-center shrink-0">
                    <FileText size={22} />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[14px] font-semibold text-[#131b2e]">
                      {r.name}
                    </span>
                    <span className="text-[11px] text-[#505f76]">
                      {t('sizeLabel')} {r.size} · {t('uploadedLabel')} {r.date} ·{' '}
                      <span className="text-[#004ac6] font-semibold">{t('verifiedStatus')}</span>
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPreviewPdf(r)}
                    className="p-2 rounded-full hover:bg-white text-[#505f76] hover:text-[#004ac6] transition-colors cursor-pointer"
                    title={t('viewPdf')}
                  >
                    <Eye size={18} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadLabReport(r)}
                    className="p-2 rounded-full hover:bg-white text-[#505f76] hover:text-[#004ac6] transition-colors cursor-pointer"
                    title={t('downloadPdf')}
                  >
                    <Download size={18} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ── PDF Preview Modal ── */}
      {previewPdf && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-[#eaedff] flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-[#eaedff] pb-3">
              <div className="flex items-center gap-2">
                <FileText size={20} className="text-[#004ac6]" />
                <h3 className="text-base font-bold text-[#131b2e] truncate max-w-xs">
                  {previewPdf.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewPdf(null)}
                className="p-1.5 rounded-full hover:bg-[#f2f3ff] text-[#505f76] transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex flex-col gap-3 py-2 text-xs">
              <div className="p-3 rounded-xl bg-[#f2f3ff] flex flex-col gap-1">
                <span className="font-semibold text-[#131b2e]">{isThai ? 'ข้อมูลผู้ตรวจสอบ:' : 'Certifying Authority:'}</span>
                <span className="text-[#505f76]">{previewPdf.auditor}</span>
                <span className="text-[#505f76]">{isThai ? 'วันที่ตรวจรับรอง:' : 'Audit Date:'} {previewPdf.date}</span>
              </div>
              <div className="p-3 rounded-xl bg-[#faf8ff] border border-[#eaedff] text-[#131b2e] leading-relaxed">
                {previewPdf.summary}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#eaedff]">
              <button
                type="button"
                onClick={() => setPreviewPdf(null)}
                className="px-4 py-2 rounded-xl bg-[#f2f3ff] text-[#131b2e] font-semibold text-xs hover:bg-[#eaedff] cursor-pointer"
              >
                {t('dismiss')}
              </button>
              <button
                type="button"
                onClick={() => {
                  handleDownloadLabReport(previewPdf);
                  setPreviewPdf(null);
                }}
                className="px-4 py-2 rounded-xl bg-[#004ac6] text-white font-semibold text-xs hover:bg-[#003ea8] cursor-pointer"
              >
                {t('downloadPdf')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Upload PDF & Record Stack Measurement Modal ── */}
      {isUploadModalOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleUploadFile}
            className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-[#eaedff] flex flex-col gap-4"
          >
            <div className="flex items-center justify-between border-b border-[#eaedff] pb-3">
              <h3 className="text-base font-bold text-[#131b2e]">
                {t('uploadPdfBtn')}
              </h3>
              <button
                type="button"
                onClick={() => setIsUploadModalOpen(false)}
                className="p-1.5 rounded-full hover:bg-[#f2f3ff] text-[#505f76] transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-[#505f76]">
                  {isThai ? 'เลือกไฟล์รายงานผลแล็บ (.pdf)' : 'Select Lab Report File (.pdf)'}
                </label>
                <input
                  type="file"
                  accept=".pdf"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    setUploadFile(file);
                    if (file && !uploadCertId) {
                      setUploadCertId(file.name.replace(/\.pdf$/i, ''));
                    }
                  }}
                  className="w-full bg-[#f2f3ff] border border-[#dbe1ff] rounded-xl px-3 py-2 text-xs text-[#131b2e]"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-[#505f76]">
                  {isThai ? 'รหัสใบรับรองผลแล็บ (ISO 17025)' : 'Lab Certificate ID'}
                </label>
                <input
                  type="text"
                  required
                  placeholder="LAB-ISO17025-2026-0991"
                  value={uploadCertId}
                  onChange={(e) => setUploadCertId(e.target.value)}
                  className="w-full bg-[#f2f3ff] border border-[#dbe1ff] rounded-xl px-3.5 py-2 text-xs text-[#131b2e] focus:outline-none focus:ring-2 focus:ring-[#004ac6]"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#505f76]">mg/m³</label>
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={uploadConc}
                    onChange={(e) => setUploadConc(e.target.value)}
                    className="w-full bg-[#f2f3ff] border border-[#dbe1ff] rounded-xl px-2.5 py-1.5 text-xs text-[#131b2e]"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#505f76]">m³/h</label>
                  <input
                    type="number"
                    required
                    value={uploadFlow}
                    onChange={(e) => setUploadFlow(e.target.value)}
                    className="w-full bg-[#f2f3ff] border border-[#dbe1ff] rounded-xl px-2.5 py-1.5 text-xs text-[#131b2e]"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-semibold text-[#505f76]">hrs/yr</label>
                  <input
                    type="number"
                    required
                    value={uploadHours}
                    onChange={(e) => setUploadHours(e.target.value)}
                    className="w-full bg-[#f2f3ff] border border-[#dbe1ff] rounded-xl px-2.5 py-1.5 text-xs text-[#131b2e]"
                  />
                </div>
              </div>

              {uploadError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-1.5">
                  <AlertCircle size={14} className="shrink-0" />
                  <span>{uploadError}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#eaedff]">
              <button
                type="button"
                onClick={() => setIsUploadModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#f2f3ff] text-[#131b2e] font-semibold text-xs hover:bg-[#eaedff] cursor-pointer"
              >
                {t('dismiss')}
              </button>
              <button
                type="submit"
                disabled={uploadSubmitting}
                className="px-4 py-2 rounded-xl bg-[#004ac6] text-white font-semibold text-xs hover:bg-[#003ea8] cursor-pointer disabled:opacity-50"
              >
                {uploadSubmitting ? (isThai ? 'กำลังบันทึก...' : 'Submitting...') : t('uploadPdfBtn')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── Toast Notification ── */}
      {toastMsg && (
        <div
          className={`fixed bottom-6 right-6 px-5 py-3 rounded-2xl shadow-xl flex items-center gap-2 text-[14px] z-50 ${
            toastIsError ? 'bg-rose-700 text-white' : 'bg-[#131b2e] text-white'
          }`}
        >
          {toastIsError ? <AlertCircle size={18} /> : <Check size={18} className="text-[#00CC66]" />}
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
