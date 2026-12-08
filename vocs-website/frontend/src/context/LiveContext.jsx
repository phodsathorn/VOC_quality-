import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from './AuthContext';
import apiClient from '../services/apiClient';

const VISIBLE_POLL_MS = 3000;
const HIDDEN_POLL_MS = 30000;
const LATEST_ENDPOINT =
  '/api/dashboard/latest?box_id=BOX-001&include_alerts=true&include_devices=true&include_maintenance=true';

const LiveContext = createContext(null);

function deriveDeviceOnline(liveData, devices) {
  if (liveData && typeof liveData === 'object') {
    const online = liveData.is_online ?? ((liveData.status || '').toUpperCase() === 'ONLINE');
    const stale = liveData.is_stale ?? !online;
    return Boolean(online && !stale);
  }
  if (Array.isArray(devices) && devices.length > 0) {
    return devices.some((d) => {
      const online = d.is_online ?? ((d.status || '').toUpperCase() === 'ONLINE');
      return Boolean(online && !d.is_stale);
    });
  }
  return false;
}

export function LiveProvider({ children }) {
  const { token, user } = useAuth();
  const isAuthenticated = Boolean(token && user);

  const [liveData, setLiveData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(() => new Date());

  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshLive = useCallback(async () => {
    if (!isAuthenticated || inFlightRef.current) return null;
    inFlightRef.current = true;
    try {
      const data = await apiClient.get(LATEST_ENDPOINT);
      if (mountedRef.current) {
        setLiveData(data ?? null);
        setError(null);
        setLastUpdated(new Date());
        setLoading(false);
      }
      return data ?? null;
    } catch (err) {
      if (mountedRef.current) {
        setError(err?.message || 'Failed to load live telemetry');
        setLastUpdated(new Date());
        setLoading(false);
      }
      return null;
    } finally {
      inFlightRef.current = false;
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) {
      setLiveData(null);
      setError(null);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    refreshLive();

    let timerId = null;

    const schedulePoller = () => {
      if (timerId) clearInterval(timerId);
      const intervalMs =
        typeof document !== 'undefined' && document.visibilityState === 'hidden'
          ? HIDDEN_POLL_MS
          : VISIBLE_POLL_MS;
      timerId = setInterval(refreshLive, intervalMs);
    };

    const handleVisibilityChange = () => {
      schedulePoller();
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        refreshLive();
      }
    };

    const handleAlertsUpdated = () => {
      refreshLive();
    };

    schedulePoller();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('voc_alerts_updated', handleAlertsUpdated);
    }

    return () => {
      if (timerId) clearInterval(timerId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('voc_alerts_updated', handleAlertsUpdated);
      }
    };
  }, [isAuthenticated, refreshLive]);

  const alerts = Array.isArray(liveData?.alerts)
    ? liveData.alerts
    : Array.isArray(liveData?.active_alerts)
      ? liveData.active_alerts
      : [];
  const devices = Array.isArray(liveData?.devices) ? liveData.devices : [];
  const maintenance = liveData?.maintenance ?? null;
  const isDeviceOnline = deriveDeviceOnline(liveData, devices);

  return (
    <LiveContext.Provider
      value={{
        liveData,
        alerts,
        devices,
        maintenance,
        isDeviceOnline,
        loading,
        error,
        lastUpdated,
        refreshLive,
      }}
    >
      {children}
    </LiveContext.Provider>
  );
}

export function useLive() {
  const context = useContext(LiveContext);
  if (!context) {
    throw new Error('useLive must be used within a LiveProvider');
  }
  return context;
}

export default LiveContext;
