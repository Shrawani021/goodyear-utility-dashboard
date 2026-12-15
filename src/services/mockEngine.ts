import type {
  AlertRecord,
  Boiler,
  BoilerReadings,
  BoilerStatus,
  DemoState,
  EscalationLevel,
  Plant,
  TelemetryPoint,
  TimeRange,
  ThresholdRule,
} from "@/types";

export const PLANTS: Plant[] = [
  {
    id: "aurangabad",
    name: "Aurangabad",
    country: "India",
    countryFlag: "🇮🇳",
    timezone: "Asia/Kolkata",
    code: "AUR",
    city: "Chhatrapati Sambhajinagar",
    coordinates: { x: 28, y: 58 },
  },
  {
    id: "ballabgarh",
    name: "Ballabgarh",
    country: "India",
    countryFlag: "🇮🇳",
    timezone: "Asia/Kolkata",
    code: "BAL",
    city: "Faridabad",
    coordinates: { x: 34, y: 37 },
  },
  {
    id: "pulandian",
    name: "Pulandian",
    country: "China",
    countryFlag: "🇨🇳",
    timezone: "Asia/Shanghai",
    code: "PUL",
    city: "Dalian",
    coordinates: { x: 78, y: 29 },
  },
  {
    id: "kunshan",
    name: "Kunshan",
    country: "China",
    countryFlag: "🇨🇳",
    timezone: "Asia/Shanghai",
    code: "KUN",
    city: "Suzhou",
    coordinates: { x: 75, y: 46 },
  },
  {
    id: "qingdao",
    name: "Qingdao City",
    country: "China",
    countryFlag: "🇨🇳",
    timezone: "Asia/Shanghai",
    code: "QIN",
    city: "Qingdao",
    coordinates: { x: 81, y: 39 },
  },
  {
    id: "indonesia",
    name: "Indonesia",
    country: "Indonesia",
    countryFlag: "🇮🇩",
    timezone: "Asia/Jakarta",
    code: "IDN",
    city: "Bogor",
    coordinates: { x: 65, y: 76 },
  },
  {
    id: "thailand",
    name: "Thailand",
    country: "Thailand",
    countryFlag: "🇹🇭",
    timezone: "Asia/Bangkok",
    code: "THA",
    city: "Rayong",
    coordinates: { x: 57, y: 60 },
  },
];

const boilerTypes = ["Fire-tube", "Water-tube", "Waste-heat", "Electric"] as const;
const fuels = ["Gas", "Coal", "Biomass", "Oil", "Electric"] as const;
const supervisors = ["A. Rao", "M. Chen", "S. Prakash", "L. Wijaya"];
const zones = ["A", "B", "C", "D", "E", "F"];

const randomFromSeed = (seed: number) => {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
};

const decimal = (value: number, precision = 1) => Number(value.toFixed(precision));

export const createThresholds = (): ThresholdRule[] => [
  { id: "pressure", metric: "Steam pressure", unit: "bar", warningLow: 12, warningHigh: 24, criticalLow: 10, criticalHigh: 26, durationSeconds: 30, hysteresis: 0.5, enabled: true },
  { id: "temperature", metric: "Steam temperature", unit: "°C", warningLow: 150, warningHigh: 230, criticalLow: 140, criticalHigh: 250, durationSeconds: 30, hysteresis: 2, enabled: true },
  { id: "drum", metric: "Drum level", unit: "%", warningLow: 35, warningHigh: 75, criticalLow: 25, criticalHigh: 85, durationSeconds: 15, hysteresis: 3, enabled: true },
  { id: "flue", metric: "Flue gas temperature", unit: "°C", warningLow: 80, warningHigh: 260, criticalLow: 60, criticalHigh: 300, durationSeconds: 45, hysteresis: 4, enabled: true },
  { id: "oxygen", metric: "O₂", unit: "%", warningLow: 2, warningHigh: 8, criticalLow: 1, criticalHigh: 10, durationSeconds: 60, hysteresis: 0.2, enabled: true },
  { id: "efficiency", metric: "Efficiency", unit: "%", warningLow: 78, warningHigh: null, criticalLow: 70, criticalHigh: null, durationSeconds: 45, hysteresis: 1, enabled: true },
  { id: "mass-balance", metric: "Feedwater / steam loss", unit: "%", warningLow: null, warningHigh: 8, criticalLow: null, criticalHigh: 12, durationSeconds: 60, hysteresis: 1, enabled: true },
  { id: "pressure-drop", metric: "Pressure drop rate", unit: "bar/min", warningLow: null, warningHigh: 1.5, criticalLow: null, criticalHigh: 2.5, durationSeconds: 20, hysteresis: 0.2, enabled: true },
  { id: "makeup", metric: "Makeup water flow", unit: "TPH", warningLow: 0, warningHigh: 3, criticalLow: 0, criticalHigh: 5, durationSeconds: 60, hysteresis: 0.5, enabled: true },
  { id: "sensor", metric: "Sensor offline timeout", unit: "sec", warningLow: null, warningHigh: 30, criticalLow: null, criticalHigh: 60, durationSeconds: 10, hysteresis: 0, enabled: true },
];

