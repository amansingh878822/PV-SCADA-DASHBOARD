import { create } from 'zustand';
import { 
  PVArrayTelemetry, 
  TopologyType, 
  ScenarioType, 
  ProblemDiagnosis, 
  OptimizationDecision, 
  BeforeAfterComparison, 
  Alarm, 
  SOEEvent, 
  CommandRequest 
} from '@/types/scada';
import { SimulationEngine } from '@/services/simulationEngine';
import { rankTopologies } from '@/services/topologyModel';

interface ScadaStoreState {
  // Scenario & Playback Controls
  scenario: ScenarioType;
  isPlaying: boolean;
  tick: number;
  /** When true the controller re-picks the topology itself as conditions change. */
  autoMode: boolean;
  /** Panels the operator has forced into shade, as panelId -> depth 0..1. */
  shadedPanels: Record<string, number>;
  selectedAssetId: string | null; // e.g. 'PV5' or '3S2P' for cross-highlighting

  // SCADA Data Objects
  telemetry: PVArrayTelemetry;
  activeTopology: TopologyType;
  diagnosis: ProblemDiagnosis | null;
  decision: OptimizationDecision | null;
  beforeAfter: BeforeAfterComparison | null;
  alarms: Alarm[];
  events: SOEEvent[];
  activeCommand: CommandRequest | null;

  // Actions
  setScenario: (scenario: ScenarioType) => void;
  setAutoMode: (on: boolean) => void;
  setPanelShade: (panelId: string, depth: number | null) => void;
  togglePlay: () => void;
  nextTick: () => void;
  selectAsset: (assetId: string | null) => void;
  acknowledgeAlarm: (alarmId: string, operatorName?: string) => void;
  requestTopologyChange: (targetTopology: TopologyType, reason?: string) => Promise<void>;
  resetSimulation: () => void;
}

