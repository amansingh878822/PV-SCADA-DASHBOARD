import { PanelMeasurement, TopologyType } from '@/types/scada';

/**
 * Electrical model of the PV array.
 *
 * A string is a series chain: voltages add, and the current through the chain
 * is set by its weakest active panel. Strings are then paralleled onto a bus,
 * so the bus sits at the lowest string voltage and the currents add.
 *
 * A panel whose current collapses far below its string's other panels is
 * bypassed by its protection diode: it contributes no voltage and stops
 * limiting the string, which is why a series reconfiguration can beat a pure
 * parallel array under hard shading.
 */

export interface TopologyDefinition {
  id: TopologyType;
  label: string;
  /** Human description of the wiring. */
  description: string;
  /** Each inner array is one series string, in electrical order. */
  strings: string[][];
}

export const TOPOLOGY_DEFS: Record<TopologyType, TopologyDefinition> = {
  '6P': {
    id: '6P',
    label: '6P',
    description: 'All six modules in parallel on one bus',
    strings: [['PV1'], ['PV2'], ['PV3'], ['PV4'], ['PV5'], ['PV6']],
  },
  '2S3P': {
    id: '2S3P',
    label: '2S3P',
    description: 'Three strings of two modules in series, paralleled',
    strings: [['PV1', 'PV2'], ['PV3', 'PV4'], ['PV5', 'PV6']],
  },
  '3S2P': {
    id: '3S2P',
    label: '3S2P',
    description: 'Two strings of three modules in series, paralleled',
    strings: [['PV1', 'PV2', 'PV3'], ['PV4', 'PV5', 'PV6']],
  },
  SAFE_OFF: {
    id: 'SAFE_OFF',
    label: 'SAFE OFF',
    description: 'Contactor open, array isolated from the bus',
    strings: [],
  },
};

export interface StringResult {
  panels: string[];
  voltage: number;
  current: number;
  power: number;
  /** Panels bypassed by their diode because their current collapsed. */
  bypassed: string[];
}

export interface ArrayResult {
  topology: TopologyType;
  voltage: number;
  current: number;
  power: number;
  strings: StringResult[];
  bypassed: string[];
}

/** A panel is bypassed when its current is below this fraction of its string's best. */
const BYPASS_RATIO = 0.15;

function evaluateString(ids: string[], byId: Map<string, PanelMeasurement>): StringResult {
  const members = ids.map(id => byId.get(id)).filter((p): p is PanelMeasurement => !!p);
  if (!members.length) {
    return { panels: ids, voltage: 0, current: 0, power: 0, bypassed: [] };
  }

  const best = Math.max(...members.map(p => p.current), 0);
  const bypassed = members
    .filter(p => best > 0 && p.current < best * BYPASS_RATIO)
    .map(p => p.id);
  const active = members.filter(p => !bypassed.includes(p.id));

  // With every panel bypassed the string carries nothing.
  if (!active.length) {
    return { panels: ids, voltage: 0, current: 0, power: 0, bypassed };
  }

  const voltage = active.reduce((sum, p) => sum + p.voltage, 0);
  const current = Math.min(...active.map(p => p.current));

  return {
    panels: ids,
    voltage: Number(voltage.toFixed(3)),
    current: Number(current.toFixed(3)),
    power: Number((voltage * current).toFixed(3)),
    bypassed,
  };
}

/** Full electrical result for one topology, from real series/parallel maths. */
export function evaluateTopology(topology: TopologyType, panels: PanelMeasurement[]): ArrayResult {
  const def = TOPOLOGY_DEFS[topology];
  const empty: ArrayResult = { topology, voltage: 0, current: 0, power: 0, strings: [], bypassed: [] };
  if (!def || !def.strings.length) return empty;

  const byId = new Map(panels.map(p => [p.id, p]));
  const strings = def.strings.map(s => evaluateString(s, byId));
  const live = strings.filter(s => s.power > 0);
  if (!live.length) return { ...empty, strings };

  // Paralleled strings settle at the lowest string voltage; currents add.
  const busVoltage = Math.min(...live.map(s => s.voltage));
  const current = live.reduce((sum, s) => sum + s.current, 0);

  return {
    topology,
    voltage: Number(busVoltage.toFixed(2)),
    current: Number(current.toFixed(3)),
    power: Number((busVoltage * current).toFixed(2)),
    strings,
    bypassed: strings.flatMap(s => s.bypassed),
  };
}

/** Every topology ranked by computed power, best first. */
export function rankTopologies(panels: PanelMeasurement[]): ArrayResult[] {
  return (Object.keys(TOPOLOGY_DEFS) as TopologyType[])
    .filter(t => t !== 'SAFE_OFF')
    .map(t => evaluateTopology(t, panels))
    .sort((a, b) => b.power - a.power);
}

/** The topology the controller should run right now, and why. */
export function bestTopology(panels: PanelMeasurement[]): ArrayResult {
  return rankTopologies(panels)[0];
}
