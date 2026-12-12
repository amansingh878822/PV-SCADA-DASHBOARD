// Canonical Domain Types for REVARQ Platform

export type DataQuality = 
  | 'GOOD' 
  | 'UNCERTAIN' 
  | 'BAD' 
  | 'STALE' 
  | 'OUT_OF_RANGE' 
  | 'ESTIMATED' 
  | 'SIMULATED';

export type TopologyType = '6P' | '2S3P' | '3S2P' | 'SAFE_OFF';

export type AlarmSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFO';

export type AlarmStatus = 'ACTIVE' | 'ACKNOWLEDGED' | 'CLEARED' | 'ARCHIVED';

export type CommandState = 
  | 'IDLE'
  | 'REQUESTED'
  | 'AUTHORIZING'
  | 'VALIDATING'
  | 'SAFE_ISOLATION'
  | 'DISCONNECTING'
  | 'CONFIGURING'
  | 'ACTIVATING'
  | 'STABILIZING'
  | 'VERIFYING'
  | 'COMPLETE'
  | 'FAILED'
  | 'ROLLBACK';

export interface PanelMeasurement {
  id: string; // 'PV1' .. 'PV6'
  name: string; // 'Panel 1' .. 'Panel 6'
  voltage: number; // V
  current: number; // A
  power: number; // W
  temperature: number; // °C
  irradiance: number; // W/m²
  expectedPower: number; // W (Reference under irradiance/temp)
  healthIndex: number; // H_i = P_i / P_expected (0.0 to 1.0)
  status: 'HEALTHY' | 'DEGRADED' | 'CRITICAL' | 'SHADED' | 'SENSOR_FAULT' | 'OFF';
  quality: DataQuality;
  source: string; // e.g. 'INA219-PV5'
  timestamp: string;
}

export interface PVArrayTelemetry {
  deviceId: string;
  timestamp: string;
  topology: TopologyType;
  totalPower: number; // W
  totalVoltage: number; // V
  totalCurrent: number; // A
  arrayEfficiency: number; // %
  panels: PanelMeasurement[];
  isSimulated: boolean;
  commsHealth: 'CONNECTED' | 'DEGRADED' | 'DISCONNECTED' | 'STALE';
  lastSeenMsAgo: number;
}

export interface ProblemDiagnosis {
  id: string;
  asset: string; // e.g. 'PV5' or 'Array'
  condition: string; // e.g. 'PV5 UNDERPERFORMANCE'
  measuredPower: number;
  expectedPower: number;
  powerDeviationPct: number; // e.g. -39.0%
  suspectedCause: string; // e.g. 'Partial shading'
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  evidence: string;
  impact: string; // e.g. 'Reduced string current by 39%'
  recommendedTopology: TopologyType;
  expectedGainPct: number; // e.g. +18.4%
  timestamp: string;
}

export interface CandidateEvaluation {
  topology: TopologyType;
  predictedPower: number; // W
  isValid: boolean; // Constraint validity
  reason: string;
  expectedGainPct: number;
}

export interface OptimizationDecision {
  id: string;
  observedCondition: string;
  evidence: string;
  candidates: CandidateEvaluation[];
  selectedTopology: TopologyType;
  reason: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  expectedGainPct: number;
  timestamp: string;
}

export interface BeforeAfterComparison {
  before: {
    topology: TopologyType;
    power: number;
    voltage: number;
    current: number;
    efficiency: number;
    pv5Health: number;
  };
  after: {
    topology: TopologyType;
    power: number;
    voltage: number;
    current: number;
    efficiency: number;
    pv5Health: number;
  };
  deltaPowerW: number;
  relativeGainPct: number;
  efficiencyGainPp: number;
  expectedGainPct: number;
  predictionErrorPp: number;
  verificationStatus: 'PASS' | 'FAILED' | 'PENDING';
  timestamp: string;
}

export interface Alarm {
  id: string;
  timestamp: string;
  asset: string;
  source: string;
  severity: AlarmSeverity;
  condition: string;
  description: string;
  evidence: string;
  suspectedCause: string;
  status: AlarmStatus;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
}

export interface SOEEvent {
  id: string;
  timestamp: string;
  actor: 'CONTROLLER' | 'OPTIMIZER' | 'OPERATOR' | 'SYSTEM';
  eventType: 'TELEMETRY' | 'ALARM' | 'OPTIMIZATION' | 'COMMAND' | 'SWITCHING' | 'VERIFICATION' | 'FAULT' | 'SYSTEM';
  message: string;
  details?: Record<string, any>;
}

export interface CommandRequest {
  commandId: string;
  requestedTopology: TopologyType;
  reason: string;
  requestedBy: string; // 'optimizer' | 'operator'
  expectedGainPct: number;
  state: CommandState;
  progressPct: number;
  validationMessage?: string;
  startedAt: string;
  completedAt?: string;
  error?: string;
}

export type ScenarioType = 
  | 'NORMAL'
  | 'PARTIAL_SHADING_PV5'
  | 'MULTIPLE_SHADING'
  | 'IRRADIANCE_VARIATION'
  | 'TEMPERATURE_VARIATION'
  | 'SENSOR_FAILURE_PV4'
  | 'COMMUNICATION_LOSS'
  | 'SUCCESSFUL_RECONFIGURATION'
  | 'FAILED_RECONFIGURATION_ROLLBACK';