export const useScadaStore = create<ScadaStoreState>((set, get) => {
  const initialScenario: ScenarioType = 'NORMAL';
  const initialTopology: TopologyType = '6P';
  const initialTelemetry = SimulationEngine.generateTelemetry(initialScenario, initialTopology, 0);
  const initialDecision = SimulationEngine.generateDecision(initialTelemetry, null);

  const initialAlarms: Alarm[] = [
    {
      id: 'ALM-SYS-001',
      timestamp: new Date().toISOString(),
      asset: 'REVARQ Controller',
      source: 'ESP32-GATEWAY',
      severity: 'INFO',
      condition: 'SYSTEM INITIALIZED',
      description: 'PV-SCADA telemetry stream active and synchronized.',
      evidence: 'BBM switching matrix certified. Sensor bus channels 0-5 online.',
      suspectedCause: 'Normal startup sequence',
      status: 'ACTIVE',
    }
  ];

  const initialEvents: SOEEvent[] = [
    {
      id: 'SOE-001',
      timestamp: new Date(Date.now() - 60000).toISOString(),
      actor: 'CONTROLLER',
      eventType: 'SYSTEM',
      message: 'Controller connected to EMQX MQTT broker & WebSocket gateway.',
    },
    {
      id: 'SOE-002',
      timestamp: new Date(Date.now() - 30000).toISOString(),
      actor: 'SYSTEM',
      eventType: 'TELEMETRY',
      message: 'Six INA219 sensors initialized on TCA9548A multiplexer channels 0-5.',
    }
  ];

  return {
    scenario: initialScenario,
    isPlaying: true,
    tick: 0,
    autoMode: true,
    shadedPanels: {},
    selectedAssetId: null,

    telemetry: initialTelemetry,
    activeTopology: initialTopology,
    diagnosis: null,
    decision: initialDecision,
    beforeAfter: null,
    alarms: initialAlarms,
    events: initialEvents,
    activeCommand: null,

    setScenario: (newScenario: ScenarioType) => {
      const state = get();
      let newTopology: TopologyType = '6P';

      if (newScenario === 'SUCCESSFUL_RECONFIGURATION' || newScenario === 'FAILED_RECONFIGURATION_ROLLBACK') {
        newTopology = '3S2P';
      }

      const telemetry = SimulationEngine.generateTelemetry(newScenario, newTopology, state.tick, state.shadedPanels);
      const diagnosis = SimulationEngine.diagnoseProblems(telemetry);
      const decision = SimulationEngine.generateDecision(telemetry, diagnosis);

      let beforeAfter: BeforeAfterComparison | null = null;
      let newAlarms = [...state.alarms];

      if (newScenario === 'PARTIAL_SHADING_PV5') {
        const existingAlm = newAlarms.find(a => a.id === 'ALM-PV5-SHADE');
        if (!existingAlm) {
          newAlarms.unshift({
            id: 'ALM-PV5-SHADE',
            timestamp: new Date().toISOString(),
            asset: 'PV5',
            source: 'INA219-PV5',
            severity: 'HIGH',
            condition: 'PV5 UNDERPERFORMANCE',
            description: 'PV5 output power dropped 39.0% below reference model.',
            evidence: 'Measured 1.28 W vs expected 2.10 W reference under current irradiance.',
            suspectedCause: 'Partial shading / localized obstruction',
            status: 'ACTIVE',
          });
        }
      } else if (newScenario === 'SUCCESSFUL_RECONFIGURATION') {
        beforeAfter = SimulationEngine.calculateBeforeAfter(18.20, 21.40, 18.4, false);
      } else if (newScenario === 'FAILED_RECONFIGURATION_ROLLBACK') {
        beforeAfter = SimulationEngine.calculateBeforeAfter(18.20, 18.55, 18.4, true);
        newAlarms.unshift({
          id: 'ALM-VERIF-FAIL',
          timestamp: new Date().toISOString(),
          asset: 'Array Reconfiguration',
          source: 'VERIFICATION_ENGINE',
          severity: 'CRITICAL',
          condition: 'POST-SWITCH VERIFICATION FAILED',
          description: 'Measured power gain (+1.9%) fell below minimum threshold (+10.0%).',
          evidence: 'Expected +18.4% gain, actual post-switch output only 18.55 W.',
          suspectedCause: 'Unexpected localized impedance or secondary shade shift',
          status: 'ACTIVE',
        });
      }

      const newEvent: SOEEvent = {
        id: `SOE-${Date.now()}`,
        timestamp: new Date().toISOString(),
        actor: 'OPERATOR',
        eventType: 'SYSTEM',
        message: `Simulation scenario changed to ${newScenario}`,
      };

      set({
        scenario: newScenario,
        activeTopology: newTopology,
        telemetry,
        diagnosis,
        decision,
        beforeAfter,
        alarms: newAlarms,
        events: [newEvent, ...state.events],
      });
    },

    setAutoMode: (on: boolean) => set({ autoMode: on }),

    setPanelShade: (panelId: string, depth: number | null) => set(state => {
      const next = { ...state.shadedPanels };
      if (depth === null) delete next[panelId];
      else next[panelId] = depth;
      return { shadedPanels: next };
    }),

    togglePlay: () => set(state => ({ isPlaying: !state.isPlaying })),

    nextTick: () => {
      const state = get();
      const nextTickVal = state.tick + 1;

      let topology = state.activeTopology;
      let beforeAfter = state.beforeAfter;
      let events = state.events;

      // AUTO optimizer: the controller follows the array's condition on its own,
      // unless the operator has taken manual control or a command is in flight.
      const commandInFlight = !!state.activeCommand
        && !['COMPLETE', 'FAILED', 'ROLLBACK'].includes(state.activeCommand.state);
      if (state.autoMode && !commandInFlight) {
        const probe = SimulationEngine.generateTelemetry(state.scenario, state.activeTopology, nextTickVal, state.shadedPanels);
        // Evaluate every valid topology from the same electrical model and take
        // the one that actually computes the most power.
        const ranked = rankTopologies(probe.panels);
        const best = ranked[0];
        const current = ranked.find(r => r.topology === state.activeTopology);
        const currentPower = current ? current.power : probe.totalPower;
        const mismatch = probe.panels.some(p => p.status === 'SHADED' && p.healthIndex < 0.92);

        // A 2% margin stops the controller oscillating between two close options.
        if (best && best.topology !== state.activeTopology && best.power > currentPower * 1.02) {
          const target: TopologyType = best.topology;
          const after = SimulationEngine.generateTelemetry(state.scenario, target, nextTickVal, state.shadedPanels);
          const gainPct = probe.totalPower > 0
            ? (after.totalPower / probe.totalPower - 1) * 100
            : 0;
          topology = target;
          if (probe.totalPower > 0 && gainPct > 0.5) {
            beforeAfter = SimulationEngine.calculateBeforeAfter(
              Number(probe.totalPower.toFixed(2)),
              Number(after.totalPower.toFixed(2)),
              Number(gainPct.toFixed(1)),
              false,
            );
          }
          const autoEvent: SOEEvent = {
            id: `SOE-AUTO-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actor: 'CONTROLLER',
            eventType: 'SWITCHING',
            message: mismatch
              ? `AUTO optimizer: mismatch detected (${probe.panels.filter(p => p.status === 'SHADED').map(p => p.id).join(', ') || 'string imbalance'}), switched ${state.activeTopology} → ${target} for ${gainPct >= 0 ? '+' : ''}${gainPct.toFixed(1)}%`
              : `AUTO optimizer: sky clear again, returned ${state.activeTopology} → ${target} (${gainPct >= 0 ? '+' : ''}${gainPct.toFixed(1)}%)`,
          };
          events = [autoEvent, ...state.events].slice(0, 60);
        }
      }

      const telemetry = SimulationEngine.generateTelemetry(state.scenario, topology, nextTickVal, state.shadedPanels);
      const diagnosis = SimulationEngine.diagnoseProblems(telemetry);

      set({
        tick: nextTickVal,
        activeTopology: topology,
        telemetry,
        diagnosis,
        beforeAfter,
        events,
      });
    },

    selectAsset: (assetId: string | null) => set({ selectedAssetId: assetId }),

    acknowledgeAlarm: (alarmId: string, operatorName: string = 'Operations Manager') => {
      set(state => ({
        alarms: state.alarms.map(a => 
          a.id === alarmId 
            ? { ...a, status: 'ACKNOWLEDGED', acknowledgedBy: operatorName, acknowledgedAt: new Date().toISOString() } 
            : a
        ),
        events: [
          {
            id: `SOE-ACK-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actor: 'OPERATOR',
            eventType: 'ALARM',
            message: `Alarm ${alarmId} acknowledged by ${operatorName}`,
          },
          ...state.events,
        ]
      }));
    },

    requestTopologyChange: async (targetTopology: TopologyType, reason: string = 'Operator command request') => {
      const state = get();
      const commandId = `CMD-${Date.now()}`;

      // 1. REQUESTED
      const req: CommandRequest = {
        commandId,
        requestedTopology: targetTopology,
        reason,
        requestedBy: 'operator',
        expectedGainPct: 18.4,
        state: 'REQUESTED',
        progressPct: 10,
        startedAt: new Date().toISOString(),
      };

      set({ 
        autoMode: false,
        activeCommand: req,
        events: [
          {
            id: `SOE-CMD-REQ-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actor: 'OPERATOR',
            eventType: 'COMMAND',
            message: `Topology change request initiated: ${state.activeTopology} -> ${targetTopology}`,
          },
          ...state.events
        ] 
      });

      // Helper delay
      const sleep = (ms: number) => new Promise(res => setTimeout(res, ms));

      // 2. VALIDATING (Controller safety interlocks check)
      await sleep(600);
      set(s => ({
        activeCommand: s.activeCommand ? { ...s.activeCommand, state: 'VALIDATING', progressPct: 30 } : null
      }));

      // 3. SAFE_ISOLATION (Break-before-make master output relay open)
      await sleep(700);
      set(s => ({
        activeCommand: s.activeCommand ? { ...s.activeCommand, state: 'SAFE_ISOLATION', progressPct: 50 } : null,
        activeTopology: 'SAFE_OFF',
        telemetry: SimulationEngine.generateTelemetry(s.scenario, 'SAFE_OFF', s.tick, s.shadedPanels),
        events: [
          {
            id: `SOE-BBM-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actor: 'CONTROLLER',
            eventType: 'SWITCHING',
            message: 'Break-before-make isolation: Master output relay K9 OPEN.',
          },
          ...s.events
        ]
      }));

      // 4. CONFIGURING & ACTIVATING
      await sleep(800);
      set(s => ({
        activeCommand: s.activeCommand ? { ...s.activeCommand, state: 'CONFIGURING', progressPct: 75 } : null
      }));

      await sleep(600);
      const newTelem = SimulationEngine.generateTelemetry(state.scenario, targetTopology, state.tick, state.shadedPanels);

      set(s => ({
        activeCommand: s.activeCommand ? { ...s.activeCommand, state: 'VERIFYING', progressPct: 90 } : null,
        activeTopology: targetTopology,
        telemetry: newTelem,
      }));

      // 5. POST-SWITCH VERIFICATION
      await sleep(700);

      const isFailureCase = state.scenario === 'FAILED_RECONFIGURATION_ROLLBACK';
      const beforeAfterResult = SimulationEngine.calculateBeforeAfter(18.20, 21.40, 18.4, isFailureCase);

      if (isFailureCase) {
        // Rollback state machine
        set(s => ({
          activeCommand: s.activeCommand ? { 
            ...s.activeCommand, 
            state: 'ROLLBACK', 
            progressPct: 100,
            error: 'Verification failed: actual gain +1.9% < threshold +10.0%. System rolled back to 6P.'
          } : null,
          activeTopology: '6P',
          beforeAfter: beforeAfterResult,
          telemetry: SimulationEngine.generateTelemetry(s.scenario, '6P', s.tick),
          events: [
            {
              id: `SOE-ROLLBACK-${Date.now()}`,
              timestamp: new Date().toISOString(),
              actor: 'CONTROLLER',
              eventType: 'VERIFICATION',
              message: `Verification FAILED (+1.9% vs +18.4% expected). Rolling back to safe baseline 6P.`,
            },
            ...s.events
          ]
        }));
      } else {
        // Verified Success
        set(s => ({
          activeCommand: s.activeCommand ? { 
            ...s.activeCommand, 
            state: 'COMPLETE', 
            progressPct: 100,
            completedAt: new Date().toISOString()
          } : null,
          beforeAfter: beforeAfterResult,
          events: [
            {
              id: `SOE-VERIFIED-${Date.now()}`,
              timestamp: new Date().toISOString(),
              actor: 'CONTROLLER',
              eventType: 'VERIFICATION',
              message: `Topology transition to ${targetTopology} VERIFIED. Power recovered: 18.2W -> 21.4W (+17.6%).`,
            },
            ...s.events
          ]
        }));
      }
    },

    resetSimulation: () => {
      const state = get();
      const telemetry = SimulationEngine.generateTelemetry('NORMAL', '6P', 0);
      const decision = SimulationEngine.generateDecision(telemetry, null);

      set({
        scenario: 'NORMAL',
        activeTopology: '6P',
        telemetry,
        diagnosis: null,
        decision,
        beforeAfter: null,
        activeCommand: null,
        tick: 0,
      });
    }
  };
});
