import { useEffect, useState, useSyncExternalStore } from "react";
import type {
  AlertRecord,
  AlertStatus,
  AppSettings,
  Boiler,
  BoilerSchedule,
  DemoState,
  FaultInjectionInput,
  Severity,
  ThresholdRule,
  TimeRange,
  UserRole,
} from "@/types";
import { advanceSimulation, getTelemetryHistory } from "@/services/mockEngine";
import {
  getDemoState,
  hydrateDemoState,
  persistDemoState,
  resetDemoState,
  subscribeDemoState,
  updateDemoState,
} from "@/services/demoStore";

export interface AlertFilter {
  plantId?: string;
  severity?: Severity | "All";
  status?: AlertStatus | "All";
  type?: string | "All";
}

const addAudit = (state: DemoState, action: string, target: string): DemoState => {
  const at = new Date().toISOString();
  return {
    ...state,
    audit: [{ id: `audit-${Date.now()}-${state.audit.length}`, at, actor: state.activeUser, action, target }, ...state.audit].slice(0, 100),
  };
};

const getRoleVisibleBoilers = (state: DemoState) => {
  if (state.role === "Plant Manager") return state.boilers.filter((boiler) => boiler.plantId === state.selectedPlantId);
  if (state.role === "Supervisor") return state.boilers.filter((boiler) => boiler.supervisor === state.activeUser);
  return state.boilers;
};

const getRoleVisibleAlerts = (state: DemoState) => {
  if (state.role === "Plant Manager") {
    return state.alerts.filter((alert) => alert.plantId === state.selectedPlantId && alert.currentLevel >= 2);
  }
  if (state.role === "Supervisor") {
    const assigned = new Set(getRoleVisibleBoilers(state).map((boiler) => boiler.id));
    return state.alerts.filter((alert) => assigned.has(alert.boilerId));
  }
  return state.alerts;
};

export const getPlants = () => getDemoState().plants;

export const getPlant = (plantId: string) => getDemoState().plants.find((plant) => plant.id === plantId);

export const getBoilers = (plantId?: string) => {
  const boilers = plantId ? getDemoState().boilers.filter((boiler) => boiler.plantId === plantId) : getDemoState().boilers;
  return boilers;
};

export const getVisibleBoilers = (plantId?: string) => {
  const boilers = getRoleVisibleBoilers(getDemoState());
  return plantId ? boilers.filter((boiler) => boiler.plantId === plantId) : boilers;
};

export const getBoiler = (boilerId: string) => getDemoState().boilers.find((boiler) => boiler.id === boilerId);

export const getBoilerTelemetry = (boilerId: string, range: TimeRange) => {
  const boiler = getBoiler(boilerId);
  return boiler ? getTelemetryHistory(boiler, range) : [];
};

export const getAlerts = (filter: AlertFilter = {}) => {
  const alerts = getRoleVisibleAlerts(getDemoState());
  return alerts.filter((alert) => {
    if (filter.plantId && alert.plantId !== filter.plantId) return false;
    if (filter.severity && filter.severity !== "All" && alert.severity !== filter.severity) return false;
    if (filter.status && filter.status !== "All" && alert.status !== filter.status) return false;
    if (filter.type && filter.type !== "All" && alert.type !== filter.type) return false;
    return true;
  });
};

export const getThresholds = () => getDemoState().thresholds;

export const saveThresholds = (thresholds: ThresholdRule[]) => {
  updateDemoState((state) => addAudit({ ...state, thresholds }, "Published threshold changes", "Global thresholds"));
};

export const getSchedules = () => getDemoState().boilers.map((boiler) => ({ boilerId: boiler.id, ...boiler.schedule }));

export const saveSchedule = (boilerIds: string[], schedule: BoilerSchedule) => {
  const targetIds = new Set(boilerIds);
  updateDemoState((state) => addAudit({
    ...state,
    boilers: state.boilers.map((boiler) => targetIds.has(boiler.id) ? { ...boiler, schedule } : boiler),
  }, "Updated boiler schedule", `${boilerIds.length} boiler${boilerIds.length === 1 ? "" : "s"}`));
};

export const getEscalationPolicy = () => getDemoState().escalation;

