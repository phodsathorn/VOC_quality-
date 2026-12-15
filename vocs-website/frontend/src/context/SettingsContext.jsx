import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from './AuthContext';
import apiClient from '../services/apiClient';

export const SETTINGS_STORAGE_KEY = 'voc_system_settings_v2';

export const DEFAULT_THRESHOLDS = {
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

export const DEFAULT_LINE_CONFIG = {
  token: '',
  secret: '',
  groupId: '',
};

export const DEFAULT_TELEGRAM_CONFIG = {
  botToken: '',
  chatId: '',
};

export const DEFAULT_EMAIL_CONFIG = {
  recipients: 'safety@plant-ops.com, mitchell@safety-dept.org',
  interval: 'Immediate (Real-time)',
};

export const DEFAULT_SLA = {
  warningMinutes: 10,
  criticalMinutes: 5,
};

export const DEFAULT_GENERAL_CONFIG = {
  timezone: 'Asia/Bangkok (UTC+07:00)',
  retention: '5 years (1,825 days)',
  alarmTone: 'Industrial Siren Pulse',
  volume: 75,
};

export const DEFAULT_CONFIG = {
  thresholds: DEFAULT_THRESHOLDS,
  lineConfig: DEFAULT_LINE_CONFIG,
  telegramConfig: DEFAULT_TELEGRAM_CONFIG,
  emailConfig: DEFAULT_EMAIL_CONFIG,
  sla: DEFAULT_SLA,
  generalConfig: DEFAULT_GENERAL_CONFIG,
};

function mergeConfig(base, incoming) {
  if (!incoming || typeof incoming !== 'object') return base;
  return {
    ...base,
    ...incoming,
    thresholds: incoming.thresholds ? { ...base.thresholds, ...incoming.thresholds } : base.thresholds,
    lineConfig: incoming.lineConfig ? { ...base.lineConfig, ...incoming.lineConfig } : base.lineConfig,
    telegramConfig: incoming.telegramConfig ? { ...base.telegramConfig, ...incoming.telegramConfig } : base.telegramConfig,
    emailConfig: incoming.emailConfig ? { ...base.emailConfig, ...incoming.emailConfig } : base.emailConfig,
    sla: incoming.sla ? { ...base.sla, ...incoming.sla } : base.sla,
    generalConfig: incoming.generalConfig ? { ...base.generalConfig, ...incoming.generalConfig } : base.generalConfig,
  };
}

function loadCachedSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) return mergeConfig(DEFAULT_CONFIG, JSON.parse(raw));
  } catch { /* ignore */ }
  return DEFAULT_CONFIG;
}

function persistCachedSettings(cfg) {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(cfg));
  } catch { /* ignore */ }
}

const SettingsContext = createContext(null);

export function SettingsProvider({ children }) {
  const { token, user } = useAuth();
  const isAuthenticated = Boolean(token && user);
  const canReadSettings = isAuthenticated && (user?.role === 'admin' || user?.role === 'engineer');

  const [config, setConfig] = useState(() => loadCachedSettings());
  const [activeThresholds, setActiveThresholds] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshSettings = useCallback(async () => {
    if (!canReadSettings) return null;
    setLoading(true);
    try {
      const res = await apiClient.get('/api/settings/config');
      const incoming = res?.config;
      if (mountedRef.current) {
        if (incoming && typeof incoming === 'object') {
          setConfig((prev) => {
            const next = mergeConfig(prev, incoming);
            persistCachedSettings(next);
            return next;
          });
        }
        if (res?.active_thresholds) {
          setActiveThresholds(res.active_thresholds);
        }
        setError(null);
        setLoading(false);
      }
      return res;
    } catch (err) {
      if (mountedRef.current) {
        setError(err?.message || 'Failed to load settings');
        setLoading(false);
      }
      return null;
    }
  }, [canReadSettings]);

  const updateSettings = useCallback(async (payload) => {
    const res = await apiClient.put('/api/settings/config', payload);
    const updatedCfg = res?.config || payload;
    if (mountedRef.current) {
      setConfig((prev) => {
        const next = mergeConfig(prev, updatedCfg);
        persistCachedSettings(next);
        return next;
      });
      if (res?.active_thresholds) {
        setActiveThresholds(res.active_thresholds);
      }
      setError(null);
    }
    return res;
  }, []);

  useEffect(() => {
    if (canReadSettings) {
      refreshSettings();
    } else if (!isAuthenticated) {
      setConfig(DEFAULT_CONFIG);
      setActiveThresholds(null);
      setError(null);
      setLoading(false);
    }
  }, [canReadSettings, isAuthenticated, refreshSettings]);

  return (
    <SettingsContext.Provider
      value={{
        config,
        thresholds: config.thresholds,
        sla: config.sla,
        activeThresholds,
        loading,
        error,
        refreshSettings,
        updateSettings,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const context = useContext(SettingsContext);
  if (!context) {
    throw new Error('useSettings must be used within a SettingsProvider');
  }
  return context;
}

export default SettingsContext;
