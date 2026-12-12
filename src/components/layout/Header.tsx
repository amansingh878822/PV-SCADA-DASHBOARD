'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Badge, Dropdown, Select, Tooltip, notification } from 'antd';
import {
  BellOutlined, FullscreenOutlined, FullscreenExitOutlined,
  MenuOutlined, CaretRightOutlined, PauseOutlined, ReloadOutlined,
  ThunderboltOutlined, WifiOutlined, DisconnectOutlined,
} from '@ant-design/icons';
import { useScadaStore } from '@/store/useScadaStore';
import { useDeviceStore } from '@/services/deviceBridge';
import { ScenarioType } from '@/types/scada';
import Link from 'next/link';

const SCENARIOS: { value: ScenarioType; label: string }[] = [
  { value: 'NORMAL',                          label: 'Normal Operation' },
  { value: 'PARTIAL_SHADING_PV5',             label: 'PV5 Partial Shading' },
  { value: 'MULTIPLE_SHADING',                label: 'Multi-Module Shading' },
  { value: 'IRRADIANCE_VARIATION',            label: 'Irradiance Variation' },
  { value: 'SENSOR_FAILURE_PV4',              label: 'Sensor Fault — PV4' },
  { value: 'COMMUNICATION_LOSS',              label: 'Comms Loss' },
  { value: 'SUCCESSFUL_RECONFIGURATION',      label: '3S2P Reconfig — PASS' },
  { value: 'FAILED_RECONFIGURATION_ROLLBACK', label: 'Reconfig Fail & Rollback' },
];

interface TopbarProps {
  onMenuClick: () => void;
  sidebarCollapsed?: boolean;
}

