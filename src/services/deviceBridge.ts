'use client';

import { useEffect } from 'react';
import { create } from 'zustand';
import { useScadaStore } from '@/store/useScadaStore';
import { DeviceSnapshot, mapSnapshotToTelemetry } from './deviceApi';

export type DeviceLinkStatus = 'idle' | 'connecting' | 'live' | 'offline';

export const DEVICE_URL_STORAGE_KEY = 'pvscada.deviceBaseUrl';
export const POLL_INTERVAL_MS = 2000;
const REQUEST_TIMEOUT_MS = 3000;
/** Consecutive failed polls before the dashboard calls the device offline. */
const FAILURES_BEFORE_OFFLINE = 2;

interface DeviceLinkState {
  baseUrl: string | null;
  status: DeviceLinkStatus;
  lastOkAt: number | null;
  lastError: string | null;
  setBaseUrl: (url: string | null) => void;
  hydrate: () => void;
}

/** Accepts "192.168.1.50", "192.168.1.50:8080" or a full URL and returns a clean origin. */
export function normalizeBaseUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (!parsed.hostname) return null;
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}

function describeError(err: unknown): string {
  if (err instanceof DOMException && err.name === 'AbortError') return 'Request timed out';
  if (err instanceof Error) return err.message;
  return 'Unreachable';
}

export const useDeviceStore = create<DeviceLinkState>((set) => ({
  baseUrl: null,
  status: 'idle',
  lastOkAt: null,
  lastError: null,

  setBaseUrl: (url) => {
    if (typeof window !== 'undefined') {
      try {
        if (url) window.localStorage.setItem(DEVICE_URL_STORAGE_KEY, url);
        else window.localStorage.removeItem(DEVICE_URL_STORAGE_KEY);
      } catch {
        // Private mode or storage disabled: the link still works for this session.
      }
    }
    set({
      baseUrl: url,
      status: url ? 'connecting' : 'idle',
      lastOkAt: null,
      lastError: null,
    });
  },

  hydrate: () => {
    if (typeof window === 'undefined') return;
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(DEVICE_URL_STORAGE_KEY);
    } catch {
      stored = null;
    }
    if (!stored) return;
    const normalized = normalizeBaseUrl(stored);
    if (normalized) set({ baseUrl: normalized, status: 'connecting' });
  },
}));

/**
 * Polls the ESP32 at `baseUrl` every 2 s while a device URL is configured.
 * Live values replace the simulated ones and pause the simulation tick;
 * if the device stops answering, the labelled simulation resumes.
 */
export function useDeviceBridge() {
  const baseUrl = useDeviceStore(s => s.baseUrl);
  const hydrate = useDeviceStore(s => s.hydrate);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!baseUrl) return;

    let cancelled = false;
    let failures = 0;
    let inFlight = false;

    const poll = async () => {
      if (inFlight || cancelled) return;
      inFlight = true;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      try {
        const res = await fetch(`${baseUrl}/api`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const snapshot = (await res.json()) as DeviceSnapshot;
        if (cancelled) return;

        failures = 0;
        const mapped = mapSnapshotToTelemetry(snapshot, baseUrl);
        useScadaStore.setState({
          telemetry: mapped,
          // The diagram follows the device's confirmed topology, not the simulation's.
          activeTopology: mapped.topology,
          isPlaying: false,
        });
        useDeviceStore.setState({ status: 'live', lastOkAt: Date.now(), lastError: null });
      } catch (err) {
        if (cancelled) return;
        failures += 1;
        if (failures >= FAILURES_BEFORE_OFFLINE) {
          useDeviceStore.setState({ status: 'offline', lastError: describeError(err) });
          // Fall back to the simulation, which the UI labels as such.
          useScadaStore.setState({ isPlaying: true });
        }
      } finally {
        clearTimeout(timer);
        inFlight = false;
      }
    };

    useDeviceStore.setState({ status: 'connecting' });
    poll();
    const id = setInterval(poll, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [baseUrl]);
}
