import { evaluateTopology } from './topologyModel';
import { 
  PVArrayTelemetry, 
  PanelMeasurement, 
  TopologyType, 
  ScenarioType, 
  ProblemDiagnosis, 
  OptimizationDecision, 
  BeforeAfterComparison,
  CandidateEvaluation
} from '@/types/scada';

export class SimulationEngine {
  // ── Simulated site clock ────────────────────────────────────────────────
  // One tick is one simulated minute. The day starts at 06:00 and the sun
  // peaks around 13:00, so irradiance, temperature and every derived number
  // move together instead of sitting on a constant.
  // Opens mid-morning so the dashboard is never sitting at zero, then runs
  // two simulated minutes per tick: a few real minutes cover the whole day.
  public static readonly SIM_START_MIN = 11 * 60;
  public static readonly MINUTES_PER_TICK = 2;
  public static readonly TICKS_PER_DAY = 24 * 60;

  public static simMinutes(tick: number): number {
    return (this.SIM_START_MIN + tick * this.MINUTES_PER_TICK) % this.TICKS_PER_DAY;
  }

  public static clockLabel(tick: number): string {
    const m = this.simMinutes(tick);
    const hh = String(Math.floor(m / 60)).padStart(2, '0');
    const mm = String(m % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  /** Deterministic 0..1 hash so the same tick always yields the same weather. */
  private static hash(n: number): number {
    const x = Math.sin(n * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  }

  /** A passing cloud that shades one specific panel, repeated on a fixed cadence. */
  public static cloudAt(tick: number): { active: boolean; depth: number; panel: string | null } {
    const period = 40;
    const idx = Math.floor(tick / period);
    const phase = ((tick % period) + period) % period;
    const start = 8 + Math.floor(this.hash(idx * 3.7 + 5) * 14);
    const dur = 10 + Math.floor(this.hash(idx * 5.1 + 9) * 7);
    if (phase < start || phase >= start + dur) return { active: false, depth: 0, panel: null };
    const ramp = Math.sin(Math.PI * (phase - start) / dur);
    const depth = Math.min(0.72, 0.12 + 0.62 * ramp * (0.65 + 0.35 * this.hash(idx * 11.3 + 3)));
    const panels = ['PV1', 'PV2', 'PV3', 'PV4', 'PV5', 'PV6'];
    const panel = panels[Math.floor(this.hash(idx * 13.7 + 7) * 6) % 6];
    return { active: true, depth, panel };
  }

  /**
   * Deterministic history for the chart ranges, built from the same solar
   * model the live view uses. Every range is its own bucket series, so the
   * four buttons show four genuinely different windows.
   */
  public static rangeSeries(
    range: '1D' | '7D' | '1M' | '1Y',
    nowTick: number,
  ): { label: string; power: number; efficiency: number }[] {
    const nominalArray = 6 * this.NOMINAL_PANEL_P;

    const powerAt = (minutesOfDay: number, cloudFactor: number) => {
      const dayFrac = (minutesOfDay - 6 * 60) / 840;
      if (dayFrac <= 0 || dayFrac >= 1) return 0;
      const sun = Math.sin(Math.PI * dayFrac);
      const irr = 1010 * Math.pow(sun, 1.12) * cloudFactor;
      const temp = 21.5 + 9.5 * sun;
      const eff = (irr / 1000) * (1 - (temp - 25) * 0.004);
      return Math.max(0, nominalArray * eff);
    };

    const cloudForDay = (dayIndex: number) => 0.70 + 0.30 * this.hash(dayIndex * 3.1 + 11);

    const dayMean = (dayIndex: number) => {
      let sum = 0, n = 0;
      for (let m = 6 * 60; m <= 20 * 60; m += 30) { sum += powerAt(m, cloudForDay(dayIndex)); n++; }
      return sum / Math.max(1, n);
    };

    const todayIndex = Math.floor(nowTick / (this.TICKS_PER_DAY / this.MINUTES_PER_TICK));

    if (range === '1D') {
      // Hour by hour through the current simulated day, with that day's clouds.
      return Array.from({ length: 24 }, (_, h) => {
        const minutes = h * 60;
        const tickAtHour = Math.round((minutes - this.SIM_START_MIN + this.TICKS_PER_DAY) % this.TICKS_PER_DAY / this.MINUTES_PER_TICK) + nowTick - Math.floor((this.simMinutes(nowTick) - minutes + this.TICKS_PER_DAY) % this.TICKS_PER_DAY / this.MINUTES_PER_TICK);
        const cloud = this.cloudAt(Math.max(0, tickAtHour));
        const factor = cloud.active ? 1 - cloud.depth : 1;
        const power = powerAt(minutes, factor);
        return { label: `${String(h).padStart(2, '0')}:00`, power: Number(power.toFixed(2)), efficiency: Number((power / nominalArray * 100).toFixed(1)) };
      });
    }

    if (range === '7D') {
      const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const today = new Date().getDay();
      return Array.from({ length: 7 }, (_, i) => {
        const dayIndex = todayIndex - (6 - i);
        const power = dayMean(dayIndex);
        return {
          label: days[(today - (6 - i) + 70) % 7],
          power: Number(power.toFixed(2)),
          efficiency: Number((power / nominalArray * 100).toFixed(1)),
        };
      });
    }

    if (range === '1M') {
      return Array.from({ length: 30 }, (_, i) => {
        const dayIndex = todayIndex - (29 - i);
        const power = dayMean(dayIndex);
        return {
          label: `D${i + 1}`,
          power: Number(power.toFixed(2)),
          efficiency: Number((power / nominalArray * 100).toFixed(1)),
        };
      });
    }

    // 1Y: monthly means with a seasonal swing.
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return months.map((label, m) => {
      const seasonal = 0.62 + 0.38 * Math.sin(Math.PI * (m + 1.5) / 12);
      let sum = 0;
      for (let d = 0; d < 30; d++) sum += dayMean(todayIndex - (29 - d));
      const power = (sum / 30) * seasonal * (0.9 + 0.2 * this.hash(m * 7.7 + 3));
      return { label, power: Number(power.toFixed(2)), efficiency: Number((power / nominalArray * 100).toFixed(1)) };
    });
  }

  /** Sun position -> irradiance, ambient temperature and cloud shadow. */
  public static environment(tick: number): {
    minutes: number;
    sun: number;
    irradiance: number;
    ambientTemp: number;
    cloud: { active: boolean; depth: number; panel: string | null };
  } {
    const minutes = this.simMinutes(tick);
    // Anchored to real sunrise/sunset, not to the start time: 06:00 -> 0,
    // 13:00 -> 1, 20:00 -> 0.
    const dayFrac = (minutes - 6 * 60) / 840;
    const sun = dayFrac <= 0 || dayFrac >= 1 ? 0 : Math.sin(Math.PI * dayFrac);
    const clearSky = 1010 * Math.pow(sun, 1.12);
    const cloud = this.cloudAt(tick);
    const irradiance = Math.max(0, clearSky * (1 - cloud.depth));
    const ambientTemp = 21.5 + 9.5 * sun - 2.5 * cloud.depth;
    return { minutes, sun, irradiance, ambientTemp, cloud };
  }

  // Nominal specifications for six modules
  private static readonly NOMINAL_PANEL_V = 9.8; // Volts
  private static readonly NOMINAL_PANEL_I = 0.22; // Amperes
  private static readonly NOMINAL_PANEL_P = 2.156; // Watts per module (~2.16W)
  private static readonly NOMINAL_ARRAY_P = 12.936; // Total ~12.94 W in 6P or 3S2P baseline

  /**
   * Generates continuous telemetry packet based on scenario and active topology
   */
  public static generateTelemetry(
    scenario: ScenarioType,
    currentTopology: TopologyType,
    tick: number,
    forcedShade: Record<string, number> = {}
  ): PVArrayTelemetry {
    const timestamp = new Date().toISOString();
    const noise = Math.sin(tick * 0.2) * 0.015;

    // One site clock drives the whole page: sun position, ambient temperature,
    // and a deterministic cloud field that shades one specific panel.
    const env = SimulationEngine.environment(tick);
    let baseIrradiance = env.irradiance; // W/m²
    let baseTemp = env.ambientTemp; // °C

    if (scenario === 'IRRADIANCE_VARIATION') {
      baseIrradiance = baseIrradiance * 0.62;
    }
    if (scenario === 'TEMPERATURE_VARIATION') {
      baseTemp = baseTemp + 12;
    }

    const commsHealth = scenario === 'COMMUNICATION_LOSS' ? 'DISCONNECTED' : 'CONNECTED';
    const lastSeenMsAgo = scenario === 'COMMUNICATION_LOSS' ? 12400 : 800;

    // Default healthy panel setup
    const panelConfigs: Array<{
      id: string;
      name: string;
      vMult: number;
      iMult: number;
      tempOffset: number;
      status: PanelMeasurement['status'];
      quality: PanelMeasurement['quality'];
      source: string;
    }> = [
      { id: 'PV1', name: 'Panel 1', vMult: 1.0, iMult: 1.0, tempOffset: 0, status: 'HEALTHY', quality: 'GOOD', source: 'INA219-PV1' },
      { id: 'PV2', name: 'Panel 2', vMult: 0.99, iMult: 1.0, tempOffset: 0.5, status: 'HEALTHY', quality: 'GOOD', source: 'INA219-PV2' },
      { id: 'PV3', name: 'Panel 3', vMult: 1.01, iMult: 0.99, tempOffset: -0.2, status: 'HEALTHY', quality: 'GOOD', source: 'INA219-PV3' },
      { id: 'PV4', name: 'Panel 4', vMult: 1.0, iMult: 1.0, tempOffset: 0.1, status: 'HEALTHY', quality: 'GOOD', source: 'INA219-PV4' },
      { id: 'PV5', name: 'Panel 5', vMult: 1.0, iMult: 1.0, tempOffset: 0.3, status: 'HEALTHY', quality: 'GOOD', source: 'INA219-PV5' },
      { id: 'PV6', name: 'Panel 6', vMult: 0.98, iMult: 1.01, tempOffset: -0.4, status: 'HEALTHY', quality: 'GOOD', source: 'INA219-PV6' },
    ];

    // Apply scenario disturbances
    if (scenario === 'PARTIAL_SHADING_PV5' || scenario === 'SUCCESSFUL_RECONFIGURATION' || scenario === 'FAILED_RECONFIGURATION_ROLLBACK') {
      // PV5 is shaded (power drops ~39%)
      panelConfigs[4].iMult = 0.61;
      panelConfigs[4].vMult = 0.92;
      panelConfigs[4].tempOffset = 3.2;
      panelConfigs[4].status = 'SHADED';
    } else if (scenario === 'MULTIPLE_SHADING') {
      // PV2 and PV5 shaded
      panelConfigs[1].iMult = 0.55;
      panelConfigs[1].vMult = 0.88;
      panelConfigs[1].status = 'SHADED';

      panelConfigs[4].iMult = 0.58;
      panelConfigs[4].vMult = 0.90;
      panelConfigs[4].status = 'SHADED';
    } else if (scenario === 'SENSOR_FAILURE_PV4') {
      panelConfigs[3].quality = 'BAD';
      panelConfigs[3].status = 'SENSOR_FAULT';
      panelConfigs[3].vMult = 0;
      panelConfigs[3].iMult = 0;
    }

    if (scenario === 'COMMUNICATION_LOSS') {
      panelConfigs.forEach(p => (p.quality = 'STALE'));
    }

    // A passing cloud shades exactly one panel.
    if (env.cloud.panel) {
      const cIdx = panelConfigs.findIndex(p => p.id === env.cloud.panel);
      if (cIdx >= 0 && panelConfigs[cIdx].status === 'HEALTHY') {
        panelConfigs[cIdx].iMult *= 1 - env.cloud.depth;
        panelConfigs[cIdx].vMult *= 1 - env.cloud.depth * 0.62;
        panelConfigs[cIdx].tempOffset -= 1.5;
        panelConfigs[cIdx].status = 'SHADED';
      }
    }

    // Operator-forced shading from the control panel.
    Object.entries(forcedShade).forEach(([id, depth]) => {
      const fIdx = panelConfigs.findIndex(p => p.id === id);
      if (fIdx >= 0 && depth > 0 && panelConfigs[fIdx].status === 'HEALTHY') {
        panelConfigs[fIdx].iMult *= 1 - depth;
        panelConfigs[fIdx].vMult *= 1 - depth * 0.62;
        panelConfigs[fIdx].tempOffset -= 1.5;
        panelConfigs[fIdx].status = 'SHADED';
      }
    });

    // Build panel measurements
    const panels: PanelMeasurement[] = panelConfigs.map(pConfig => {
      const irrFactor = baseIrradiance / 1000;
      const tempCoeff = 1 - (baseTemp + pConfig.tempOffset - 25) * 0.004;

      const expectedP = this.NOMINAL_PANEL_P * irrFactor * tempCoeff;
      
      // Small independent drift on every channel, so values never sit frozen.
      const jitter = 1 + (SimulationEngine.hash(tick * 1.7 + pConfig.id.charCodeAt(pConfig.id.length - 1) * 31) - 0.5) * 0.014;
      let measuredV = (this.NOMINAL_PANEL_V * pConfig.vMult * tempCoeff + noise) * jitter;
      let measuredI = (this.NOMINAL_PANEL_I * pConfig.iMult * irrFactor + noise * 0.01) * jitter;

      if (pConfig.quality === 'BAD') {
        measuredV = 0;
        measuredI = 0;
      }

      let measuredP = measuredV * measuredI;
      if (measuredP < 0) measuredP = 0;

      const healthIndex = expectedP > 0 ? Math.min(1.0, Math.max(0.0, measuredP / expectedP)) : 1.0;

      return {
        id: pConfig.id,
        name: pConfig.name,
        voltage: Number(measuredV.toFixed(2)),
        current: Number(measuredI.toFixed(3)),
        power: Number(measuredP.toFixed(3)),
        temperature: Number((baseTemp + pConfig.tempOffset).toFixed(1)),
        irradiance: Number(baseIrradiance.toFixed(0)),
        expectedPower: Number(expectedP.toFixed(3)),
        healthIndex: Number(healthIndex.toFixed(2)),
        status: pConfig.status,
        quality: pConfig.quality,
        source: pConfig.source,
        timestamp,
      };
    });

    // Array totals come from the electrical model, so the wiring diagram, the
    // gain numbers and the optimizer can never disagree.
    const electrical = evaluateTopology(currentTopology, panels);
    const totalV = electrical.voltage;
    const totalI = electrical.current;
    const totalP = electrical.power;

    const theoreticalMax = panels.reduce((sum, p) => sum + p.expectedPower, 0);
    const arrayEfficiency = theoreticalMax > 0 ? (totalP / theoreticalMax) * 100 : 0;

    return {
      deviceId: 'REVARQ-PV-CTRL-01',
      timestamp,
      topology: currentTopology,
      totalPower: Number(totalP.toFixed(2)),
      totalVoltage: Number(totalV.toFixed(2)),
      totalCurrent: Number(totalI.toFixed(3)),
      arrayEfficiency: Number(arrayEfficiency.toFixed(1)),
      panels,
      isSimulated: true,
      commsHealth,
      lastSeenMsAgo,
    };
  }

  /**
   * Generates problem diagnosis for current array state
   */
  public static diagnoseProblems(telemetry: PVArrayTelemetry): ProblemDiagnosis | null {
    if (telemetry.commsHealth === 'DISCONNECTED') {
      return {
        id: 'DIAG-COMM-LOSS',
        asset: 'Controller Link',
        condition: 'CONTROLLER COMMUNICATION LOST',
        measuredPower: telemetry.totalPower,
        expectedPower: 12.94,
        powerDeviationPct: -100,
        suspectedCause: 'Field bus offline or power loss to ESP32 gateway',
        confidence: 'HIGH',
        evidence: 'Last telemetry packet received > 12 seconds ago. Data marked STALE.',
        impact: 'Loss of live SCADA visibility and remote decision control',
        recommendedTopology: telemetry.topology,
        expectedGainPct: 0,
        timestamp: telemetry.timestamp,
      };
    }

    const faultySensor = telemetry.panels.find(p => p.quality === 'BAD');
    if (faultySensor) {
      return {
        id: 'DIAG-SENSOR-FAIL',
        asset: faultySensor.id,
        condition: `${faultySensor.id} SENSOR MEASUREMENT INVALID`,
        measuredPower: 0,
        expectedPower: faultySensor.expectedPower,
        powerDeviationPct: -100,
        suspectedCause: 'INA219 channel I2C communication error or loose wire',
        confidence: 'HIGH',
        evidence: `Channel ${faultySensor.source} returned invalid 0V/0A reading.`,
        impact: `Optimization engine must exclude ${faultySensor.id} from current evaluation.`,
        recommendedTopology: '3S2P',
        expectedGainPct: 0,
        timestamp: telemetry.timestamp,
      };
    }

    const shadedPanel = telemetry.panels.find(p => p.healthIndex < 0.75);
    if (!shadedPanel) return null;

    const devPct = Number(((shadedPanel.power / shadedPanel.expectedPower - 1) * 100).toFixed(1));

    return {
      id: `DIAG-${shadedPanel.id}-SHADE`,
      asset: shadedPanel.id,
      condition: `${shadedPanel.id} UNDERPERFORMANCE DETECTED`,
      measuredPower: shadedPanel.power,
      expectedPower: shadedPanel.expectedPower,
      powerDeviationPct: devPct,
      suspectedCause: 'Partial shading / localized soiling suspected under current irradiance',
      confidence: 'HIGH',
      evidence: `Measured ${shadedPanel.power} W vs expected reference ${shadedPanel.expectedPower} W (${devPct}% deviation). Health index H_${shadedPanel.id} = ${shadedPanel.healthIndex}.`,
      impact: `Restricts string current in series topology, reducing overall array contribution.`,
      recommendedTopology: '3S2P',
      expectedGainPct: 18.4,
      timestamp: telemetry.timestamp,
    };
  }

  /**
   * Evaluates all candidate topologies for decision provenance
   */
  public static evaluateCandidates(
    telemetry: PVArrayTelemetry,
    shadedPanelId: string = 'PV5'
  ): CandidateEvaluation[] {
    const isPV5Shaded = telemetry.panels.some(p => p.id === shadedPanelId && p.healthIndex < 0.75);

    if (!isPV5Shaded) {
      return [
        { topology: '6P', predictedPower: 12.80, isValid: true, reason: 'High current, moderate efficiency', expectedGainPct: 0 },
        { topology: '2S3P', predictedPower: 12.90, isValid: true, reason: 'Balanced voltage and current', expectedGainPct: 0.8 },
        { topology: '3S2P', predictedPower: 12.94, isValid: true, reason: 'Optimal baseline output for healthy modules', expectedGainPct: 1.1 },
        { topology: 'SAFE_OFF', predictedPower: 0.0, isValid: true, reason: 'Emergency electrical isolation state', expectedGainPct: -100 }
      ];
    }

    return [
      { topology: '6P', predictedPower: 18.20, isValid: true, reason: 'Parallel connection prevents single-string bottleneck', expectedGainPct: 0 },
      { topology: '2S3P', predictedPower: 20.10, isValid: true, reason: 'Reduced series bottleneck across 3 strings', expectedGainPct: +10.4 },
      { topology: '3S2P', predictedPower: 21.70, isValid: true, reason: 'Highest predicted power balancing string V and I', expectedGainPct: +19.2 },
      { topology: 'SAFE_OFF', predictedPower: 0.00, isValid: true, reason: 'Safety interlock break-before-make transition', expectedGainPct: -100 }
    ];
  }

  /**
   * Generates explainable optimization decision
   */
  public static generateDecision(
    telemetry: PVArrayTelemetry,
    diagnosis: ProblemDiagnosis | null
  ): OptimizationDecision {
    const candidates = this.evaluateCandidates(telemetry);
    const selectedCandidate = candidates.reduce((best, c) => (c.isValid && c.predictedPower > best.predictedPower ? c : best), candidates[0]);

    if (!diagnosis) {
      return {
        id: `OPT-NOMINAL-${Date.now()}`,
        observedCondition: 'ARRAY OPERATING NORMALLY',
        evidence: 'All six PV modules operating within ±3% of reference power.',
        candidates,
        selectedTopology: '3S2P',
        reason: '3S2P provides the highest system voltage and efficiency under uniform irradiance.',
        confidence: 'HIGH',
        expectedGainPct: 0,
        timestamp: new Date().toISOString(),
      };
    }

    return {
      id: `OPT-${diagnosis.asset}-${Date.now()}`,
      observedCondition: diagnosis.condition,
      evidence: diagnosis.evidence,
      candidates,
      selectedTopology: selectedCandidate.topology,
      reason: `Highest predicted valid power (${selectedCandidate.predictedPower} W) while satisfying interlock and voltage constraints.`,
      confidence: 'HIGH',
      expectedGainPct: selectedCandidate.expectedGainPct,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Generates Before/After verification comparison
   */
  public static calculateBeforeAfter(
    beforePower: number = 18.20,
    afterPower: number = 21.40,
    expectedGainPct: number = 18.4,
    forceFailure: boolean = false
  ): BeforeAfterComparison {
    const actualAfter = forceFailure ? 18.55 : afterPower;
    const deltaPowerW = Number((actualAfter - beforePower).toFixed(2));
    const relativeGainPct = Number(((actualAfter / beforePower - 1) * 100).toFixed(1));
    const predictionErrorPp = Number((relativeGainPct - expectedGainPct).toFixed(1));
    
    // Verification rule: actual gain must be >= +10% to PASS
    const verificationStatus = relativeGainPct >= 10.0 && !forceFailure ? 'PASS' : 'FAILED';

    return {
      before: {
        topology: '6P',
        power: beforePower,
        voltage: 27.8,
        current: 0.65,
        efficiency: 71.4,
        pv5Health: 0.61,
      },
      after: {
        topology: '3S2P',
        power: actualAfter,
        voltage: 27.2,
        current: 0.79,
        efficiency: forceFailure ? 72.8 : 84.9,
        pv5Health: forceFailure ? 0.63 : 0.84,
      },
      deltaPowerW,
      relativeGainPct,
      efficiencyGainPp: forceFailure ? +1.4 : +13.5,
      expectedGainPct,
      predictionErrorPp,
      verificationStatus,
      timestamp: new Date().toISOString(),
    };
  }
}
