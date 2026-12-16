import React, { useState, useEffect, useCallback } from 'react';
import {
  Sliders, Bell, Users, Clock, Settings as SettingsIcon, Check, AlertCircle
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useSettings, SETTINGS_STORAGE_KEY } from '../context/SettingsContext';
import { Tabs } from '../components/ui';
import apiClient from '../services/apiClient';

import ThresholdsTab from './settings/ThresholdsTab';
import NotificationsTab from './settings/NotificationsTab';
import SlaTab from './settings/SlaTab';
import UsersTab from './settings/UsersTab';
import GeneralTab from './settings/GeneralTab';
import UserModals from './settings/UserModals';

const DEFAULT_THRESHOLDS = {
  mq3:   { name: '1. MQ-3 (GPIO 36)',      sub: 'Alcohol & Solvent',          warn: 1000, crit: 1700, duration: 15, hyst: 50,  unit: 'ADC' },
  mq135: { name: '2. MQ-135 (GPIO 39)',    sub: 'Ammonia & VOC Air',          warn: 900,  crit: 1450, duration: 15, hyst: 50,  unit: 'ADC' },
  mq2:   { name: '3. MQ-2 (GPIO 33)',      sub: 'Combustible & Smoke',        warn: 1050, crit: 1650, duration: 10, hyst: 50,  unit: 'ADC' },
  mq8:   { name: '4. MQ-8 (GPIO 34)',      sub: 'Hydrogen Gas (H2)',          warn: 1350, crit: 2000, duration: 15, hyst: 40,  unit: 'ADC' },
  tvoc:  { name: '5. CCS811 TVOC (I2C)',   sub: 'Total VOC (UBA/WHO)',        warn: 220,  crit: 660,  duration: 15, hyst: 20,  unit: 'ppb' },
  eco2:  { name: '6. CCS811 eCO2 (I2C)',   sub: 'Equivalent CO2 (ASHRAE)',    warn: 1000, crit: 2000, duration: 20, hyst: 100, unit: 'ppm' },
  pm25:  { name: '7. PMS5003 PM2.5',       sub: 'Fine Particulate (PCD 24h)', warn: 37.5, crit: 75,   duration: 10, hyst: 5,   unit: 'µg/m³' },
  mics:  { name: '8a. MiCS-6814 CO (A0)',  sub: 'CO Reducing (100k PU, ≤mV)', warn: 2250, crit: 1600, duration: 15, hyst: 50,  unit: 'mV' },
  no2:   { name: '8b. MiCS-6814 NO2 (A1)', sub: 'NO2 Oxidizing (10k PU, ≥mV)',warn: 2750, crit: 2980, duration: 15, hyst: 40,  unit: 'mV' },
  nh3:   { name: '8c. MiCS-6814 NH3 (A2)', sub: 'NH3 Reducing (100k PU, ≤mV)',warn: 1000, crit: 520,  duration: 15, hyst: 40,  unit: 'mV' },
};

const DEFAULT_LINE_CONFIG = {
  token: '',
  secret: '',
  groupId: '',
};

const DEFAULT_TELEGRAM_CONFIG = {
  botToken: '',
  chatId: '',
};

const DEFAULT_EMAIL_CONFIG = {
  recipients: 'safety@plant-ops.com, mitchell@safety-dept.org',
  interval: 'Immediate (Real-time)',
};

const DEFAULT_SLA = {
  warningMinutes: 10,
  criticalMinutes: 5,
};

const DEFAULT_GENERAL_CONFIG = {
  timezone: 'Asia/Bangkok (UTC+07:00)',
  retention: '5 years (1,825 days)',
  alarmTone: 'Industrial Siren Pulse',
  volume: 75,
};

function loadCachedSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return null;
}