export const saveEscalationPolicy = (escalation: DemoState["escalation"]) => {
  updateDemoState((state) => addAudit({ ...state, escalation }, "Updated escalation policy", "AP Region"));
};

export const setSettings = (settings: Partial<AppSettings>) => {
  updateDemoState((state) => ({ ...state, settings: { ...state.settings, ...settings } }));
};

export const setRole = (role: UserRole, plantId?: string, customName?: string) => {
  updateDemoState((state) => {
    const nextPlantId = plantId ?? state.selectedPlantId;
    const plant = state.plants.find((item) => item.id === nextPlantId);
    const activeUser = customName?.trim()
      ? customName.trim()
      : role === "Owner"
        ? "AP Region Owner"
        : role === "Plant Manager"
          ? `${plant?.name ?? "Aurangabad"} Plant Manager`
          : role === "Supervisor"
            ? "A. Rao"
            : "Operations Viewer";
    return { ...state, role, activeUser, selectedPlantId: nextPlantId };
  });
};

export const setSelectedPlant = (plantId: string) => {
  updateDemoState((state) => {
    if (state.role === "Plant Manager") {
      const plant = state.plants.find((item) => item.id === plantId);
      return { ...state, selectedPlantId: plantId, activeUser: `${plant?.name ?? "Plant"} Plant Manager` };
    }
    return { ...state, selectedPlantId: plantId };
  });
};

export const acknowledgeAlert = (alertId: string, note: string) => {
  updateDemoState((state) => {
    const at = new Date().toISOString();
    const alerts = state.alerts.map((alert) => alert.id === alertId ? {
      ...alert,
      status: "Acknowledged" as const,
      nextEscalationAt: null,
      note: note || alert.note,
      timeline: [...alert.timeline, { id: `${alert.id}-ack-${Date.now()}`, at, title: "Acknowledged", detail: note || state.activeUser }],
    } : alert);
    return addAudit({ ...state, alerts }, "Acknowledged alert", alertId);
  });
};

export const markAlertInProgress = (alertId: string, note: string) => {
  updateDemoState((state) => {
    const at = new Date().toISOString();
    const alerts = state.alerts.map((alert) => alert.id === alertId ? {
      ...alert,
      status: "In progress" as const,
      note: note || alert.note,
      timeline: [...alert.timeline, { id: `${alert.id}-work-${Date.now()}`, at, title: "Work in progress", detail: note || state.activeUser }],
    } : alert);
    return addAudit({ ...state, alerts }, "Started alert work", alertId);
  });
};

export const markFixed = (alertId: string, note: string) => {
  updateDemoState((state) => {
    const at = new Date().toISOString();
    const alert = state.alerts.find((item) => item.id === alertId);
    const alerts = state.alerts.map((item) => item.id === alertId ? {
      ...item,
      status: "Fixed" as const,
      nextEscalationAt: null,
      note,
      timeline: [...item.timeline, { id: `${item.id}-fixed-${Date.now()}`, at, title: "Marked fixed", detail: note }],
    } : item);
    const boilers = state.boilers.map((boiler) => boiler.id === alert?.boilerId ? {
      ...boiler,
      status: "running" as const,
      readings: {
        ...boiler.readings,
        pressureBar: 18.4,
        temperatureC: 189,
        drumLevelPct: 56,
        flueGasTempC: 184,
        steamFlowTph: boiler.capacityTph * 0.72,
        feedwaterFlowTph: boiler.capacityTph * 0.76,
      },
    } : boiler);
    return addAudit({ ...state, alerts, boilers }, "Marked alert fixed", alertId);
  });
};

export const addAlertNote = (alertId: string, note: string) => {
  if (!note.trim()) return;
  updateDemoState((state) => {
    const at = new Date().toISOString();
    const alerts = state.alerts.map((alert) => alert.id === alertId ? {
      ...alert,
      note,
      timeline: [...alert.timeline, { id: `${alert.id}-note-${Date.now()}`, at, title: state.activeUser, detail: note }],
    } : alert);
    return addAudit({ ...state, alerts }, "Added alert note", alertId);
  });
};

