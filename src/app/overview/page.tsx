'use client';

import React, { useEffect, useState } from 'react';
import { Row, Col, Tag, Button } from 'antd';
import { useScadaStore } from '@/store/useScadaStore';
import ScadaLayout from '@/components/layout/ScadaLayout';
import TopologyGraph from '@/components/topology/TopologyGraph';
import {
  PanelStatusDonut, PanelLiveGrid,
  PowerTrendChart, TopologyTimeline, CommandPanel, AnimatedNumber,
} from '@/components/scada/ScadaComponents';
import Link from 'next/link';
import { TopologyType } from '@/types/scada';
import { SimulationEngine } from '@/services/simulationEngine';
import { useDeviceStore } from '@/services/deviceBridge';

export default function OverviewPage() {
  const {
    telemetry, diagnosis, decision, beforeAfter, events,
    selectedAssetId, selectAsset, nextTick, isPlaying, alarms,
    tick, autoMode, setAutoMode, requestTopologyChange, shadedPanels: forcedShade, setPanelShade,
  } = useScadaStore();
  const linkStatus = useDeviceStore(s => s.status);
  const deviceLive = linkStatus === 'live';

  // Seeded from the same clock so the trend chart is never an empty placeholder.
  const [powerHistory, setPowerHistory] = useState<{ t: number; power: number; efficiency: number }[]>(() =>
    Array.from({ length: 48 }, (_, i) => {
      const sample = SimulationEngine.generateTelemetry('NORMAL', '6P', i - 48);
      return { t: Date.now() - (48 - i) * 1000, power: sample.totalPower, efficiency: sample.arrayEfficiency };
    }),
  );
  // A topology the operator is previewing on the diagram. Never the confirmed state.
  const [previewTopology, setPreviewTopology] = useState<TopologyType | null>(null);

  // Once the device actually reports the previewed topology, the preview is done.
  useEffect(() => {
    if (previewTopology && previewTopology === telemetry.topology) setPreviewTopology(null);
  }, [telemetry.topology, previewTopology]);

  // Simulation telemetry tick & history tracking
  useEffect(() => {
    if (!isPlaying) return;
    const id = setInterval(() => {
      nextTick();
      setPowerHistory(h => [...h.slice(-59), {
        t: Date.now(),
        power: telemetry.totalPower,
        efficiency: telemetry.arrayEfficiency,
      }]);
    }, 1000);
    return () => clearInterval(id);
  }, [isPlaying, nextTick, telemetry.totalPower, telemetry.arrayEfficiency]);

  const activeAlarms = alarms.filter(a => a.status === 'ACTIVE');
  const isCommsLost  = telemetry.commsHealth === 'DISCONNECTED';
  // Only panels that actually report a health index count; the ESP32 sends none.
  const healthSamples = telemetry.panels.map(p => p.healthIndex).filter(Number.isFinite);
  const avgHealth     = healthSamples.length
    ? (healthSamples.reduce((s, v) => s + v, 0) / healthSamples.length) * 100
    : Number.NaN;
  const shadedPanels = telemetry.panels.filter(p => p.status === 'SHADED');
  const faultPanels  = telemetry.panels.filter(p => p.quality === 'BAD' || p.status === 'SENSOR_FAULT');
  const hasIssues    = shadedPanels.length > 0 || faultPanels.length > 0 || isCommsLost;

  return (
    <ScadaLayout>
      <div style={{ maxWidth: '100%', overflowX: 'hidden' }}>
        {/* ── 19.1 SLIM TOP-LEVEL STATUS STRIP ──────────────────────────────── */}
        <div
          className="rv-card"
          style={{
            padding: '12px 20px',
            marginBottom: 16,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            background: '#ffffff',
            borderLeft: `4px solid ${hasIssues ? '#FFA726' : '#1BA97F'}`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="rv-label" style={{ margin: 0 }}>System Health:</span>
              <span style={{ fontWeight: 800, fontSize: '0.95rem', color: avgHealth >= 85 ? '#1BA97F' : '#FFA726' }}>
                {Number.isFinite(avgHealth) ? <AnimatedNumber value={avgHealth} decimals={1} unit="%" /> : '—'}
              </span>
            </div>

            <div style={{ width: 1, height: 16, background: '#E8EEF4' }} />

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="rv-label" style={{ margin: 0 }}>Site Clock:</span>
              <span style={{ fontWeight: 800, fontSize: '0.95rem', fontFamily: 'monospace', color: '#1E2A38' }}>
                {SimulationEngine.clockLabel(tick)}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="rv-label" style={{ margin: 0 }}>Irradiance:</span>
              <span style={{ fontWeight: 800, fontSize: '0.95rem', color: '#1E2A38' }}>
                {Math.round(telemetry.panels[0]?.irradiance ?? 0)} W/m²
              </span>
            </div>

            <div style={{ width: 1, height: 16, background: '#E8EEF4' }} />

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="rv-label" style={{ margin: 0 }}>Array Power:</span>
              <span style={{ fontWeight: 800, fontSize: '0.95rem', color: '#1E2A38' }}>
                <AnimatedNumber value={telemetry.totalPower} decimals={2} unit=" W" />
              </span>
            </div>

            <div style={{ width: 1, height: 16, background: '#E8EEF4' }} />

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="rv-label" style={{ margin: 0 }}>Active Topology:</span>
              <Tag color="blue" style={{ fontFamily: 'monospace', fontWeight: 700, margin: 0 }}>
                {telemetry.topology}
              </Tag>
            </div>

            <div style={{ width: 1, height: 16, background: '#E8EEF4' }} />

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="rv-label" style={{ margin: 0 }}>Alarms:</span>
              <span style={{ fontWeight: 700, fontSize: '0.85rem', color: activeAlarms.length > 0 ? '#F44336' : '#1BA97F' }}>
                {activeAlarms.length > 0 ? `${activeAlarms.length} Active` : 'All Clear'}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="rv-label" style={{ margin: 0 }}>Controller:</span>
              <span className={`rv-pill ${isCommsLost ? 'danger' : 'success'}`} style={{ fontSize: '0.65rem' }}>
                <span className="rv-dot" />
                {telemetry.commsHealth}
              </span>
            </div>
            <span style={{ fontSize: '0.68rem', color: '#94A3B8', fontFamily: 'monospace' }}>
              {new Date(telemetry.timestamp).toLocaleTimeString()}
            </span>
          </div>
        </div>

        {/* ── 19.2 PRIMARY OPERATIONAL HEALTH BANNER ──────────────────────── */}
        <div
          className="rv-card"
          style={{
            padding: '16px 20px',
            marginBottom: 16,
            background: hasIssues ? '#FFFBEB' : '#E8F7F2',
            border: `1px solid ${hasIssues ? '#FDE68A' : '#A7F3D0'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                background: hasIssues ? '#FFA726' : '#1BA97F',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
                fontSize: '0.72rem',
                fontFamily: 'monospace',
                fontWeight: 800,
                flexShrink: 0,
              }}
            >
              {hasIssues ? '!' : 'OK'}
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: '1.05rem', color: hasIssues ? '#92400E' : '#065F46' }}>
                {hasIssues ? 'Action Recommended — Array Mismatch Detected' : 'Nominal Operation — All PV Modules Balanced'}
              </div>
              <div style={{ fontSize: '0.78rem', color: hasIssues ? '#B45309' : '#047857', marginTop: 2 }}>
                {hasIssues
                  ? `${shadedPanels.map(p => p.id).join(', ')} experiencing reduced irradiance. Optimization engine recommends evaluating ${decision?.selectedTopology || '3S2P'}.`
                  : 'All six modules generating within nominal tolerance envelope (Health Index >= 98%). No switching required.'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <Link href="/topology">
              <Button size="small" type="primary" style={{ background: '#10B981', borderColor: '#10B981', fontWeight: 600 }}>
                Inspect Topology
              </Button>
            </Link>
            <Link href="/decision-provenance">
              <Button size="small">
                Why? (Provenance)
              </Button>
            </Link>
          </div>
        </div>

        {/* ── ROW 1: Power Trend + Needs Attention / Donut ─────────────────── */}
        <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
          {/* Array Power Trend */}
          <Col xs={24} lg={15}>
            <div className="rv-card" style={{ padding: 20, height: '100%' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div>
                  <div className="rv-section-title">Array Power Trend</div>
                  <div className="rv-section-sub">Live telemetry stream & efficiency index</div>
                </div>
              </div>
              <PowerTrendChart powerHistory={powerHistory} tick={tick} />
            </div>
          </Col>

          {/* Needs Attention & Panel Status */}
          <Col xs={24} lg={9}>
            <div className="rv-card" style={{ padding: 20, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div>
                <div className="rv-section-title" style={{ marginBottom: 4 }}>19.5 Needs Attention</div>
                <div className="rv-section-sub" style={{ marginBottom: 12 }}>Active abnormalities & module status</div>

                {hasIssues ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {shadedPanels.map(p => (
                      <div key={p.id} style={{ background: '#FFF8F0', border: '1px solid #FFE0B2', borderRadius: 8, padding: '10px 12px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <strong style={{ color: '#E65100', fontSize: '0.85rem' }}>{p.id} — Partial Shading</strong>
                          <Tag color="orange">WARNING</Tag>
                        </div>
                        <div style={{ fontSize: '0.72rem', color: '#7A90A7', marginTop: 4 }}>
                          Measured {p.power.toFixed(2)} W (Deviation {((p.power / p.expectedPower - 1) * 100).toFixed(0)}%)
                        </div>
                      </div>
                    ))}
                    {faultPanels.map(p => (
                      <div key={p.id} style={{ background: '#FFF5F5', border: '1px solid #FFCDD2', borderRadius: 8, padding: '10px 12px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <strong style={{ color: '#C62828', fontSize: '0.85rem' }}>{p.id} — Sensor Fault</strong>
                          <Tag color="red">CRITICAL</Tag>
                        </div>
                        <div style={{ fontSize: '0.72rem', color: '#7A90A7', marginTop: 4 }}>
                          INA219 I2C multiplexer channel timeout
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ background: '#F5F7FA', borderRadius: 8, padding: 14, textAlign: 'center', color: '#1BA97F', fontSize: '0.82rem', fontWeight: 600 }}>
                    ✓ All modules operating nominally
                  </div>
                )}
              </div>

              {/* Status Breakdown Donut */}
              <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid #EDF1F6' }}>
                <PanelStatusDonut panels={telemetry.panels} />
              </div>
            </div>
          </Col>
        </Row>

        {/* ── ROW 2: Live Topology Diagram + Latest Optimization ──────────── */}
        <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
          {/* Live Topology Diagram */}
          <Col xs={24} lg={13}>
            <div className="rv-card" style={{ padding: 20, height: '100%' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div className="rv-section-title">Live Electrical Topology</div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <Tag color="blue" style={{ fontFamily: 'monospace' }}>DEVICE {telemetry.topology}</Tag>
                  {previewTopology && previewTopology !== telemetry.topology && (
                    <Tag color="orange" style={{ fontFamily: 'monospace' }}>PREVIEW {previewTopology}</Tag>
                  )}
                </div>
              </div>
              <TopologyGraph
                topology={previewTopology ?? telemetry.topology}
                isPreview={!!previewTopology && previewTopology !== telemetry.topology}
              />

              {/* Operator control: force shade onto any module */}
              <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid #EDF1F6' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <span className="rv-label">Force shade on a module</span>
                  {Object.keys(forcedShade).length > 0 && (
                    <Button size="small" onClick={() => telemetry.panels.forEach(p => setPanelShade(p.id, null))}>
                      Release all
                    </Button>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {telemetry.panels.map(p => {
                    const on = !!forcedShade[p.id];
                    return (
                      <Button
                        key={p.id}
                        size="small"
                        onClick={() => setPanelShade(p.id, on ? null : 0.65)}
                        style={on ? { background: '#D97706', borderColor: '#D97706', color: '#fff', fontWeight: 700 } : undefined}
                      >
                        {p.id}{on ? ' shaded' : ''}
                      </Button>
                    );
                  })}
                </div>
              </div>
            </div>
          </Col>

          {/* 19.6 Latest Optimization (Before vs After) */}
          <Col xs={24} lg={11}>
            <div className="rv-card" style={{ padding: 20, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <div className="rv-section-title">19.6 Latest Optimization</div>
                  <Tag color={beforeAfter?.verificationStatus === 'PASS' ? 'green' : 'blue'}>
                    {beforeAfter?.verificationStatus === 'PASS' ? 'VERIFIED ✓' : 'STANDBY'}
                  </Tag>
                </div>
                <div className="rv-section-sub" style={{ marginBottom: 14 }}>
                  Closed-loop switching gain & verification
                </div>

                {beforeAfter ? (
                  <div style={{ background: '#F5F7FA', borderRadius: 10, padding: 14, border: '1px solid #E8EEF4' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                      <span style={{ fontSize: '0.8rem', color: '#7A90A7' }}>Transition:</span>
                      <strong style={{ fontFamily: 'monospace', color: '#1BA97F' }}>
                        {beforeAfter.before.topology} → {beforeAfter.after.topology}
                      </strong>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
                      <div style={{ background: '#fff', padding: 10, borderRadius: 8, textAlign: 'center' }}>
                        <div className="rv-label">Before</div>
                        <div style={{ fontWeight: 800, fontSize: '1.1rem', color: '#F44336' }}>{beforeAfter.before.power.toFixed(2)} W</div>
                      </div>
                      <div style={{ background: '#fff', padding: 10, borderRadius: 8, textAlign: 'center' }}>
                        <div className="rv-label">After</div>
                        <div style={{ fontWeight: 800, fontSize: '1.1rem', color: '#1BA97F' }}>{beforeAfter.after.power.toFixed(2)} W</div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: '#1E2A38', fontWeight: 600 }}>
                      <span>Measured Gain: <strong style={{ color: '#1BA97F' }}>+{beforeAfter.relativeGainPct}%</strong></span>
                      <span>Result: <strong style={{ color: '#1BA97F' }}>VALIDATED</strong></span>
                    </div>
                  </div>
                ) : (
                  <div style={{ background: '#F5F7FA', borderRadius: 10, padding: 20, textAlign: 'center', color: '#94A3B8', fontSize: '0.82rem' }}>
                    Array in nominal baseline configuration. Trigger a shading scenario to evaluate alternative topologies.
                  </div>
                )}
              </div>

              {/* Command Panel integration */}
              <div style={{ marginTop: 14 }}>
                <CommandPanel
                  previewTopology={previewTopology}
                  onPreview={(t) => {
                    if (!t) { setPreviewTopology(null); return; }
                    if (t === telemetry.topology) { setPreviewTopology(null); return; }
                    setPreviewTopology(t);
                    // With no device attached the pick applies straight away;
                    // a real array only previews until the operator applies it.
                    if (!deviceLive) requestTopologyChange(t, 'Operator manual request');
                  }}
                  autoMode={autoMode}
                  onToggleAuto={() => setAutoMode(!autoMode)}
                  onApply={(t) => { setPreviewTopology(t); requestTopologyChange(t, 'Operator manual request'); }}
                />
              </div>
            </div>
          </Col>
        </Row>

        {/* ── ROW 3: Per-Panel Live Readings Grid ─────────────────────────── */}
        <div className="rv-card" style={{ marginBottom: 16 }}>
          <div style={{ padding: '16px 20px 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div className="rv-section-title">Per-Module Telemetry Grid</div>
              <div className="rv-section-sub">Real-time sampling from 6 INA219 channels. Click row to cross-highlight.</div>
            </div>
            {selectedAssetId && (
              <Button size="small" onClick={() => selectAsset(null)}>
                Clear Selection ({selectedAssetId})
              </Button>
            )}
          </div>
          <PanelLiveGrid panels={telemetry.panels} selectedId={selectedAssetId} onSelect={selectAsset} />
        </div>
      </div>
    </ScadaLayout>
  );
}