export default function Topbar({ onMenuClick, sidebarCollapsed }: TopbarProps) {
  const { scenario, setScenario, isPlaying, togglePlay, telemetry, resetSimulation, alarms } = useScadaStore();
  const [timeStr, setTimeStr] = useState('');
  const [prevAlarmCount, setPrevAlarmCount] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const linkStatus = useDeviceStore(s => s.status);
  // The source chip must never claim "SIM" while real device data is on screen.
  const sourceChip: { label: string; style?: React.CSSProperties; title: string } =
    linkStatus === 'live'
      ? { label: 'LIVE', style: { color: '#166534', background: '#E8F5E9', border: '1px solid #A5D6A7' }, title: 'Showing live data from the ESP32' }
      : linkStatus === 'offline'
        ? { label: 'OFFLINE', style: { color: '#b91c1c', background: '#FFEBEE', border: '1px solid #FFCDD2' }, title: 'ESP32 unreachable — showing the simulation' }
        : { label: 'SIM', title: 'Simulated data — no device connected' };

  const activeAlarms = alarms.filter(a => a.status === 'ACTIVE');
  const isCommsLost   = telemetry.commsHealth === 'DISCONNECTED';

  // Clock
  useEffect(() => {
    const tick = () => setTimeStr(new Date().toLocaleTimeString('en-GB', { hour12: false }));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  // Fullscreen event listener & synchronization
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        if (document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
        }
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        }
      }
    } catch (err) {
      console.warn('Fullscreen toggle unavailable or denied:', err);
    }
  }, []);

  // New alarm toast
  useEffect(() => {
    if (activeAlarms.length > prevAlarmCount && prevAlarmCount !== 0) {
      notification.warning({
        message: 'New SCADA Alarm Raised',
        description: `${activeAlarms[0]?.condition} (${activeAlarms[0]?.asset})`,
        placement: 'topRight',
        duration: 5,
      });
    }
    setPrevAlarmCount(activeAlarms.length);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAlarms.length]);

  const alarmMenuItems = [
    ...activeAlarms.slice(0, 5).map(a => ({
      key: a.id,
      label: (
        <div style={{ padding: '4px 0', minWidth: 260 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 700, fontSize: '0.8rem', color: '#1E2A38' }}>{a.condition}</span>
            <span style={{
              fontSize: '0.65rem', fontWeight: 700, padding: '1px 6px', borderRadius: 10,
              background: a.severity === 'CRITICAL' ? '#FFEBEE' : '#FFF3E0',
              color: a.severity === 'CRITICAL' ? '#C62828' : '#E65100'
            }}>
              {a.severity}
            </span>
          </div>
          <div style={{ fontSize: '0.72rem', color: '#7A90A7', marginTop: 2 }}>{a.asset}</div>
        </div>
      ),
    })),
    {
      key: 'view-all',
      label: (
        <Link href="/alarms" style={{ color: '#1BA97F', fontWeight: 600, fontSize: '0.8rem' }}>
          View all alarms →
        </Link>
      ),
    },
  ];

  return (
    <header className="rv-topbar" style={{ justifyContent: 'space-between', flexWrap: 'nowrap', overflowX: 'hidden' }}>
      {/* Left */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        <button
          onClick={onMenuClick}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#7A90A7', padding: 6, borderRadius: 6, display: 'flex', alignItems: 'center' }}
          aria-label="Toggle sidebar"
        >
          <MenuOutlined style={{ fontSize: 18 }} />
        </button>

        {/* Connection status */}
        <div className={`rv-conn-badge ${isCommsLost ? 'stale' : 'live'}`}>
          {isCommsLost ? <DisconnectOutlined style={{ fontSize: 12 }} /> : <WifiOutlined style={{ fontSize: 12 }} />}
          <span className="rv-dot pulse" />
          <span className="hidden sm:inline">{isCommsLost ? 'COMMS LOST' : 'LIVE'}</span>
        </div>

        {/* Site / Device selector — hidden on mobile */}
        <div className="hidden md:block">
          <Select
            value={telemetry.deviceId}
            size="small"
            style={{ width: 170 }}
            options={[{ value: telemetry.deviceId, label: telemetry.deviceId }]}
            popupMatchSelectWidth={false}
          />
        </div>
      </div>

      {/* Center — Scenario & Playback controls */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 1, minWidth: 0, overflow: 'hidden' }}>
        <span className="rv-sim-badge hidden lg:inline-flex" style={sourceChip.style} title={sourceChip.title}>
          <ThunderboltOutlined style={{ fontSize: 11 }} /> {sourceChip.label}
        </span>

        <Select
          value={scenario}
          onChange={setScenario}
          options={SCENARIOS}
          size="small"
          style={{ width: 180, maxWidth: '100%' }}
          popupMatchSelectWidth={false}
        />

        <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
          <Tooltip title={isPlaying ? 'Pause telemetry stream' : 'Resume telemetry stream'}>
            <button
              onClick={togglePlay}
              style={{ background: 'none', border: '1px solid #E8EEF4', borderRadius: 6, padding: '4px 7px', cursor: 'pointer', display: 'flex', alignItems: 'center', color: '#7A90A7' }}
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying
                ? <PauseOutlined style={{ fontSize: 13, color: '#FFA726' }} />
                : <CaretRightOutlined style={{ fontSize: 13, color: '#1BA97F' }} />
              }
            </button>
          </Tooltip>
          <Tooltip title="Reset simulation">
            <button
              onClick={resetSimulation}
              style={{ background: 'none', border: '1px solid #E8EEF4', borderRadius: 6, padding: '4px 7px', cursor: 'pointer', display: 'flex', alignItems: 'center', color: '#7A90A7' }}
              aria-label="Reset simulation"
            >
              <ReloadOutlined style={{ fontSize: 13 }} />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Right — notifications, settings, profile */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
        <span style={{ fontSize: '0.72rem', color: '#A8BDD0', fontFamily: 'monospace' }} className="hidden 2xl:block">
          {timeStr}
        </span>

        {/* Alarm Bell Dropdown */}
        <Dropdown
          menu={{ items: alarmMenuItems }}
          trigger={['click']}
          placement="bottomRight"
        >
          <button
            style={{ background: 'none', border: '1px solid #E8EEF4', borderRadius: 8, padding: '5px 8px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, position: 'relative' }}
            aria-label="Alarms"
          >
            <Badge count={activeAlarms.length} size="small" color="#F44336" offset={[3, -3]}>
              <BellOutlined style={{ fontSize: 15, color: activeAlarms.length > 0 ? '#F44336' : '#7A90A7' }} />
            </Badge>
          </button>
        </Dropdown>

        {/* Fullscreen Button — Native API (hidden on small screens) */}
        <div className="hidden sm:block">
          <Tooltip title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}>
            <button
              style={{ background: 'none', border: '1px solid #E8EEF4', borderRadius: 8, padding: '5px 8px', cursor: 'pointer', display: 'flex', alignItems: 'center', color: '#7A90A7' }}
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            >
              {isFullscreen ? <FullscreenExitOutlined style={{ fontSize: 14 }} /> : <FullscreenOutlined style={{ fontSize: 14 }} />}
            </button>
          </Tooltip>
        </div>

        {/* Role badge + Profile */}
        <Dropdown
          menu={{
            items: [
              { key: 'role', label: <span style={{ fontSize: '0.8rem', color: '#7A90A7' }}>Role: <strong>OPERATOR</strong></span>, disabled: true },
              { key: 'divider', type: 'divider' },
              { key: 'signout', label: <span style={{ color: '#F44336', fontSize: '0.82rem' }}>Sign Out</span> },
            ]
          }}
          trigger={['click']}
          placement="bottomRight"
        >
          <button
            style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: '1px solid #E8EEF4', borderRadius: 24, padding: '3px 8px 3px 4px', cursor: 'pointer' }}
          >
            <div style={{
              width: 26, height: 26, borderRadius: '50%',
              background: 'linear-gradient(135deg,#1BA97F,#158A68)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: 'white', fontWeight: 700, fontSize: '0.72rem'
            }}>
              R
            </div>
            <span className="hidden md:inline" style={{ fontSize: '0.72rem', background: '#E8F7F2', color: '#1BA97F', fontWeight: 700, padding: '1px 6px', borderRadius: 10 }}>
              OPERATOR
            </span>
          </button>
        </Dropdown>
      </div>
    </header>
  );
}