export const createEscalationPolicy = (): EscalationLevel[] => [
  { level: 1, recipient: "Supervisor", acknowledgeSeconds: 60, fixSeconds: 300, repeatMinutes: 5, channels: ["In-app", "Email"], criticalSkip: false },
  { level: 2, recipient: "Plant Manager", acknowledgeSeconds: 120, fixSeconds: 600, repeatMinutes: 10, channels: ["In-app", "Email", "SMS"], criticalSkip: false },
  { level: 3, recipient: "Owner", acknowledgeSeconds: 180, fixSeconds: 900, repeatMinutes: 15, channels: ["In-app", "Email", "SMS", "WhatsApp"], criticalSkip: true },
];

const createReadings = (random: () => number, capacity: number, status: BoilerStatus): BoilerReadings => {
  const active = status === "running" || status === "warning" || status === "critical";
  return {
    pressureBar: decimal(17.2 + random() * 5),
    temperatureC: decimal(176 + random() * 37, 0),
    steamFlowTph: active ? decimal(capacity * (0.62 + random() * 0.24)) : 0,
    feedwaterFlowTph: active ? decimal(capacity * (0.66 + random() * 0.25)) : 0,
    drumLevelPct: decimal(47 + random() * 14),
    flueGasTempC: decimal(138 + random() * 68, 0),
    oxygenPct: decimal(3.2 + random() * 2.8),
    efficiencyPct: decimal(83 + random() * 8),
  };
};

const PLANT_BOILER_COUNTS: Record<string, number> = {
  aurangabad: 4,
  ballabgarh: 3,
  pulandian: 3,
  kunshan: 4,
  qingdao: 2,
  indonesia: 2,
  thailand: 3,
};

const baseStatusFor = (index: number): BoilerStatus => {
  if (index === 4) return "maintenance";
  if (index === 3) return "standby";
  if (index === 2) return "stopped";
  return "running";
};

const createBoilers = (plants: Plant[]): Boiler[] => {
  const boilers: Boiler[] = [];

  plants.forEach((plant, plantIndex) => {
    const random = randomFromSeed(20261201 + plantIndex * 1307);
    const boilerCount = PLANT_BOILER_COUNTS[plant.id] ?? 3;
    for (let index = 1; index <= boilerCount; index += 1) {
      const status = index === 1 ? "running" : baseStatusFor((index + plantIndex) % 5);
      const type = boilerTypes[Math.floor(random() * boilerTypes.length)] ?? "Fire-tube";
      const fuel = fuels[Math.floor(random() * fuels.length)] ?? "Gas";
      const capacityTph = 8 + Math.floor(random() * 22);
      const tag = `${plant.code}-B-${String(index).padStart(3, "0")}`;
      const onHour = 5 + (index % 5);
      const offHour = 20 + (index % 4);
      boilers.push({
        id: tag.toLowerCase(),
        tag,
        plantId: plant.id,
        type,
        fuel,
        capacityTph,
        designPressureBar: 28 + Math.floor(random() * 7),
        zone: zones[(index + plantIndex) % zones.length] ?? "A",
        supervisor: supervisors[(index + plantIndex) % supervisors.length] ?? supervisors[0] ?? "A. Rao",
        manager: `${plant.name} Plant Manager`,
        status,
        readings: createReadings(random, capacityTph, status),
        schedule: { onTime: `${String(onHour).padStart(2, "0")}:00`, offTime: `${String(offHour).padStart(2, "0")}:00`, days: [1, 2, 3, 4, 5, 6], exception: "" },
        updatedAt: new Date().toISOString(),
        disabled: false,
      });
    }
  });

  return boilers;
};

const findBoiler = (boilers: Boiler[], tag: string) => boilers.find((boiler) => boiler.tag === tag);

