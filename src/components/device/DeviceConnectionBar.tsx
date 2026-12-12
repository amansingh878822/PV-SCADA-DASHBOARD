'use client';

import React, { useEffect, useState } from 'react';
import { Button, Input, Tag } from 'antd';
import { useDeviceStore, normalizeBaseUrl } from '@/services/deviceBridge';

const STATUS_META: Record<string, { text: string; color: string }> = {
  idle: { text: 'NO DEVICE', color: 'default' },
  connecting: { text: 'CONNECTING…', color: 'processing' },
  live: { text: 'LIVE', color: 'green' },
  offline: { text: 'OFFLINE', color: 'red' },
};

export default function DeviceConnectionBar() {
  const baseUrl = useDeviceStore(s => s.baseUrl);
  const status = useDeviceStore(s => s.status);
  const lastError = useDeviceStore(s => s.lastError);
  const setBaseUrl = useDeviceStore(s => s.setBaseUrl);

  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [httpsPage, setHttpsPage] = useState(false);

  useEffect(() => {
    setDraft(baseUrl ?? '');
  }, [baseUrl]);

  useEffect(() => {
    setHttpsPage(window.location.protocol === 'https:');
  }, []);

  const connect = () => {
    const normalized = normalizeBaseUrl(draft);
    if (!normalized) {
      setError('Enter the IP shown in the Serial Monitor, for example 192.168.1.50');
      return;
    }
    setError(null);
    setBaseUrl(normalized);
  };

  const disconnect = () => {
    setError(null);
    setBaseUrl(null);
  };

  const meta = STATUS_META[status] ?? STATUS_META.idle;
  const blockedByMixedContent = httpsPage && !!baseUrl && baseUrl.startsWith('http://');

  return (
    <div className="rv-card" style={{ padding: 16, marginBottom: 20 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
        <div style={{ minWidth: 210 }}>
          <div className="rv-label">ESP32 device</div>
          <div style={{ fontSize: '0.78rem', color: '#5a6a7a', marginTop: 2 }}>
            Polls <code>GET /api</code> every 2 s
          </div>
        </div>

        <Input
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onPressEnter={connect}
          placeholder="192.168.1.50"
          style={{ width: 240 }}
          allowClear
        />

        {baseUrl ? (
          <Button onClick={disconnect}>Disconnect</Button>
        ) : (
          <Button type="primary" onClick={connect}>
            Connect
          </Button>
        )}

        <Tag color={meta.color} style={{ marginLeft: 4 }}>
          {meta.text}
        </Tag>

        {baseUrl && (
          <span style={{ fontFamily: 'monospace', fontSize: '0.75rem', color: '#5a6a7a' }}>{baseUrl}/api</span>
        )}
      </div>

      {error && (
        <div style={{ marginTop: 10, fontSize: '0.78rem', color: '#dc2626' }}>{error}</div>
      )}

      {status === 'offline' && lastError && (
        <div style={{ marginTop: 10, fontSize: '0.78rem', color: '#dc2626' }}>
          Device unreachable ({lastError}). Showing the labelled simulation until it answers.
        </div>
      )}

      {blockedByMixedContent && (
        <div style={{ marginTop: 10, fontSize: '0.78rem', color: '#b45309' }}>
          This page is served over HTTPS, so the browser will block a plain <code>http://</code> device URL. Run the
          dashboard locally (<code>npm run dev</code>) to talk to the ESP32 directly.
        </div>
      )}

      {!baseUrl && (
        <div style={{ marginTop: 10, fontSize: '0.78rem', color: '#5a6a7a' }}>
          No device configured: every value below is simulated. Open the Serial Monitor at 115200 baud to read the
          ESP32&apos;s IP address, then paste it here.
        </div>
      )}
    </div>
  );
}