export default function Settings() {
  const { t, lang } = useLanguage();
  const { config: ctxConfig, refreshSettings, updateSettings } = useSettings();

  const [activeTab, setActiveTab] = useState('thresholds');
  const [hasChanges, setHasChanges] = useState(false);
  const [saved, setSaved] = useState(false);
  const [openUserMenuId, setOpenUserMenuId] = useState(null);

  const cached = loadCachedSettings();

  // Tab 1: Thresholds (Global)
  const [thresholds, setThresholds] = useState(() => cached?.thresholds || ctxConfig?.thresholds || DEFAULT_THRESHOLDS);

  // Tab 2: Notifications
  const [lineConfig, setLineConfig] = useState(() => cached?.lineConfig || ctxConfig?.lineConfig || DEFAULT_LINE_CONFIG);
  const [telegramConfig, setTelegramConfig] = useState(() => cached?.telegramConfig || ctxConfig?.telegramConfig || DEFAULT_TELEGRAM_CONFIG);
  const [emailConfig, setEmailConfig] = useState(() => cached?.emailConfig || ctxConfig?.emailConfig || DEFAULT_EMAIL_CONFIG);

  // Tab 3: SLA
  const [sla, setSla] = useState(() => cached?.sla || ctxConfig?.sla || DEFAULT_SLA);

  // Tab 4: Users Management
  const [usersList, setUsersList] = useState([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [isAddUserModalOpen, setIsAddUserModalOpen] = useState(false);
  const [isEditRoleModalOpen, setIsEditRoleModalOpen] = useState(false);
  const [isResetPwdModalOpen, setIsResetPwdModalOpen] = useState(false);
  const [selectedUserForAction, setSelectedUserForAction] = useState(null);

  const [newUserForm, setNewUserForm] = useState({
    username: '',
    password: '',
    full_name: '',
    role: 'operator',
    site: 'Main Plant',
  });
  const [newRoleSelection, setNewRoleSelection] = useState('operator');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [userActionError, setUserActionError] = useState('');
  const [userActionLoading, setUserActionLoading] = useState(false);
  const [userActionSuccess, setUserActionSuccess] = useState('');
  const [toastError, setToastError] = useState('');

  // Tab 5: General System Config
  const [generalConfig, setGeneralConfig] = useState(() => cached?.generalConfig || DEFAULT_GENERAL_CONFIG);
  const [smtpConfigured, setSmtpConfigured] = useState(false);

  // Load persisted settings from Backend PostgreSQL on mount
  const fetchSystemConfig = useCallback(async () => {
    try {
      const res = await apiClient.get('/api/settings/config');
      if (typeof res?.smtp_configured === 'boolean') {
        setSmtpConfigured(res.smtp_configured);
      }
      const cfg = res?.config;
      if (cfg && cfg.updated_at) {
        if (cfg.thresholds) setThresholds(cfg.thresholds);
        if (cfg.lineConfig) setLineConfig(cfg.lineConfig);
        if (cfg.telegramConfig) setTelegramConfig(cfg.telegramConfig);
        if (cfg.emailConfig) setEmailConfig(cfg.emailConfig);
        if (cfg.sla) setSla(cfg.sla);
        if (cfg.generalConfig) setGeneralConfig(cfg.generalConfig);
        try {
          localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(cfg));
        } catch { /* ignore */ }
      }
    } catch {
      // Fallback to localStorage cached config
    }
  }, []);

  const fetchUsers = useCallback(async () => {
    setLoadingUsers(true);
    try {
      const data = await apiClient.get('/api/users');
      if (Array.isArray(data) && data.length > 0) {
        const formatted = data.map((u) => {
          const r = (u.role || 'operator').toLowerCase();
          return {
            id: u.id,
            username: u.username,
            name: u.full_name || u.username,
            initials: (u.full_name || u.username).slice(0, 2).toUpperCase(),
            email: `@${u.username}${u.site ? ` • ${u.site}` : ''}`,
            role: r.charAt(0).toUpperCase() + r.slice(1),
            roleTh: r === 'admin' ? 'ผู้ดูแลระบบ' : r === 'engineer' ? 'วิศวกร' : r === 'operator' ? 'พนักงาน' : 'ผู้ตรวจสอบ',
            permissions: r === 'admin' ? 'Full Control & Thresholds' : r === 'engineer' ? 'Device Management & Calibrations' : r === 'operator' ? 'Kiosk, Fan & Live Alerts' : 'Read-only & Compliance Audits',
            permissionsTh: r === 'admin' ? 'ควบคุมทุกฟังก์ชันและเกณฑ์แจ้งเตือน' : r === 'engineer' ? 'จัดการอุปกรณ์และบันทึกผลสอบเทียบ' : r === 'operator' ? 'ควบคุมพัดลมและรับทราบเหตุการณ์หน้างาน' : 'เรียกดูรายงานและตรวจสอบความปลอดภัย',
            status: u.is_active ? 'Active' : 'Inactive',
            isActive: u.is_active ?? true,
          };
        });
        setUsersList(formatted);
      }
    } catch {
      // Fallback fallback if API fails
    } finally {
      setLoadingUsers(false);
    }
  }, []);

  useEffect(() => {
    fetchUsers();
    fetchSystemConfig();
  }, [fetchUsers, fetchSystemConfig]);

  const handleSave = async () => {
    const payload = {
      thresholds,
      lineConfig,
      telegramConfig,
      emailConfig,
      sla,
      generalConfig,
      updated_at: new Date().toISOString(),
    };
    setToastError('');
    try {
      const saveRes = await updateSettings(payload);
      const savedCfg = saveRes?.config;
      if (savedCfg) {
        if (savedCfg.thresholds) setThresholds(savedCfg.thresholds);
        if (savedCfg.lineConfig) setLineConfig(savedCfg.lineConfig);
        if (savedCfg.telegramConfig) setTelegramConfig(savedCfg.telegramConfig);
        if (savedCfg.emailConfig) setEmailConfig(savedCfg.emailConfig);
        if (savedCfg.sla) setSla(savedCfg.sla);
        if (savedCfg.generalConfig) setGeneralConfig(savedCfg.generalConfig);
      }
      await refreshSettings();

      setSaved(true);
      setHasChanges(false);
      setUserActionSuccess(
        lang === 'TH'
          ? 'บันทึกและจำค่าตั้งค่าระบบลงฐานข้อมูลเรียบร้อยแล้ว ✓'
          : 'System settings saved & persisted to database ✓'
      );
      setTimeout(() => {
        setSaved(false);
        setUserActionSuccess('');
      }, 3000);
    } catch (err) {
      setToastError(
        err.message ||
          (lang === 'TH'
            ? 'บันทึกการตั้งค่าลงฐานข้อมูลไม่สำเร็จ กรุณาลองใหม่'
            : 'Failed to save settings to database. Please try again.')
      );
      setTimeout(() => setToastError(''), 4000);
    }
  };

  const handleDiscard = () => {
    const lastSaved = loadCachedSettings();
    if (lastSaved) {
      if (lastSaved.thresholds) setThresholds(lastSaved.thresholds);
      if (lastSaved.lineConfig) setLineConfig(lastSaved.lineConfig);
      if (lastSaved.telegramConfig) setTelegramConfig(lastSaved.telegramConfig);
      if (lastSaved.emailConfig) setEmailConfig(lastSaved.emailConfig);
      if (lastSaved.sla) setSla(lastSaved.sla);
      if (lastSaved.generalConfig) setGeneralConfig(lastSaved.generalConfig);
    } else {
      setThresholds(DEFAULT_THRESHOLDS);
      setLineConfig(DEFAULT_LINE_CONFIG);
      setTelegramConfig(DEFAULT_TELEGRAM_CONFIG);
      setEmailConfig(DEFAULT_EMAIL_CONFIG);
      setSla(DEFAULT_SLA);
      setGeneralConfig(DEFAULT_GENERAL_CONFIG);
    }
    setHasChanges(false);
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setUserActionLoading(true);
    setUserActionError('');
    try {
      await apiClient.post('/api/users', newUserForm);
      setIsAddUserModalOpen(false);
      setNewUserForm({ username: '', password: '', full_name: '', role: 'operator', site: 'Main Plant' });
      setUserActionSuccess(lang === 'TH' ? 'สร้างบัญชีผู้ใช้เรียบร้อยแล้ว' : 'User account created successfully');
      setTimeout(() => setUserActionSuccess(''), 3500);
      fetchUsers();
    } catch (err) {
      setUserActionError(err.message || 'Failed to create user');
    } finally {
      setUserActionLoading(false);
    }
  };

  const handleUpdateRole = async () => {
    if (!selectedUserForAction) return;
    setUserActionLoading(true);
    setUserActionError('');
    try {
      await apiClient.patch(`/api/users/${selectedUserForAction.id}`, { role: newRoleSelection });
      setIsEditRoleModalOpen(false);
      setUserActionSuccess(lang === 'TH' ? 'อัปเดตสิทธิ์เรียบร้อย' : 'Role updated successfully');
      setTimeout(() => setUserActionSuccess(''), 3500);
      fetchUsers();
    } catch (err) {
      setUserActionError(err.message || 'Failed to update role');
    } finally {
      setUserActionLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (!selectedUserForAction || !newPasswordInput) return;
    setUserActionLoading(true);
    setUserActionError('');
    try {
      await apiClient.patch(`/api/users/${selectedUserForAction.id}`, { password: newPasswordInput });
      setIsResetPwdModalOpen(false);
      setNewPasswordInput('');
      setUserActionSuccess(lang === 'TH' ? 'รีเซ็ตรหัสผ่านสำเร็จ' : 'Password reset successfully');
      setTimeout(() => setUserActionSuccess(''), 3500);
      fetchUsers();
    } catch (err) {
      setUserActionError(err.message || 'Failed to reset password');
    } finally {
      setUserActionLoading(false);
    }
  };

  const handleDeactivateUser = async (u) => {
    if (!window.confirm(lang === 'TH' ? `ยืนยันระงับบัญชี ${u.name}?` : `Suspend user ${u.name}?`)) return;
    setToastError('');
    try {
      await apiClient.delete(`/api/users/${u.id}`);
      setUserActionSuccess(lang === 'TH' ? 'ระงับบัญชีผู้ใช้แล้ว' : 'User suspended');
      setTimeout(() => setUserActionSuccess(''), 3500);
      fetchUsers();
    } catch (err) {
      setToastError(err.message || (lang === 'TH' ? 'ระงับบัญชีผู้ใช้ไม่สำเร็จ' : 'Failed to suspend user'));
      setTimeout(() => setToastError(''), 4000);
    }
  };

  const handleReactivateUser = async (u) => {
    setToastError('');
    try {
      await apiClient.patch(`/api/users/${u.id}`, { is_active: true });
      setUserActionSuccess(lang === 'TH' ? 'เปิดใช้งานบัญชีผู้ใช้แล้ว ✓' : 'User reactivated ✓');
      setTimeout(() => setUserActionSuccess(''), 3500);
      fetchUsers();
    } catch (err) {
      setToastError(err.message || (lang === 'TH' ? 'เปิดใช้งานบัญชีไม่สำเร็จ' : 'Failed to reactivate user'));
      setTimeout(() => setToastError(''), 4000);
    }
  };

  const tabOptions = [
    { id: 'thresholds', label: lang === 'TH' ? 'เกณฑ์แจ้งเตือน' : t('thresholds', 'Thresholds'), icon: Sliders },
    { id: 'notifications', label: lang === 'TH' ? 'การแจ้งเตือน' : t('notifications', 'Notifications'), icon: Bell },
    { id: 'sla', label: lang === 'TH' ? 'เวลาตอบสนอง (SLA)' : t('responseSla', 'Response SLA'), icon: Clock },
    { id: 'users', label: lang === 'TH' ? 'ผู้ใช้งาน' : t('users', 'Users'), icon: Users },
    { id: 'general', label: lang === 'TH' ? 'ทั่วไป' : t('general', 'General'), icon: SettingsIcon },
  ];

  return (
    <div className="flex flex-col gap-6 max-w-6xl mx-auto w-full pb-20">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold text-[#131b2e] tracking-tight">
            {lang === 'TH' ? 'การตั้งค่าระบบ' : t('settingsTitle', 'System Configuration')}
          </h1>
          <p className="text-[14px] text-[#505f76] mt-1">
            {lang === 'TH'
              ? 'จัดการเกณฑ์เตือนเซนเซอร์ การแจ้งเตือน กฎการยกระดับเหตุการณ์ และบัญชีผู้ใช้งาน'
              : t('settingsSubtitle', 'Manage sensors, threshold parameters, escalation rules, and hardware alerting.')}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <Tabs tabs={tabOptions} activeTab={activeTab} onChange={setActiveTab} />

      {/* Tab Panels */}
      {activeTab === 'thresholds' && (
        <ThresholdsTab
          thresholds={thresholds}
          setThresholds={setThresholds}
          setHasChanges={setHasChanges}
        />
      )}

      {activeTab === 'notifications' && (
        <NotificationsTab
          lineConfig={lineConfig}
          setLineConfig={setLineConfig}
          telegramConfig={telegramConfig}
          setTelegramConfig={setTelegramConfig}
          emailConfig={emailConfig}
          setEmailConfig={setEmailConfig}
          smtpConfigured={smtpConfigured}
          setHasChanges={setHasChanges}
        />
      )}

      {activeTab === 'sla' && (
        <SlaTab sla={sla} setSla={setSla} setHasChanges={setHasChanges} />
      )}

      {activeTab === 'users' && (
        <UsersTab
          usersList={usersList}
          loadingUsers={loadingUsers}
          openUserMenuId={openUserMenuId}
          setOpenUserMenuId={setOpenUserMenuId}
          setIsAddUserModalOpen={setIsAddUserModalOpen}
          setUserActionError={setUserActionError}
          setSelectedUserForAction={setSelectedUserForAction}
          setNewRoleSelection={setNewRoleSelection}
          setIsEditRoleModalOpen={setIsEditRoleModalOpen}
          setNewPasswordInput={setNewPasswordInput}
          setIsResetPwdModalOpen={setIsResetPwdModalOpen}
          handleDeactivateUser={handleDeactivateUser}
          handleReactivateUser={handleReactivateUser}
        />
      )}

      {activeTab === 'general' && (
        <GeneralTab
          generalConfig={generalConfig}
          setGeneralConfig={setGeneralConfig}
          setHasChanges={setHasChanges}
        />
      )}

      {/* Floating Save Bar */}
      {hasChanges && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-white/95 backdrop-blur-xl border border-[#c3c6d7] rounded-full px-6 py-3 shadow-xl flex items-center justify-between gap-6">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#004ac6] opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#004ac6]" />
            </span>
            <span className="text-[13px] font-medium text-[#131b2e] whitespace-nowrap">
              {t('unsavedChanges', 'Unsaved changes pending')}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDiscard}
              className="px-4 py-1.5 rounded-full border border-[#c3c6d7] hover:bg-[#eaedff] text-[#131b2e] text-[13px] font-medium transition-colors cursor-pointer"
            >
              {t('discard', 'Discard')}
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-5 py-1.5 rounded-full bg-[#004ac6] hover:bg-[#003ea8] text-white font-medium text-[13px] shadow-sm transition-all cursor-pointer"
            >
              <Check size={16} />
              <span>{saved ? t('saved', 'Saved') : t('save', 'Save')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Toast */}
      {userActionSuccess && (
        <div className="fixed top-20 right-8 z-50 bg-[#004ac6] text-white px-5 py-3 rounded-2xl shadow-xl flex items-center gap-3 animate-in fade-in slide-in-from-top-4 duration-200">
          <Check size={18} />
          <span className="text-[13px] font-medium">{userActionSuccess}</span>
        </div>
      )}

      {toastError && (
        <div className="fixed top-20 right-8 z-50 bg-rose-700 text-white px-5 py-3 rounded-2xl shadow-xl flex items-center gap-3 animate-in fade-in slide-in-from-top-4 duration-200">
          <AlertCircle size={18} />
          <span className="text-[13px] font-medium">{toastError}</span>
        </div>
      )}

      {/* User Modals */}
      <UserModals
        isAddUserModalOpen={isAddUserModalOpen}
        setIsAddUserModalOpen={setIsAddUserModalOpen}
        newUserForm={newUserForm}
        setNewUserForm={setNewUserForm}
        handleCreateUser={handleCreateUser}
        isEditRoleModalOpen={isEditRoleModalOpen}
        setIsEditRoleModalOpen={setIsEditRoleModalOpen}
        selectedUserForAction={selectedUserForAction}
        newRoleSelection={newRoleSelection}
        setNewRoleSelection={setNewRoleSelection}
        handleUpdateRole={handleUpdateRole}
        isResetPwdModalOpen={isResetPwdModalOpen}
        setIsResetPwdModalOpen={setIsResetPwdModalOpen}
        newPasswordInput={newPasswordInput}
        setNewPasswordInput={setNewPasswordInput}
        handleResetPassword={handleResetPassword}
        userActionLoading={userActionLoading}
        userActionError={userActionError}
      />
    </div>
  );
}
