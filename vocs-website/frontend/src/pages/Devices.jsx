import DeviceDrawer from "./devices/DeviceDrawer";
import DeviceTokenModal from "./devices/DeviceTokenModal";
import DiagnosticsModal from "./devices/DiagnosticsModal";
import OtaModal from "./devices/OtaModal";
import { useState, useMemo, useCallback } from 'react';
import { Wifi, RotateCcw } from 'lucide-react';
import { API } from '../config';
import apiClient from '../services/apiClient';
import { useLanguage } from '../context/LanguageContext';
import { useLive } from '../context/LiveContext';

export default function Devices() {
  const { t, lang } = useLanguage();
  const { devices: liveDevices, liveData, refreshLive } = useLive();

  const devices = useMemo(() => {
    if (!Array.isArray(liveDevices)) return [];
    return liveDevices.map((apiDev) => {
      const devId = apiDev.id || apiDev.box_id || 'BOX-001';
      const isOnline = Boolean(
        apiDev.is_online ?? ((apiDev.status || '').toUpperCase() === 'ONLINE')
      ) && !apiDev.is_stale;
      const realRssi = apiDev.wifi_rssi != null ? `${apiDev.wifi_rssi} dBm` : '—';
      const realHeap = apiDev.free_heap_kb != null ? `${apiDev.free_heap_kb} KB` : '—';
      const rawProbes = liveData?.probe_statuses;
      const probeList =
        devId === (liveData?.box_id || 'BOX-001') && rawProbes
          ? (Array.isArray(rawProbes)
              ? rawProbes.map((p) => ({
                  name: p.label || p.name || p.id,
                  status: p.status || (p.is_fault ? 'FAULT' : 'OK'),
                  isFault: Boolean(p.is_fault || p.status === 'CRITICAL' || p.status === 'WARNING'),
                }))
              : Object.entries(rawProbes).map(([key, p]) => ({
                  name: p?.label || p?.name || key.toUpperCase(),
                  status: p?.status || (p?.is_fault ? 'FAULT' : 'OK'),
                  isFault: Boolean(p?.is_fault || p?.status === 'CRITICAL' || p?.status === 'WARNING'),
                })))
          : Array.isArray(apiDev.sensors)
            ? apiDev.sensors
            : [];

      return {
        id: devId,
        type: 'VOC / E-Nose Telemetry Node',
        typeTh: 'โหนดส่งสัญญาณโทรมาตร E-Nose',
        location: apiDev.location || '—',
        locationTh: apiDev.location || '—',
        status: isOnline ? 'Online' : 'Offline',
        isOnline,
        rssi: realRssi,
        rssiTh: realRssi,
        signalQuality: apiDev.wifi_rssi != null ? (apiDev.wifi_rssi > -65 ? 'Excellent' : 'Good') : '—',
        signalQualityTh: apiDev.wifi_rssi != null ? (apiDev.wifi_rssi > -65 ? 'ดีเยี่ยม' : 'ปานกลาง') : '—',
        ip: apiDev.ip_address || '—',
        ipTh: apiDev.ip_address || '—',
        voltage: apiDev.voltage != null ? `${apiDev.voltage} V` : '—',
        firmware: apiDev.firmware || '—',
        uptime: apiDev.uptime || '—',
        lastSeen: apiDev.last_seen || '—',
        lastSeenTh: apiDev.last_seen || '—',
        mqtt: isOnline ? 'Connected' : 'Disconnected',
        mqttTh: isOnline ? 'เชื่อมต่อแล้ว' : 'ขาดการเชื่อมต่อ',
        freeHeap: realHeap,
        sensors: probeList,
      };
    });
  }, [liveDevices, liveData]);

  const [selectedDeviceId, setSelectedDeviceId] = useState(null);
  const selectedDevice = useMemo(
    () => devices.find((d) => d.id === selectedDeviceId) || devices[0] || null,
    [devices, selectedDeviceId]
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [rebootingNode, setRebootingNode] = useState(null);
  const [actionFeedback, setActionFeedback] = useState(null);

  // Modals
  const [isOtaModalOpen, setIsOtaModalOpen] = useState(false);
  const [otaFile, setOtaFile] = useState(null);
  const [otaVersionInput, setOtaVersionInput] = useState('1.0.3');
  const [isUploadingOta, setIsUploadingOta] = useState(false);
  const [otaUploadSuccess, setOtaUploadSuccess] = useState(false);
  const [, setOtaUploadResult] = useState(null);
  const [otaError, setOtaError] = useState(null);
  const [otaProgress, setOtaProgress] = useState(0);
  const [otaHistory, setOtaHistory] = useState([]);

  const [isDiagModalOpen, setIsDiagModalOpen] = useState(false);
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagResult, setDiagResult] = useState(null);
  const [diagError, setDiagError] = useState(null);
  const [isTokenModalOpen, setIsTokenModalOpen] = useState(false);
  const [generatedToken, setGeneratedToken] = useState('');
  const [tokenLoading, setTokenLoading] = useState(false);
  const [tokenError, setTokenError] = useState(null);
  const [copiedToken, setCopiedToken] = useState(false);

  async function handleResetFan(nodeId) {
    setRebootingNode(nodeId);
    setActionFeedback(null);
    try {
      const data = await apiClient.post(`/api/devices/${encodeURIComponent(nodeId)}/fan-boost`, {
        action: 'FAN_NORMAL',
        duration_seconds: 30,
      });
      setActionFeedback({
        type: 'success',
        message: lang === 'TH'
          ? `ส่งคำสั่งรีเซ็ตพัดลมไปยัง ${nodeId} สำเร็จ (Command #${data?.command_id || 'queued'})`
          : `Fan reset command queued for ${nodeId} (Command #${data?.command_id || 'queued'})`,
      });
      refreshLive();
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message: err.message || (lang === 'TH' ? `ส่งคำสั่งรีเซ็ตพัดลมไปยัง ${nodeId} ไม่สำเร็จ` : `Failed to queue fan reset for ${nodeId}`),
      });
    } finally {
      setRebootingNode(null);
      setTimeout(() => setActionFeedback(null), 5000);
    }
  }

  async function fetchOtaHistory() {
    try {
      const data = await apiClient.get('/api/ota/history');
      setOtaHistory(Array.isArray(data) ? data : []);
    } catch (err) {
      console.warn('OTA history fetch notice:', err);
    }
  }

  function startOta() {
    setIsOtaModalOpen(true);
    setOtaUploadSuccess(false);
    setOtaUploadResult(null);
    setOtaError(null);
    setOtaFile(null);
    setOtaProgress(0);
    fetchOtaHistory();
  }

  async function handleRollback(targetVer) {
    if (!targetVer) return;
    const confirmMsg = lang === 'TH'
      ? `ยืนยันการถอยกลับ (Rollback) สู่เวอร์ชัน ${targetVer}?\nกล่อง ESP32 จะดึงเวอร์ชันนี้ไปแฟลชแทนเวอร์ชันปัจจุบัน`
      : `Confirm rollback to firmware version ${targetVer}?`;
    if (!window.confirm(confirmMsg)) return;

    setIsUploadingOta(true);
    setOtaError(null);
    try {
      await apiClient.post('/api/ota/rollback', { version: targetVer });
      setOtaVersionInput(targetVer);
      setOtaUploadSuccess(true);
      setOtaUploadResult({ message: `Rollback to v${targetVer} scheduled` });
      fetchOtaHistory();
      refreshLive();
    } catch (err) {
      setOtaError(err.message || 'Rollback request failed');
    } finally {
      setIsUploadingOta(false);
    }
  }

  function handleUploadFirmware(e) {
    if (e) e.preventDefault();
    if (!otaFile) {
      setOtaError(lang === 'TH' ? 'กรุณาเลือกไฟล์เฟิร์มแวร์ .bin ก่อนกดอัปโหลด' : 'Please select a .bin firmware file');
      return;
    }
    if (!otaFile.name.endsWith('.bin')) {
      setOtaError(lang === 'TH' ? 'ระบบรองรับเฉพาะไฟล์ .bin เท่านั้น (Export Compiled Binary จาก Arduino IDE)' : 'Only .bin files are supported');
      return;
    }

    setIsUploadingOta(true);
    setOtaError(null);
    setOtaUploadSuccess(false);
    setOtaProgress(0);

    const formData = new FormData();
    formData.append('file', otaFile);
    formData.append('version', otaVersionInput.trim() || '1.0.3');

    const token = localStorage.getItem('voc_auth_token') || '';
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API}/api/ota/upload`);
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const percent = Math.round((event.loaded / event.total) * 100);
        setOtaProgress(percent);
      }
    };

    xhr.onload = () => {
      setIsUploadingOta(false);
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const data = JSON.parse(xhr.responseText);
          setOtaUploadResult(data);
        } catch {
          setOtaUploadResult({});
        }
        setOtaProgress(100);
        setOtaUploadSuccess(true);
        fetchOtaHistory();
        setTimeout(refreshLive, 1500);
      } else {
        if (xhr.status === 401) {
          window.dispatchEvent(new CustomEvent('voc:auth-expired'));
        }
        try {
          const err = JSON.parse(xhr.responseText);
          const detail = Array.isArray(err.detail)
            ? err.detail.map((d) => d?.msg || JSON.stringify(d)).join(', ')
            : err.detail;
          setOtaError(detail || `Upload failed (${xhr.status})`);
        } catch {
          setOtaError(`Upload failed (${xhr.status})`);
        }
      }
    };

    xhr.onerror = () => {
      setIsUploadingOta(false);
      setOtaError(lang === 'TH' ? 'เกิดข้อผิดพลาดในการเชื่อมต่อเครือข่าย' : 'Network connection error during upload');
    };

    xhr.send(formData);
  }

  const handleGenerateToken = useCallback(async (boxId) => {
    const targetId = boxId || selectedDevice?.id || 'BOX-001';
    setTokenLoading(true);
    setTokenError(null);
    setGeneratedToken('');
    setCopiedToken(false);
    try {
      const data = await apiClient.post(`/api/devices/${encodeURIComponent(targetId)}/token`, {});
      if (data?.token) {
        setGeneratedToken(data.token);
      } else {
        setTokenError(lang === 'TH' ? 'ไม่ได้รับโทเค็นจากเซิร์ฟเวอร์' : 'No token returned from server');
      }
    } catch (err) {
      setTokenError(err.message || (lang === 'TH' ? 'สร้างโทเค็นไม่สำเร็จ' : 'Failed to generate device token'));
    } finally {
      setTokenLoading(false);
    }
  }, [selectedDevice?.id, lang]);

  function openTokenModal() {
    setIsTokenModalOpen(true);
    handleGenerateToken(selectedDevice?.id);
  }

  async function handleRunDiagnostics() {
    setDiagRunning(true);
    setDiagError(null);
    setDiagResult(null);
    try {
      const data = await apiClient.post('/api/maintenance/diagnostic', {});
      setDiagResult(data);
    } catch (err) {
      setDiagError(err.message || (lang === 'TH' ? 'ไม่สามารถรันการตรวจวินิจฉัยได้' : 'Failed to run diagnostics'));
    } finally {
      setDiagRunning(false);
    }
  }

  function handleCopyToken() {
    if (!generatedToken) return;
    navigator.clipboard.writeText(generatedToken);
    setCopiedToken(true);
    setTimeout(() => setCopiedToken(false), 2200);
  }

  return (
    <div className="flex flex-col w-full gap-8 max-w-7xl mx-auto">
      {/* ── Page Header matching Stitch AI ── */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2.5">
          <span className="w-1.5 h-6 rounded-full bg-[#004ac6] inline-block" />
          <h1 className="text-[20px] font-semibold text-[#131b2e] tracking-tight">
            {t('devices', 'Devices')}
          </h1>
        </div>
        <p className="text-[14px] text-[#434655] pl-4">
          {t('telemetryHardwareStatus', 'Telemetry hardware & connection status')}
        </p>
      </div>

      {actionFeedback && (
        <div
          className={`px-4 py-3 rounded-2xl border text-[13px] font-medium flex items-center justify-between ${
            actionFeedback.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-700'
              : 'bg-emerald-50 border-emerald-200 text-emerald-700'
          }`}
        >
          <span>{actionFeedback.message}</span>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            className="text-xs font-semibold opacity-70 hover:opacity-100 cursor-pointer ml-4"
          >
            ✕
          </button>
        </div>
      )}

      {/* ── 3 Main Device Cards Grid matching Stitch 1:1 ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
        {devices.map((d) => {
          const isSelected = drawerOpen && selectedDevice?.id === d.id;
          return (
            <div
              key={d.id}
              onClick={() => {
                setSelectedDeviceId(d.id);
                setDrawerOpen(true);
              }}
              className={`relative bg-white rounded-3xl p-6 shadow-xs hover:shadow-md transition-all duration-300 flex flex-col justify-between h-[300px] border border-[#eaedff] cursor-pointer ${
                isSelected ? 'ring-2 ring-[#004ac6] ring-offset-2 ring-offset-[#faf8ff]' : ''
              }`}
            >
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <span className="text-[14px] text-[#131b2e] font-semibold">
                    {d.id}
                  </span>
                  <div
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[12px] font-semibold ${
                      d.isOnline
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                        : 'bg-rose-50 text-rose-700 border-rose-200/80'
                    }`}
                  >
                    <span className="relative flex h-2 w-2">
                      {d.isOnline && (
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
                      )}
                      <span
                        className={`relative inline-flex rounded-full h-2 w-2 ${
                          d.isOnline ? 'bg-emerald-500' : 'bg-rose-500'
                        }`}
                      />
                    </span>
                    <span>
                      {d.isOnline ? t('online', 'Online') : t('offline', 'Offline')}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 text-[#131b2e]">
                  <Wifi
                    size={22}
                    className={d.isOnline ? 'text-emerald-600' : 'text-rose-500'}
                  />
                  <span className="text-[22px] font-semibold leading-none tracking-tight tabular-nums">
                    {lang === 'TH' ? (d.rssiTh || d.rssi) : d.rssi}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-[#f2f3ff]">
                <span className="text-[12px] text-[#505f76] font-medium">
                  {t('firmware', 'Firmware')} {d.firmware}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleResetFan(d.id);
                  }}
                  disabled={rebootingNode === d.id}
                  className="px-4 py-1.5 rounded-full bg-[#eaedff] text-[#131b2e] hover:bg-[#dbe1ff] transition-colors text-[13px] font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw
                    size={14}
                    className={rebootingNode === d.id ? 'animate-spin text-[#004ac6]' : 'text-[#505f76]'}
                  />
                  <span>
                    {rebootingNode === d.id
                      ? (lang === 'TH' ? 'กำลังรีเซ็ตพัดลม...' : 'Resetting fan...')
                      : (lang === 'TH' ? 'รีเซ็ตพัดลม' : 'Reset Fan')}
                  </span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Right-side Drawer */}
      <DeviceDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        selectedDevice={selectedDevice}
        rebootingNode={rebootingNode}
        handleReboot={handleResetFan}
        startOta={startOta}
        setIsTokenModalOpen={openTokenModal}
        setIsDiagModalOpen={setIsDiagModalOpen}
        handleRunDiagnostics={handleRunDiagnostics}
      />

      {/* Modal 1: Generate Device Token */}
      <DeviceTokenModal
        isOpen={isTokenModalOpen}
        onClose={() => setIsTokenModalOpen(false)}
        selectedDevice={selectedDevice}
        token={generatedToken}
        loading={tokenLoading}
        error={tokenError}
        onRegenerate={() => handleGenerateToken(selectedDevice?.id)}
        handleCopyToken={handleCopyToken}
        copiedToken={copiedToken}
      />

      {/* Modal 2: Hardware Self-Diagnostics */}
      <DiagnosticsModal
        isOpen={isDiagModalOpen}
        onClose={() => setIsDiagModalOpen(false)}
        selectedDevice={selectedDevice}
        diagRunning={diagRunning}
        diagResult={diagResult}
        diagError={diagError}
        handleRunDiagnostics={handleRunDiagnostics}
      />

      {/* Modal 3: Update Firmware (OTA) Real Upload Flow */}
      <OtaModal
        isOpen={isOtaModalOpen}
        onClose={() => setIsOtaModalOpen(false)}
        selectedDevice={selectedDevice}
        handleUploadFirmware={handleUploadFirmware}
        otaFile={otaFile}
        setOtaFile={setOtaFile}
        setOtaError={setOtaError}
        setOtaUploadSuccess={setOtaUploadSuccess}
        otaVersionInput={otaVersionInput}
        setOtaVersionInput={setOtaVersionInput}
        otaError={otaError}
        otaUploadSuccess={otaUploadSuccess}
        isUploadingOta={isUploadingOta}
        otaProgress={otaProgress}
        otaHistory={otaHistory}
        handleRollback={handleRollback}
      />
    </div>
  );
}