export const injectFault = (input: FaultInjectionInput) => {
  updateDemoState((state) => {
    const boiler = state.boilers.find((item) => item.id === input.boilerId && item.plantId === input.plantId);
    if (!boiler) return state;
    const now = Date.now();
    const alertId = `alert-${boiler.id}`;
    const existing = state.alerts.find((item) => item.id === alertId);
    const severity = input.severity;
    const critical = severity === "Critical";
    const readings = { ...boiler.readings };
    let status: Boiler["status"] = critical ? "critical" : "warning";
    if (input.faultType === "Steam leak" || input.faultType === "Tube leak") {
      readings.pressureBar = critical ? 9.5 : 11.2;
      readings.feedwaterFlowTph = Number((readings.steamFlowTph * 1.18).toFixed(1));
    } else if (input.faultType === "Low water level") {
      readings.drumLevelPct = critical ? 18 : 30;
    } else if (input.faultType === "Overpressure") {
      readings.pressureBar = critical ? 29.4 : 26.4;
    } else if (input.faultType === "High flue temperature") {
      readings.flueGasTempC = critical ? 326 : 284;
    } else if (input.faultType === "Sensor offline") {
      readings.pressureBar = 0;
      readings.temperatureC = 0;
      status = "critical";
    } else if (input.faultType === "Unplanned trip") {
      readings.steamFlowTph = 0;
      readings.feedwaterFlowTph = 0;
      status = "critical";
    }
    const updatedBoiler = { ...boiler, status, readings, updatedAt: new Date(now).toISOString() };
    const levelOneSeconds = state.escalation.find((level) => level.level === 1)?.acknowledgeSeconds ?? 60;
    const newAlert: AlertRecord = {
      id: alertId,
      plantId: boiler.plantId,
      boilerId: boiler.id,
      boilerTag: boiler.tag,
      type: input.faultType,
      faultType: input.faultType,
      severity,
      status: "Open",
      currentLevel: 1,
      openedAt: new Date(now).toISOString(),
      nextEscalationAt: new Date(now + (levelOneSeconds * 1000) / state.settings.demoSpeed).toISOString(),
      assignedSupervisor: boiler.supervisor,
      assignedManager: boiler.manager,
      summary: `${input.faultType} injected in ${boiler.tag}`,
      note: "",
      timeline: [
        { id: `${alertId}-opened-${now}`, at: new Date(now).toISOString(), title: "Alert opened", detail: `${input.faultType} · ${severity}` },
        { id: `${alertId}-l1-${now}`, at: new Date(now).toISOString(), title: `Supervisor notified · Level 1`, detail: boiler.supervisor, channel: "In-app" },
      ],
    };
    const alerts = existing
      ? state.alerts.map((alert) => alert.id === alertId ? newAlert : alert)
      : [newAlert, ...state.alerts];
    let nextState: DemoState = {
      ...state,
      boilers: state.boilers.map((item) => item.id === boiler.id ? updatedBoiler : item),
      alerts,
    };
    nextState = addAudit(nextState, "Injected simulated fault", `${boiler.tag} · ${input.faultType}`);
    return nextState;
  });
};

export const clearFault = (alertId: string) => {
  const alert = getDemoState().alerts.find((item) => item.id === alertId);
  if (!alert) return;
  markFixed(alertId, "Simulated fault cleared");
};

export const setAlertStatus = (alertId: string, status: AlertStatus) => {
  updateDemoState((state) => ({
    ...state,
    alerts: state.alerts.map((alert) => alert.id === alertId ? { ...alert, status } : alert),
  }));
};

export const markNotificationsRead = () => {
  updateDemoState((state) => ({ ...state, notifications: state.notifications.map((notification) => ({ ...notification, read: true })) }));
};

export const runSimulationTick = () => {
  updateDemoState((state) => advanceSimulation(state));
};

export const resetDemo = () => resetDemoState();

export const useDemoState = (): DemoState => {
  const state = useSyncExternalStore(subscribeDemoState, getDemoState, getDemoState);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    hydrateDemoState();
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (hydrated) persistDemoState(state);
  }, [hydrated, state]);

  useEffect(() => {
    const timer = window.setInterval(runSimulationTick, 3000);
    return () => window.clearInterval(timer);
  }, []);

  return state;
};