const createAlert = (
  boiler: Boiler,
  level: 1 | 2 | 3,
  severity: AlertRecord["severity"],
  faultType: AlertRecord["faultType"],
  summary: string,
  openedAt: Date,
  nextEscalationAt: Date,
): AlertRecord => ({
  id: `alert-${boiler.id}`,
  plantId: boiler.plantId,
  boilerId: boiler.id,
  boilerTag: boiler.tag,
  type: faultType,
  faultType,
  severity,
  status: "Open",
  currentLevel: level,
  openedAt: openedAt.toISOString(),
  nextEscalationAt: nextEscalationAt.toISOString(),
  assignedSupervisor: boiler.supervisor,
  assignedManager: boiler.manager,
  summary,
  note: "",
  timeline: [
    { id: `${boiler.id}-opened`, at: openedAt.toISOString(), title: "Alert opened", detail: summary },
    { id: `${boiler.id}-l1`, at: openedAt.toISOString(), title: "Supervisor notified · Level 1", detail: boiler.supervisor, channel: "In-app" },
    ...(level > 1 ? [{ id: `${boiler.id}-l2`, at: openedAt.toISOString(), title: "Plant Manager notified · Level 2", detail: boiler.manager, channel: "Email" as const }] : []),
  ],
});

export const createInitialState = (): DemoState => {
  const plants = PLANTS.map((plant) => ({ ...plant }));
  const boilers = createBoilers(plants);
  const now = Date.now();
  const aurangabadLeak = findBoiler(boilers, "AUR-B-002");
  const pulandianPressure = findBoiler(boilers, "PUL-B-002");
  const thailandWater = findBoiler(boilers, "THA-B-002");
  const starterAlerts: AlertRecord[] = [];

  if (aurangabadLeak) {
    aurangabadLeak.status = "warning";
    aurangabadLeak.readings.pressureBar = 11.6;
    aurangabadLeak.readings.feedwaterFlowTph = aurangabadLeak.readings.steamFlowTph * 1.1;
    starterAlerts.push(createAlert(aurangabadLeak, 1, "Warning", "Steam leak", "Steam / feedwater mass balance outside warning range", new Date(now - 4 * 60_000), new Date(now + 56_000)));
  }
  if (pulandianPressure) {
    pulandianPressure.status = "critical";
    pulandianPressure.readings.pressureBar = 27.1;
    starterAlerts.push(createAlert(pulandianPressure, 2, "Critical", "Overpressure", "Pressure exceeded the critical high limit", new Date(now - 2 * 60_000), new Date(now + 118_000)));
  }
  if (thailandWater) {
    thailandWater.status = "warning";
    thailandWater.readings.drumLevelPct = 32;
    starterAlerts.push(createAlert(thailandWater, 1, "Warning", "Low water level", "Drum level is below the warning threshold", new Date(now - 60_000), new Date(now + 59_000)));
  }

  return {
    plants,
    boilers,
    alerts: starterAlerts,
    thresholds: createThresholds(),
    escalation: createEscalationPolicy(),
    audit: [
      { id: "audit-1", at: new Date(now - 24 * 60 * 60_000).toISOString(), actor: "AP Region Owner", action: "Published global thresholds", target: "All plants" },
      { id: "audit-2", at: new Date(now - 3 * 60 * 60_000).toISOString(), actor: "A. Rao", action: "Acknowledged alert", target: "AUR-B-002 · Steam leak" },
    ],
    notifications: [],
    notes: {},
    settings: { demoSpeed: 1, plantLocalTime: true, darkMode: false },
    role: "Owner",
    activeUser: "AP Region Owner",
    selectedPlantId: "aurangabad",
    tick: 0,
  };
};

export const getTelemetryHistory = (boiler: Boiler, range: TimeRange, now = Date.now()): TelemetryPoint[] => {
  const count = range === "1h" ? 12 : range === "24h" ? 24 : range === "7d" ? 28 : 30;
  const intervalMs = range === "1h" ? 5 * 60_000 : range === "24h" ? 60 * 60_000 : range === "7d" ? 6 * 60 * 60_000 : 24 * 60 * 60_000;
  const seed = boiler.tag.split("").reduce((total, character) => total + character.charCodeAt(0), 0);
  const random = randomFromSeed(seed);
  const points: TelemetryPoint[] = [];

  for (let index = count - 1; index >= 0; index -= 1) {
    const timestamp = new Date(now - index * intervalMs).toISOString();
    const trend = Math.sin((count - index) / 4) * 0.7;
    points.push({
      timestamp,
      pressureBar: decimal(boiler.readings.pressureBar + trend + (random() - 0.5) * 1.5),
      temperatureC: decimal(boiler.readings.temperatureC + trend * 4 + (random() - 0.5) * 8, 0),
      steamFlowTph: decimal(Math.max(0, boiler.readings.steamFlowTph + (random() - 0.5) * 2)),
      feedwaterFlowTph: decimal(Math.max(0, boiler.readings.feedwaterFlowTph + (random() - 0.5) * 2)),
      drumLevelPct: decimal(boiler.readings.drumLevelPct + trend * 3 + (random() - 0.5) * 4),
      flueGasTempC: decimal(boiler.readings.flueGasTempC + trend * 8 + (random() - 0.5) * 10, 0),
      oxygenPct: decimal(boiler.readings.oxygenPct + (random() - 0.5) * 0.7),
      efficiencyPct: decimal(boiler.readings.efficiencyPct + (random() - 0.5) * 1.8),
    });
  }

  return points;
};

