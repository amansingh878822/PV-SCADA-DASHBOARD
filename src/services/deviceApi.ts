import { PVArrayTelemetry, PanelMeasurement, TopologyType } from '@/types/scada';

/**
 * Payload returned by the ESP32 firmware's `GET /api` endpoint.
 * Field names mirror the firmware exactly. Everything is optional because
 * older builds may not send every block.
 */
export interface DevicePanelPayload {
  id: number;
  voltage: number;
  filtered_voltage?: number;
  current: number;
  power: number;
  status: string;
  sensor_fault: boolean;
}

export interface DeviceWifiPayload {
  connected?: boolean;
  state?: string;
  message?: string;
  ssid?: string;
  ip?: string;
  rssi?: number;
  reconnect_count?: number;
}

export interface DeviceSnapshot {
  mode?: string;
  topology?: string;
  switch_state?: string;
  control_source?: string;
  decision_reason?: string;
  last_switch_ts?: number;
  last_read_ms?: number;
  wifi?: DeviceWifiPayload;
  array?: {
    panel_power_sum?: number;
    average_panel_voltage?: number;
    voltage_spread?: number;
  };
  relays?: boolean[];
  panels?: DevicePanelPayload[];
  uptime_seconds?: number;
}

/**
 * Marker for a field the firmware does not send.
 * The UI renders these as "—" so nothing is ever invented on screen.
 */
export const UNKNOWN = Number.NaN;

const TOPOLOGY_MAP: Record<string, TopologyType> = {
  '6P': '6P',
  '2S3P': '2S3P',
  '3S2P': '3S2P',
  'OFF': 'SAFE_OFF',
  'SAFE_OFF': 'SAFE_OFF',
};

/** Firmware panel status -> dashboard status. */
const STATUS_MAP: Record<string, PanelMeasurement['status']> = {
  ACTIVE: 'HEALTHY',
  LOW_OUTPUT: 'DEGRADED',
  OFF: 'OFF',
  SENSOR_FAULT: 'SENSOR_FAULT',
};

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : UNKNOWN;
}

function sumFinite(values: number[]): number {
  const finite = values.filter(v => Number.isFinite(v));
  return finite.length ? finite.reduce((a, b) => a + b, 0) : UNKNOWN;
}

function meanFinite(values: number[]): number {
  const finite = values.filter(v => Number.isFinite(v));
  return finite.length ? finite.reduce((a, b) => a + b, 0) / finite.length : UNKNOWN;
}

function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return baseUrl;
  }
}

function mapPanel(raw: DevicePanelPayload, index: number, timestamp: string): PanelMeasurement {
  const id = Number.isFinite(raw.id) ? `PV${raw.id}` : `PV${index + 1}`;
  const sensorFault = raw.sensor_fault === true;
  const status = sensorFault ? 'SENSOR_FAULT' : STATUS_MAP[raw.status] ?? 'DEGRADED';

  return {
    id,
    name: `Panel ${Number.isFinite(raw.id) ? raw.id : index + 1}`,
    voltage: num(raw.voltage),
    current: num(raw.current),
    power: num(raw.power),
    // Not sent by this firmware — shown as unknown rather than invented.
    temperature: UNKNOWN,
    irradiance: UNKNOWN,
    expectedPower: UNKNOWN,
    healthIndex: UNKNOWN,
    status,
    quality: sensorFault ? 'BAD' : 'GOOD',
    source: `INA219-${id}`,
    timestamp,
  };
}

/**
 * Maps one firmware snapshot into the dashboard's canonical telemetry type.
 * Fields the firmware does not send stay UNKNOWN.
 */
export function mapSnapshotToTelemetry(snapshot: DeviceSnapshot, baseUrl: string): PVArrayTelemetry {
  const timestamp = new Date().toISOString();
  const rawPanels = Array.isArray(snapshot.panels) ? snapshot.panels : [];
  const panels = rawPanels.map((p, i) => mapPanel(p, i, timestamp));

  const array = snapshot.array ?? {};
  const totalPower = Number.isFinite(num(array.panel_power_sum))
    ? num(array.panel_power_sum)
    : sumFinite(panels.map(p => p.power));

  // The firmware reports the average panel voltage, which is what the bus card shows.
  const totalVoltage = Number.isFinite(num(array.average_panel_voltage))
    ? num(array.average_panel_voltage)
    : meanFinite(panels.map(p => p.voltage));

  const ip = snapshot.wifi?.ip;

  return {
    deviceId: ip ? `ESP32-${ip}` : `ESP32-${hostOf(baseUrl)}`,
    timestamp,
    topology: TOPOLOGY_MAP[(snapshot.topology ?? '').toUpperCase()] ?? '6P',
    totalPower,
    totalVoltage,
    totalCurrent: sumFinite(panels.map(p => p.current)),
    // Needs irradiance, which this firmware does not measure.
    arrayEfficiency: UNKNOWN,
    panels,
    isSimulated: false,
    commsHealth: 'CONNECTED',
    lastSeenMsAgo: 0,
  };
}
