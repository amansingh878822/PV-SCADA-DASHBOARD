'use client';

/**
 * Shared REVARQ UI components — Solar Admin visual language
 * KPI cards, donut, per-panel live grid, topology timeline, command panel
 */

import React, { useRef, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { Button, Modal, Select, Skeleton, Tag, Tooltip } from 'antd';
import { ThunderboltOutlined, ReloadOutlined, CheckCircleOutlined, WarningOutlined, CloseCircleOutlined, ClockCircleOutlined } from '@ant-design/icons';
import { useScadaStore } from '@/store/useScadaStore';
import { SimulationEngine } from '@/services/simulationEngine';
import { TopologyType } from '@/types/scada';

const ReactECharts = dynamic(() => import('echarts-for-react'), { ssr: false });

// ─── Utility: animated number count-up ─────────────────────────────────────
export function AnimatedNumber({
  value, decimals = 2, unit = '', className = '',
}: { value: number; decimals?: number; unit?: string; className?: string }) {
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(value);
  const [animating, setAnimating] = useState(false);

  useEffect(() => {
    if (Math.abs(value - prevRef.current) < 0.001) return;
    setAnimating(true);
    const diff = value - prevRef.current;
    const steps = 12;
    let step = 0;
    const id = setInterval(() => {
      step++;
      setDisplay(prevRef.current + (diff * step) / steps);
      if (step >= steps) {
        clearInterval(id);
        setDisplay(value);
        prevRef.current = value;
        setTimeout(() => setAnimating(false), 200);
      }
    }, 25);
    return () => clearInterval(id);
  }, [value]);

  return (
    <span className={`${animating ? 'rv-count-animate' : ''} ${className}`}>
      {display.toFixed(decimals)}{unit}
    </span>
  );
}

// ─── KPI Card — matches Solar Admin large production/consumed cards ─────────
export function KpiCard({
  label, value, unit, decimals = 2, icon, iconBg, iconColor,
  statusPill, change, loading = false, onClick,
}: {
  label: string;
  value: number | string;
  unit?: string;
  decimals?: number;
  icon?: React.ReactNode;
  iconBg?: string;
  iconColor?: string;
  statusPill?: React.ReactNode;
  change?: { val: string; positive: boolean };
  loading?: boolean;
  onClick?: () => void;
}) {
  return (
    <div className="rv-kpi-card" onClick={onClick} style={{ cursor: onClick ? 'pointer' : undefined }}>
      {loading ? (
        <Skeleton active paragraph={{ rows: 2 }} />
      ) : (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 }}>
            <span className="rv-label">{label}</span>
            {icon && (
              <div className="rv-kpi-icon" style={{ background: iconBg ?? '#E8F7F2' }}>
                <span style={{ color: iconColor ?? '#1BA97F', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {icon}
                </span>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, marginBottom: 8 }}>
            {typeof value === 'number'
              ? <span className="rv-metric-xl"><AnimatedNumber value={value} decimals={decimals} /></span>
              : <span className="rv-metric-xl">{value}</span>
            }
            {unit && <span className="rv-metric-unit" style={{ marginBottom: 6 }}>{unit}</span>}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            {statusPill}
            {change && (
              <span style={{ fontSize: '0.72rem', fontWeight: 700, color: change.positive ? '#1BA97F' : '#F44336' }}>
                {change.positive ? '▲' : '▼'} {change.val}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ─── Panel Status Donut — replaces Solar Admin "Exported/Selfuse" donut ─────
export function PanelStatusDonut({ panels }: { panels: any[] }) {
  const healthy = panels.filter(p => p.status === 'HEALTHY').length;
  const shaded  = panels.filter(p => p.status === 'SHADED').length;
  const fault   = panels.filter(p => p.quality === 'BAD' || p.status === 'SENSOR_FAULT').length;
  const total   = panels.length;

  const option = {
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'item',
      formatter: '{b}: {c} modules ({d}%)',
      backgroundColor: '#ffffff',
      borderColor: '#E8EEF4',
      textStyle: { color: '#3D5166', fontSize: 12 },
    },
    legend: {
      orient: 'vertical', right: 10, top: 'center',
      textStyle: { fontSize: 12, color: '#7A90A7' },
      icon: 'circle', itemWidth: 10, itemHeight: 10,
    },
    series: [{
      type: 'pie',
      radius: ['52%', '78%'],
      center: ['38%', '50%'],
      avoidLabelOverlap: false,
      label: {
        show: true, position: 'center',
        formatter: () => `${total}\nPanels`,
        fontSize: 16, fontWeight: 700, color: '#1E2A38',
        lineHeight: 22,
      },
      emphasis: {
        label: { show: true, fontSize: 18 },
        scale: true, scaleSize: 4,
      },
      labelLine: { show: false },
      data: [
        { value: healthy, name: 'Active',  itemStyle: { color: '#1BA97F' } },
        { value: shaded,  name: 'Shaded',  itemStyle: { color: '#FFA726' } },
        { value: fault,   name: 'Fault',   itemStyle: { color: '#F44336' } },
      ].filter(d => d.value > 0),
      itemStyle: { borderRadius: 4, borderColor: '#ffffff', borderWidth: 2 },
      animationType: 'expansion',
      animationDuration: 600,
    }],
  };

  return <ReactECharts option={option} style={{ height: 200 }} />;
}

// ─── Per-Panel Live Readings Grid ──────────────────────────────────────────
export function PanelLiveGrid({ panels, selectedId, onSelect }: {
  panels: any[]; selectedId: string | null; onSelect: (id: string | null) => void;
}) {
  const cols = [
    { label: 'Module', key: 'id' },
    { label: 'Voltage (V)', key: 'voltage', decimals: 2 },
    { label: 'Current (A)', key: 'current', decimals: 3 },
    { label: 'Power (W)', key: 'power', decimals: 3 },
    { label: 'Temp (°C)', key: 'temperature', decimals: 1 },
    { label: 'Health', key: 'healthIndex' },
    { label: 'Status', key: 'status' },
  ];

  return (
    <div style={{ overflowX: 'auto' }}>
      {/* Header */}
      <div style={{ display: 'grid', gridTemplateColumns: '80px 1fr 1fr 1fr 1fr 100px 110px', gap: 8, padding: '8px 16px', background: '#F5F7FA', borderRadius: '8px 8px 0 0', borderBottom: '2px solid #E8EEF4' }}>
        {cols.map(c => (
          <div key={c.key} className="rv-label" style={{ fontSize: '0.68rem' }}>{c.label}</div>
        ))}
      </div>

      {/* Rows */}
      {panels.map(p => {
        const isFault  = p.quality === 'BAD' || p.status === 'SENSOR_FAULT';
        const isShaded = p.status === 'SHADED';
        const isSel    = selectedId === p.id;
        // The device does not report a health index: show unknown, never a fabricated number.
        const hi       = Number.isFinite(p.healthIndex) ? Math.round(p.healthIndex * 100) : null;

        return (
          <div
            key={p.id}
            onClick={() => onSelect(isSel ? null : p.id)}
            style={{
              display: 'grid',
              gridTemplateColumns: '80px 1fr 1fr 1fr 1fr 100px 110px',
              gap: 8,
              padding: '10px 16px',
              borderBottom: '1px solid #EDF1F6',
              cursor: 'pointer',
              transition: 'background 0.15s',
              background: isSel ? '#E8F7F2' : isFault ? '#FFF5F5' : isShaded ? '#FFF8F0' : 'white',
              borderLeft: `3px solid ${isFault ? '#F44336' : isShaded ? '#FFA726' : isSel ? '#1BA97F' : 'transparent'}`,
              animation: isFault ? 'rv-fault-flash 1.5s ease 3' : undefined,
            }}
          >
            <div style={{ fontWeight: 800, color: '#1E2A38', fontSize: '0.85rem' }}>{p.id}</div>
            <div style={{ fontFamily: 'monospace', fontSize: '0.82rem' }}><AnimatedNumber value={p.voltage} decimals={2} /></div>
            <div style={{ fontFamily: 'monospace', fontSize: '0.82rem' }}><AnimatedNumber value={p.current} decimals={3} /></div>
            <div style={{ fontFamily: 'monospace', fontSize: '0.82rem', fontWeight: 600, color: isFault ? '#F44336' : isShaded ? '#E65100' : '#1E2A38' }}>
              <AnimatedNumber value={p.power} decimals={3} />
            </div>
            <div style={{ fontFamily: 'monospace', fontSize: '0.82rem' }}>
              {Number.isFinite(p.temperature) ? <AnimatedNumber value={p.temperature} decimals={1} /> : '—'}
            </div>

            {/* Health mini bar */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <div style={{ flex: 1, height: 5, background: '#EDF1F6', borderRadius: 3, overflow: 'hidden' }}>
                {hi !== null && (
                  <div style={{ height: '100%', width: `${hi}%`, borderRadius: 3, background: hi >= 85 ? '#1BA97F' : hi >= 65 ? '#FFA726' : '#F44336' }} />
                )}
              </div>
              <span style={{ fontSize: '0.72rem', fontWeight: 700, color: hi === null ? '#A8BDD0' : hi >= 85 ? '#1BA97F' : hi >= 65 ? '#E65100' : '#F44336', width: 30 }}>
                {hi === null ? '—' : `${hi}%`}
              </span>
            </div>

            {/* Status tag */}
            <div>
              <span style={{
                padding: '2px 8px', borderRadius: 10, fontSize: '0.65rem', fontWeight: 700,
                background: isFault ? '#FFEBEE' : isShaded ? '#FFF3E0' : '#E8F7F2',
                color: isFault ? '#C62828' : isShaded ? '#E65100' : '#158A68',
              }}>
                {isFault ? 'FAULT' : isShaded ? 'SHADED' : 'HEALTHY'}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── Power Trend Chart (time-range filtered) ────────────────────────────────
type TimeRange = 'LIVE' | '1D' | '7D' | '1M' | '1Y';

const RANGE_LABEL: Record<TimeRange, string> = {
  LIVE: 'live tail',
  '1D': 'hourly, today',
  '7D': 'daily, last 7 days',
  '1M': 'daily, last 30 days',
  '1Y': 'monthly, last 12 months',
};

export function PowerTrendChart({ powerHistory, tick }: { powerHistory: { t: number; power: number; efficiency: number }[]; tick: number }) {
  const [range, setRange] = useState<TimeRange>('LIVE');

  // LIVE reads the streaming tail; every other range is its own bucketed
  // series from the solar model, so the buttons show genuinely different data.
  const series = range === 'LIVE'
    ? powerHistory.map(h => ({
        label: new Date(h.t).toLocaleTimeString('en-GB', { hour12: false }),
        power: h.power,
        efficiency: h.efficiency,
      }))
    : SimulationEngine.rangeSeries(range, tick);

  const labels = series.map(s => s.label);

  const option = {
    backgroundColor: 'transparent',
    animation: true, animationDuration: 300, animationEasing: 'cubicOut',
    grid: { top: 34, right: 58, bottom: 30, left: 50 },
    tooltip: {
      trigger: 'axis', axisPointer: { type: 'cross', lineStyle: { color: '#12805C', width: 1 } },
      backgroundColor: '#ffffff', borderColor: '#DDE5EC',
      textStyle: { color: '#33475B', fontSize: 12 },
      formatter: (params: any[]) => params.map(p =>
        `${p.marker} <span style="font-weight:600">${p.seriesName}</span>: ${Number(p.value).toFixed(2)} ${p.seriesName === 'Efficiency' ? '%' : 'W'}`
      ).join('<br/>'),
    },
    legend: {
      top: 0, right: 0, textStyle: { fontSize: 11, color: '#5B6B7A' },
      icon: 'roundRect', itemWidth: 12, itemHeight: 6,
    },
    xAxis: {
      data: labels,
      axisLabel: { color: '#8494A3', fontSize: 9, rotate: series.length > 12 ? 40 : 0, interval: series.length > 30 ? 4 : 'auto' },
      axisLine: { lineStyle: { color: '#E4EAF0' } },
      splitLine: { show: false },
    },
    yAxis: [
      {
        name: 'W', nameTextStyle: { color: '#8494A3', fontSize: 10 },
        axisLabel: { color: '#8494A3', fontSize: 10, formatter: '{value}' },
        splitLine: { lineStyle: { color: '#F2F5F8', type: 'dashed' } },
        axisLine: { show: false },
      },
      {
        name: '%', nameTextStyle: { color: '#8494A3', fontSize: 10 },
        max: 100, position: 'right',
        axisLabel: { color: '#8494A3', fontSize: 10, formatter: '{value}' },
        splitLine: { show: false }, axisLine: { show: false },
      },
    ],
    series: [
      {
        name: 'Array Power', type: 'line', smooth: true, symbol: 'none', yAxisIndex: 0,
        lineStyle: { color: '#12805C', width: 2 },
        areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [
          { offset: 0, color: 'rgba(18,128,92,0.18)' },
          { offset: 1, color: 'rgba(18,128,92,0.01)' },
        ] } },
        data: series.map(s => s.power),
      },
      {
        name: 'Efficiency', type: 'line', smooth: true, symbol: 'none', yAxisIndex: 1,
        lineStyle: { color: '#4A7FB5', width: 1.4, type: 'dashed' },
        data: series.map(s => s.efficiency),
      },
    ],
    color: ['#12805C', '#4A7FB5'],
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span style={{ fontSize: '0.72rem', color: '#8494A3' }}>{RANGE_LABEL[range]}</span>
        <div style={{ display: 'flex', gap: 4 }}>
          {(['LIVE', '1D', '7D', '1M', '1Y'] as TimeRange[]).map(r => (
            <button key={r} className={`rv-filter-btn ${range === r ? 'active' : ''}`} onClick={() => setRange(r)}>
              {r}
            </button>
          ))}
        </div>
      </div>

      {series.length > 1
        ? <ReactECharts option={option} style={{ height: 210 }} notMerge={true} />
        : (
          <div style={{ height: 210, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8494A3', fontSize: '0.85rem' }}>
            Waiting for the first samples…
          </div>
        )
      }
    </div>
  );
}

// ─── Topology Event Timeline (Solar Admin "Power Statistics" replacement) ───
export function TopologyTimeline({ events }: { events: any[] }) {
  const topoEvents = events.filter(e =>
    e.eventType === 'SWITCHING' || e.eventType === 'VERIFICATION' || e.eventType === 'COMMAND'
  );

  if (topoEvents.length === 0) {
    return (
      <div style={{ textAlign: 'center', padding: '30px 0', color: '#A8BDD0', fontSize: '0.82rem' }}>
        No topology events yet. Trigger a scenario with a reconfiguration.
      </div>
    );
  }

  const color: Record<string, string> = {
    SWITCHING:    '#1BA97F',
    VERIFICATION: '#4D9EFF',
    COMMAND:      '#FFA726',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
      {topoEvents.slice(0, 8).map((ev, i) => (
        <div key={ev.id || i} className="rv-topo-event">
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 22, flexShrink: 0 }}>
            <div style={{
              width: 10, height: 10, borderRadius: '50%', flexShrink: 0,
              background: color[ev.eventType] ?? '#A8BDD0', marginTop: 4,
              boxShadow: `0 0 0 3px ${(color[ev.eventType] ?? '#A8BDD0')}22`,
            }} />
            {i < topoEvents.length - 1 && (
              <div style={{ width: 2, flex: 1, background: '#EDF1F6', minHeight: 10 }} />
            )}
          </div>

          <div style={{ flex: 1 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#1E2A38', flex: 1 }}>{ev.message}</span>
              <span style={{ fontSize: '0.68rem', color: '#A8BDD0', fontFamily: 'monospace', flexShrink: 0, marginLeft: 8 }}>
                {new Date(ev.timestamp).toLocaleTimeString()}
              </span>
            </div>
            <span style={{
              display: 'inline-block', marginTop: 4,
              background: `${color[ev.eventType] ?? '#A8BDD0'}1A`,
              color: color[ev.eventType] ?? '#A8BDD0',
              fontSize: '0.62rem', fontWeight: 700,
              padding: '1px 7px', borderRadius: 10,
            }}>
              {ev.eventType}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Command Panel (role-gated, state-machine display) ──────────────────────
const CMD_STEPS = [
  'VALIDATING','SAFE_ISOLATION','CONFIGURING','ACTIVATING','STABILIZING','VERIFYING','COMPLETE','FAILED','ROLLBACK',
];

interface CommandPanelProps {
  /** Topology currently being previewed on the diagram, if any. */
  previewTopology?: TopologyType | null;
  /** Called when the operator picks a topology to preview (null clears it). */
  onPreview?: (topology: TopologyType | null) => void;
  /** Called when the operator confirms the previewed topology as a real command. */
  onApply?: (topology: TopologyType) => void;
  /** True while the controller is choosing the topology itself. */
  autoMode?: boolean;
  onToggleAuto?: () => void;
}

export function CommandPanel({ previewTopology = null, onPreview, onApply, autoMode = true, onToggleAuto }: CommandPanelProps = {}) {
  const { activeCommand, requestTopologyChange, telemetry } = useScadaStore();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<TopologyType>('3S2P');
  const [reason, setReason] = useState('Operator manual request');
  const [submitting, setSubmitting] = useState(false);

  const inFlight = !!activeCommand && !['COMPLETE','FAILED','ROLLBACK'].includes(activeCommand.state);

  const handleSubmit = async () => {
    setSubmitting(true);
    setOpen(false);
    await requestTopologyChange(target, reason);
    setSubmitting(false);
  };

  const stepIcon = (step: string) => {
    if (!activeCommand) return null;
    const cur = activeCommand.state;
    const curIdx = CMD_STEPS.indexOf(cur);
    const stepIdx = CMD_STEPS.indexOf(step);
    if (cur === 'FAILED' || cur === 'ROLLBACK') return stepIdx <= curIdx ? <CloseCircleOutlined style={{ fontSize: 13, color: '#F44336' }} /> : null;
    if (stepIdx < curIdx) return <CheckCircleOutlined style={{ fontSize: 13, color: '#1BA97F' }} />;
    if (stepIdx === curIdx) return <ClockCircleOutlined style={{ fontSize: 13, color: '#FFA726' }} />;
    return null;
  };

  return (
    <div>
      <div style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div className="rv-section-title">Command Panel</div>
          <div className="rv-section-sub">Role: OPERATOR — click a topology to preview it, then submit a request</div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {onToggleAuto && (
            <Button size="small" onClick={onToggleAuto} title="AUTO lets the controller re-pick the topology as conditions change">
              AUTO: {autoMode ? 'ON' : 'OFF'}
            </Button>
          )}
          <Button
            type="primary"
            disabled={inFlight}
            loading={submitting}
            onClick={() => setOpen(true)}
            style={{ background: '#10B981', borderColor: '#10B981', fontWeight: 600 }}
          >
            {inFlight ? 'In Flight…' : 'Request Change'}
          </Button>
        </div>
      </div>

      {/* Current topology — click one to preview its wiring on the diagram */}
      <div style={{ display: 'flex', gap: 10, marginBottom: previewTopology ? 8 : 16 }}>
        {(['6P','2S3P','3S2P','SAFE_OFF'] as TopologyType[]).map(t => {
          const isConfirmed = t === telemetry.topology;
          const isPreviewed = t === previewTopology;
          return (
            <button
              key={t}
              type="button"
              disabled={!onPreview}
              onClick={() => { if (!onPreview) return; onPreview(isPreviewed ? null : t); }}
              title={onPreview
                ? (isPreviewed ? 'Clear the preview' : `Preview ${t} on the topology diagram — nothing is sent to the controller`)
                : undefined}
              style={{
                flex: 1, textAlign: 'center', padding: '10px 6px', borderRadius: 8,
                cursor: onPreview ? 'pointer' : 'default',
                appearance: 'none', font: 'inherit',
                background: isPreviewed ? '#FFF8E1' : isConfirmed ? '#E8F7F2' : '#F5F7FA',
                border: isPreviewed ? '1.5px dashed #E65100' : `1.5px solid ${isConfirmed ? '#1BA97F' : '#E8EEF4'}`,
              }}
            >
              <div style={{ fontFamily: 'monospace', fontWeight: 800, fontSize: '0.85rem', color: isPreviewed ? '#E65100' : isConfirmed ? '#1BA97F' : '#7A90A7' }}>{t}</div>
              <div style={{ fontSize: '0.6rem', letterSpacing: '0.04em', marginTop: 2, color: isPreviewed ? '#E65100' : isConfirmed ? '#1BA97F' : '#A8BDD0' }}>
                {isPreviewed ? 'PREVIEW' : isConfirmed ? 'DEVICE' : '\u00A0'}
              </div>
            </button>
          );
        })}
      </div>

      {previewTopology && (
        <div style={{
          marginBottom: 14, padding: '8px 12px', borderRadius: 8,
          background: '#FFF8E1', border: '1px dashed #FFB74D',
          fontSize: '0.74rem', color: '#8D4E00',
          display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10,
        }}>
          <span>
            Preview only — the diagram shows <strong>{previewTopology}</strong>. The device still reports{' '}
            <strong>{telemetry.topology}</strong>, and nothing has been sent to the controller.
          </span>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            {onApply && (
              <Button
                size="small"
                type="primary"
                onClick={() => onApply(previewTopology)}
                style={{ background: '#1BA97F', borderColor: '#1BA97F' }}
              >
                Apply
              </Button>
            )}
            {onPreview && (
              <Button size="small" onClick={() => onPreview(null)}>Clear</Button>
            )}
          </div>
        </div>
      )}

      {/* State machine progress */}
      {activeCommand && (
        <div style={{ background: '#F5F7FA', borderRadius: 10, padding: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
            <span style={{ fontWeight: 700, fontSize: '0.82rem', color: '#1E2A38' }}>Command: {activeCommand.commandId}</span>
            <Tag color={activeCommand.state === 'COMPLETE' ? 'green' : activeCommand.state === 'FAILED' ? 'red' : 'processing'}>
              {activeCommand.state}
            </Tag>
          </div>

          <div style={{ height: 6, background: '#E8EEF4', borderRadius: 3, overflow: 'hidden', marginBottom: 12 }}>
            <div style={{
              height: '100%', borderRadius: 3, transition: 'width 0.5s ease',
              width: `${activeCommand.progressPct}%`,
              background: activeCommand.state === 'FAILED' ? '#F44336' : '#1BA97F',
            }} />
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {CMD_STEPS.map(step => {
              const cur = activeCommand.state;
              const curIdx = CMD_STEPS.indexOf(cur);
              const stepIdx = CMD_STEPS.indexOf(step);
              const isDone = stepIdx < curIdx;
              const isCur  = step === cur;
              return (
                <div key={step} className="rv-command-step">
                  <div className="rv-command-node" style={{
                    background: isDone ? '#E8F7F2' : isCur ? '#FFF3E0' : '#EDF1F6',
                    border: `2px solid ${isDone ? '#1BA97F' : isCur ? '#FFA726' : '#E8EEF4'}`,
                    color: isDone ? '#1BA97F' : isCur ? '#E65100' : '#A8BDD0',
                  }}>
                    {stepIcon(step) ?? <span style={{ fontSize: '0.55rem' }}>{stepIdx + 1}</span>}
                  </div>
                  <span style={{ fontSize: '0.68rem', fontFamily: 'monospace', color: isCur ? '#E65100' : isDone ? '#1BA97F' : '#A8BDD0', fontWeight: isCur ? 700 : 500 }}>
                    {step}
                  </span>
                </div>
              );
            })}
          </div>

          {activeCommand.error && (
            <div style={{ marginTop: 10, padding: '8px 12px', background: '#FFEBEE', borderRadius: 6, fontSize: '0.75rem', color: '#C62828' }}>
              ⚠ {activeCommand.error}
            </div>
          )}
        </div>
      )}

      {/* Modal */}
      <Modal
        title="Request Topology Reconfiguration"
        open={open}
        onCancel={() => setOpen(false)}
        onOk={handleSubmit}
        okText="Submit to Controller"
        okButtonProps={{ style: { background: '#1BA97F', borderColor: '#1BA97F' }, loading: submitting }}
      >
        <div style={{ padding: '8px 0' }}>
          <p style={{ color: '#7A90A7', fontSize: '0.85rem', marginBottom: 16 }}>
            This request will be forwarded to the ESP32 controller for safety validation and break-before-make switching.{' '}
            <strong style={{ color: '#1E2A38' }}>The browser does NOT directly control relays.</strong>
          </p>

          <div style={{ marginBottom: 14 }}>
            <label style={{ fontWeight: 700, fontSize: '0.82rem', display: 'block', marginBottom: 6, color: '#1E2A38' }}>Target Topology</label>
            <Select
              value={target}
              onChange={setTarget}
              style={{ width: '100%' }}
              options={[
                { value: '6P',      label: '6P — All Six Parallel' },
                { value: '2S3P',    label: '2S3P — 2 Series × 3 Parallel Strings' },
                { value: '3S2P',    label: '3S2P — 3 Series × 2 Parallel Strings (Bypass PV5 string)' },
                { value: 'SAFE_OFF',label: 'SAFE/OFF — Electrical Isolation' },
              ]}
            />
          </div>

          <div style={{ background: '#FFF8E1', border: '1px solid #FFE082', borderRadius: 8, padding: '10px 14px', fontSize: '0.75rem', color: '#92400E' }}>
            ⚠ The controller validates safety constraints, interlock states, and relay sequencing independently before executing any switching operation.
          </div>
        </div>
      </Modal>
    </div>
  );
}