export const advanceSimulation = (state: DemoState, now = Date.now()): DemoState => {
  const nextTick = state.tick + 1;
  const faults = new Map(state.alerts.filter((alert) => alert.status !== "Fixed").map((alert) => [alert.boilerId, alert]));
  const boilers = state.boilers.map((boiler) => {
    const active = boiler.status === "running" || boiler.status === "warning" || boiler.status === "critical";
    const wave = Math.sin(nextTick / 3 + boiler.tag.length) * 0.18;
    const readings = { ...boiler.readings };
    if (active) {
      readings.pressureBar = decimal(Math.max(0, readings.pressureBar + wave));
      readings.temperatureC = decimal(Math.max(0, readings.temperatureC + wave * 2), 0);
      readings.steamFlowTph = decimal(Math.max(0, readings.steamFlowTph + wave * 0.4));
      readings.feedwaterFlowTph = decimal(Math.max(0, readings.feedwaterFlowTph - wave * 0.2));
      readings.drumLevelPct = decimal(Math.min(100, Math.max(0, readings.drumLevelPct + wave)));
      readings.flueGasTempC = decimal(Math.max(0, readings.flueGasTempC + wave * 2), 0);
      readings.efficiencyPct = decimal(Math.min(99, Math.max(70, readings.efficiencyPct - wave * 0.2)));
    }

    const activeFault = faults.get(boiler.id);
    if (activeFault) {
      if (activeFault.faultType === "Steam leak" || activeFault.faultType === "Tube leak") {
        readings.pressureBar = Math.min(readings.pressureBar, 10.8);
        readings.feedwaterFlowTph = decimal(readings.steamFlowTph * 1.18);
      } else if (activeFault.faultType === "Low water level") {
        readings.drumLevelPct = Math.min(readings.drumLevelPct, 24);
      } else if (activeFault.faultType === "Overpressure") {
        readings.pressureBar = Math.max(readings.pressureBar, 27.2);
      } else if (activeFault.faultType === "High flue temperature") {
        readings.flueGasTempC = Math.max(readings.flueGasTempC, 312);
      } else if (activeFault.faultType === "Sensor offline") {
        readings.pressureBar = 0;
        readings.temperatureC = 0;
      }
    }

    return { ...boiler, readings, updatedAt: new Date(now).toISOString() };
  });

  const escalation = new Map(state.escalation.map((level) => [level.level, level]));
  const notifications = [...state.notifications];
  const alerts = state.alerts.map((alert) => {
    if ((alert.status !== "Open" && alert.status !== "In progress") || !alert.nextEscalationAt) return alert;
    if (new Date(alert.nextEscalationAt).getTime() > now) return alert;

    const nextLevel = (alert.currentLevel + 1) as 2 | 3;
    const policy = escalation.get(nextLevel);
    const newTimelineItem = {
      id: `${alert.id}-level-${nextLevel}-${nextTick}`,
      at: new Date(now).toISOString(),
      title: `${policy?.recipient ?? "Owner"} notified · Level ${nextLevel}`,
      detail: `Escalated from Level ${alert.currentLevel}`,
      channel: nextLevel === 2 ? "Email" as const : "SMS" as const,
    };
    const targetRole = nextLevel === 2 ? "Plant Manager" : "Owner";
    const canNotify = state.role === targetRole && (targetRole !== "Plant Manager" || state.selectedPlantId === alert.plantId);
    if (canNotify) {
      notifications.unshift({
        id: `${alert.id}-notification-${nextLevel}`,
        at: new Date(now).toISOString(),
        title: `Level ${nextLevel} escalation · ${alert.boilerTag}`,
        detail: `${alert.faultType} at ${state.plants.find((plant) => plant.id === alert.plantId)?.name ?? "plant"}`,
        read: false,
        role: targetRole,
      });
    }
    const stepSeconds = policy?.acknowledgeSeconds ?? 120;
    return {
      ...alert,
      currentLevel: nextLevel,
      nextEscalationAt: nextLevel < 3 ? new Date(now + (stepSeconds * 1000) / state.settings.demoSpeed).toISOString() : null,
      timeline: [...alert.timeline, newTimelineItem],
    };
  });

  return { ...state, boilers, alerts, notifications: notifications.slice(0, 30), tick: nextTick };
};

export const resolveBoilerStatus = (boiler: Boiler): BoilerStatus => {
  return boiler.status;
};