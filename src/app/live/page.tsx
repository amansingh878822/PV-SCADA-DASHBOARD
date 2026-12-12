'use client';

import React, { useEffect } from 'react';
import ScadaLayout from '@/components/layout/ScadaLayout';
import DeviceConnectionBar from '@/components/device/DeviceConnectionBar';
import { useScadaStore } from '@/store/useScadaStore';
import { useDeviceStore } from '@/services/deviceBridge';
import { Table, Tag } from 'antd';

/** Renders "—" for values the device does not send, instead of inventing one. */
function fmt(value: number, digits: number): string {
  return Number.isFinite(value) ? value.toFixed(digits) : '—';
}

function fmtUnit(value: number, digits: number, unit: string): string {
  return Number.isFinite(value) ? `${value.toFixed(digits)} ${unit}` : '—';
}

export default function LivePage() {
  const { telemetry, nextTick, isPlaying } = useScadaStore();
  const linkStatus = useDeviceStore(s => s.status);
  const baseUrl = useDeviceStore(s => s.baseUrl);

  useEffect(() => {
    if (!isPlaying) return;
    const id = setInterval(() => nextTick(), 1000);
    return () => clearInterval(id);
  }, [isPlaying, nextTick]);

  const qColor: Record<string, string> = { GOOD: 'green', BAD: 'red', STALE: 'orange', SIMULATED: 'blue', UNCERTAIN: 'gold' };

  const columns = [
    { title: 'Module', dataIndex: 'id', key: 'id', render: (v: string) => <strong>{v}</strong> },
    { title: 'Voltage (V)', dataIndex: 'voltage', key: 'v', render: (v: number) => fmt(v, 2) },
    { title: 'Current (A)', dataIndex: 'current', key: 'i', render: (v: number) => fmt(v, 3) },
    { title: 'Power (W)', dataIndex: 'power', key: 'p', render: (v: number) => fmt(v, 3) },
    { title: 'Expected (W)', dataIndex: 'expectedPower', key: 'ep', render: (v: number) => fmt(v, 3) },
    { title: 'Health Index', dataIndex: 'healthIndex', key: 'hi', render: (v: number) => {
      if (!Number.isFinite(v)) return <span style={{ color: '#8a97a3' }}>—</span>;
      const pct = (v * 100).toFixed(0);
      return <span style={{ color: v < 0.75 ? '#dc2626' : '#16a34a', fontWeight: 700 }}>{pct}%</span>;
    }},
    { title: 'Temperature (°C)', dataIndex: 'temperature', key: 't', render: (v: number) => fmt(v, 1) },
    { title: 'Irradiance (W/m²)', dataIndex: 'irradiance', key: 'ir', render: (v: number) => fmt(v, 0) },
    { title: 'Status', dataIndex: 'status', key: 'st', render: (v: string) => {
      const colorMap: Record<string, string> = { HEALTHY: 'green', SHADED: 'orange', CRITICAL: 'red', SENSOR_FAULT: 'red', DEGRADED: 'orange', OFF: 'default' };
      return <Tag color={colorMap[v] || 'default'}>{v}</Tag>;
    }},
    { title: 'Data Quality', dataIndex: 'quality', key: 'q', render: (v: string) => <Tag color={qColor[v] || 'default'}>{v}</Tag> },
    { title: 'Source', dataIndex: 'src', key: 'src', render: (v: string) => <span style={{ fontFamily: 'monospace', fontSize: '0.72rem' }}>{v}</span> },
  ];

  // The badge states exactly where the numbers come from.
  const badge = (() => {
    if (linkStatus === 'live') {
      return {
        text: `LIVE • ${telemetry.deviceId} • Updated ${new Date(telemetry.timestamp).toLocaleTimeString()}`,
        color: '#166534',
        background: '#E8F5E9',
        border: '1px solid #A5D6A7',
      };
    }
    if (linkStatus === 'offline') {
      return {
        text: `DEVICE OFFLINE • ${baseUrl ?? 'no URL'} • showing simulation`,
        color: '#b91c1c',
        background: '#FFEBEE',
        border: '1px solid #FFCDD2',
      };
    }
    if (linkStatus === 'connecting') {
      return {
        text: 'CONNECTING TO DEVICE…',
        color: '#1d4ed8',
        background: '#E3F2FD',
        border: '1px solid #BBDEFB',
      };
    }
    return {
      text: `SIMULATED • no device configured • Updated ${new Date(telemetry.timestamp).toLocaleTimeString()}`,
      color: '#E65100',
      background: '#FFF8E1',
      border: '1px solid #FFE082',
    };
  })();

  const subtitle =
    linkStatus === 'live'
      ? 'Live per-module measurements from the ESP32.'
      : linkStatus === 'offline'
        ? 'ESP32 unreachable — simulated values until it answers.'
        : 'Simulated values. Connect your ESP32 below to show real data.';

  return (
    <ScadaLayout>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: '1.4rem', fontWeight: 700, color: '#0f1923' }}>Live SCADA Telemetry</h1>
        <p style={{ color: '#5a6a7a', fontSize: '0.85rem' }}>{subtitle}</p>
      </div>

      <DeviceConnectionBar />

      {/* Array Summary */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 14, marginBottom: 20 }}>
        {[
          { label: 'Topology', val: telemetry.topology, mono: true },
          { label: 'Total Power', val: fmtUnit(telemetry.totalPower, 2, 'W') },
          { label: 'Bus Voltage', val: fmtUnit(telemetry.totalVoltage, 2, 'V') },
          { label: 'Bus Current', val: fmtUnit(telemetry.totalCurrent, 3, 'A') },
          { label: 'Efficiency', val: fmtUnit(telemetry.arrayEfficiency, 1, '%') },
        ].map(m => (
          <div key={m.label} className="rv-card" style={{ padding: 16 }}>
            <div className="rv-label">{m.label}</div>
            <div style={{ fontFamily: m.mono ? 'monospace' : undefined, fontWeight: 700, fontSize: '1.15rem', color: '#0f1923', marginTop: 4 }}>{m.val}</div>
          </div>
        ))}
      </div>

      <div className="rv-card" style={{ padding: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div className="rv-section-title">Panel Telemetry Table</div>
          <span
            className="rv-sim-badge"
            style={{ color: badge.color, background: badge.background, border: badge.border }}
          >
            {badge.text}
          </span>
        </div>
        <Table
          dataSource={telemetry.panels}
          columns={columns}
          rowKey="id"
          pagination={false}
          size="small"
          scroll={{ x: 900 }}
          rowClassName={(r: any) => r.status === 'SHADED' ? 'ant-table-row-warning' : r.quality === 'BAD' ? 'ant-table-row-error' : ''}
        />
      </div>

      {/* Controller info */}
      <div className="rv-card" style={{ padding: 20, marginTop: 16 }}>
        <div className="rv-section-title" style={{ marginBottom: 12 }}>Controller Status</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
          {[
            { label: 'Device ID', val: telemetry.deviceId },
            { label: 'Comms Health', val: telemetry.commsHealth, color: telemetry.commsHealth === 'CONNECTED' ? '#16a34a' : '#dc2626' },
            { label: 'Last Seen', val: `${(telemetry.lastSeenMsAgo / 1000).toFixed(1)}s ago` },
            { label: 'Data Source', val: telemetry.isSimulated ? 'SIMULATED' : 'LIVE DEVICE' },
          ].map(m => (
            <div key={m.label} style={{ background: '#f5f7fa', borderRadius: 8, padding: 12 }}>
              <div className="rv-label" style={{ marginBottom: 4 }}>{m.label}</div>
              <div style={{ fontFamily: 'monospace', fontWeight: 600, fontSize: '0.8rem', color: m.color || '#1e2d3d' }}>{m.val}</div>
            </div>
          ))}
        </div>
      </div>
    </ScadaLayout>
  );
}
