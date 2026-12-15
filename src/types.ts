export type UserRole = "Owner" | "Plant Manager" | "Supervisor" | "Viewer";

export type BoilerStatus =
  | "running"
  | "stopped"
  | "standby"
  | "warning"
  | "critical"
  | "maintenance";

export type BoilerType = "Fire-tube" | "Water-tube" | "Waste-heat" | "Electric";
export type FuelType = "Coal" | "Gas" | "Biomass" | "Oil" | "Electric";
export type Severity = "Critical" | "Warning" | "Info";
export type AlertStatus = "Open" | "Acknowledged" | "In progress" | "Fixed";
export type FaultType =
  | "Steam leak"
  | "Tube leak"
  | "Low water level"
  | "Overpressure"
  | "High flue temperature"
  | "Sensor offline"
  | "Unplanned trip";

export type TelemetryMetric =
  | "pressureBar"
  | "temperatureC"
  | "steamFlowTph"
  | "feedwaterFlowTph"
  | "drumLevelPct"
  | "flueGasTempC"
  | "oxygenPct"
  | "efficiencyPct";

export interface Plant {
  id: string;
  name: string;
  country: string;
  countryFlag: string;
  timezone: string;
  code: string;
  city: string;
  coordinates: { x: number; y: number };
}

export interface BoilerReadings {
  pressureBar: number;
  temperatureC: number;
  steamFlowTph: number;
  feedwaterFlowTph: number;
  drumLevelPct: number;
  flueGasTempC: number;
  oxygenPct: number;
  efficiencyPct: number;
}

export interface BoilerSchedule {
  onTime: string;
  offTime: string;
  days: number[];
  exception: string;
}

export interface Boiler {
  id: string;
  tag: string;
  plantId: string;
  type: BoilerType;
  fuel: FuelType;
  capacityTph: number;
  designPressureBar: number;
  zone: string;
  supervisor: string;
  manager: string;
  status: BoilerStatus;
  readings: BoilerReadings;
  schedule: BoilerSchedule;
  updatedAt: string;
  disabled: boolean;
}

export interface AlertTimelineItem {
  id: string;
  at: string;
  title: string;
  detail: string;
  channel?: "In-app" | "Email" | "SMS" | "WhatsApp";
}

export interface AlertRecord {
  id: string;
  plantId: string;
  boilerId: string;
  boilerTag: string;
  type: string;
  faultType: FaultType;
  severity: Severity;
  status: AlertStatus;
  currentLevel: 1 | 2 | 3;
  openedAt: string;
  nextEscalationAt: string | null;
  assignedSupervisor: string;
  assignedManager: string;
  summary: string;
  note: string;
  timeline: AlertTimelineItem[];
}

export interface ThresholdRule {
  id: string;
  metric: string;
  unit: string;
  warningLow: number | null;
  warningHigh: number | null;
  criticalLow: number | null;
  criticalHigh: number | null;
  durationSeconds: number;
  hysteresis: number;
  enabled: boolean;
}

export interface EscalationLevel {
  level: 1 | 2 | 3;
  recipient: string;
  acknowledgeSeconds: number;
  fixSeconds: number;
  repeatMinutes: number;
  channels: string[];
  criticalSkip: boolean;
}

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  action: string;
  target: string;
}

export interface DemoNotification {
  id: string;
  at: string;
  title: string;
  detail: string;
  read: boolean;
  role: UserRole;
}

export interface AppSettings {
  demoSpeed: 1 | 10 | 60;
  plantLocalTime: boolean;
  darkMode: boolean;
}

export interface DemoState {
  plants: Plant[];
  boilers: Boiler[];
  alerts: AlertRecord[];
  thresholds: ThresholdRule[];
  escalation: EscalationLevel[];
  audit: AuditEntry[];
  notifications: DemoNotification[];
  notes: Record<string, string[]>;
  settings: AppSettings;
  role: UserRole;
  activeUser: string;
  selectedPlantId: string;
  tick: number;
}

export interface TelemetryPoint extends BoilerReadings {
  timestamp: string;
}

export type TimeRange = "1h" | "24h" | "7d" | "30d";

export interface FaultInjectionInput {
  plantId: string;
  boilerId: string;
  faultType: FaultType;
  severity: Severity;
}