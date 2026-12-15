import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Activity,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  Flame,
  Gauge,
  LayoutGrid,
  List,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  Timer,
  Wrench,
  Zap,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  API_BASE,
  apiFetch,
  getStoredEmail,
  loginWithEmail,
  useLiveWebSocket,
} from "@/lib/apiClient";
import { useBoilerwatch } from "@/components/boilerwatch/context";
import type { DemoState } from "@/types";

interface ApiPlant {
  id: string;
  name: string;
  country: string;
  city: string;
  timezone: string;
  code: string;
  status: string;
  latitude: number | null;
  longitude: number | null;
  total_boilers: number;
  running_boilers: number;
  fault_boilers: number;
  maintenance_boilers: number;
}

interface ApiBoiler {
  id: string;
  plant_id: string;
  tag: string;
  name: string;
  boiler_type: string;
  fuel: string;
  capacity_tph: number;
  design_pressure_bar: number;
  design_temp_c: number;
  zone: string;
  status: "running" | "standby" | "stopped" | "maintenance" | "fault" | "offline";
}

interface ApiAlert {
  id: string;
  boiler_id: string;
  boiler_tag: string;
  plant_id: string;
  alert_type: string;
  severity: "info" | "warning" | "critical";
  status: string;
  title: string;
  description: string;
  opened_at: string;
  current_level: number;
  occurrence_count: number;
  next_escalation_at: string | null;
  snapshot: Record<string, unknown>;
  timeline: { at: string; event: string; detail: string; actor: string }[];
}

interface AnalyticsData {
  plants: {
    id: string;
    code: string;
    name: string;
    total_boilers: number;
    running_boilers: number;
    fault_boilers: number;
    stopped_boilers: number;
    est_steam_tph: number;
    avg_efficiency: number;
  }[];
  top_problem_boilers: { id: string; tag: string; plant_code: string; alert_count: number }[];
  open_alerts: number;
  escalated_to_owner: number;
  total_alerts: number;
  mtta_min: number;
  mttr_min: number;
}

const statusColor: Record<string, string> = {
  running: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
  standby: "bg-sky-500/15 text-sky-500 border-sky-500/30",
  stopped: "bg-slate-500/15 text-slate-400 border-slate-500/30",
  maintenance: "bg-purple-500/15 text-purple-500 border-purple-500/30",
  fault: "bg-red-500/15 text-red-500 border-red-500/30 animate-pulse",
  offline: "bg-zinc-500/15 text-zinc-400 border-zinc-500/30",
};

const severityColor: Record<string, string> = {
  critical: "bg-red-500/15 text-red-500 border-red-500/40",
  warning: "bg-amber-500/15 text-amber-500 border-amber-500/40",
  info: "bg-sky-500/15 text-sky-500 border-sky-500/40",
};

function formatCountdown(iso: string | null, nowMs: number): string {
  if (!iso) return "—";
  const diff = Math.max(0, Math.floor((new Date(iso).getTime() - nowMs) / 1000));
  const m = Math.floor(diff / 60);
  const s = diff % 60;
  return `${m}m ${s.toString().padStart(2, "0")}s`;
}

function useAuthRefresh(loader: () => void) {
  useEffect(() => {
    const handler = () => loader();
    window.addEventListener("bw-auth-changed", handler);
    return () => window.removeEventListener("bw-auth-changed", handler);
  }, [loader]);
}

function buildOfflineOverview(state: DemoState): {
  plants: ApiPlant[];
  analytics: AnalyticsData;
  alerts: ApiAlert[];
} {
  const visiblePlants =
    state.role === "Plant Manager"
      ? state.plants.filter((p) => p.id === state.selectedPlantId)
      : state.plants;

  const plants: ApiPlant[] = visiblePlants.map((p) => {
    const pBoilers = state.boilers.filter((b) => b.plantId === p.id);
    const running = pBoilers.filter((b) => b.status === "running").length;
    const fault = pBoilers.filter((b) => b.status === "warning" || b.status === "critical").length;
    const maint = pBoilers.filter((b) => b.status === "maintenance").length;
    return {
      id: p.id,
      name: `Goodyear ${p.name}`,
      country: p.country,
      city: p.city,
      timezone: p.timezone,
      code: p.code,
      status: "active",
      latitude: null,
      longitude: null,
      total_boilers: pBoilers.length,
      running_boilers: running,
      fault_boilers: fault,
      maintenance_boilers: maint,
    };
  });

  const analyticsPlants = visiblePlants.map((p) => {
    const pBoilers = state.boilers.filter((b) => b.plantId === p.id);
    const running = pBoilers.filter((b) => b.status === "running");
    const fault = pBoilers.filter((b) => b.status === "warning" || b.status === "critical");
    const stopped = pBoilers.filter((b) => b.status === "stopped" || b.status === "standby");
    return {
      id: p.id,
      code: p.code,
      name: `Goodyear ${p.name}`,
      total_boilers: pBoilers.length,
      running_boilers: running.length,
      fault_boilers: fault.length,
      stopped_boilers: stopped.length,
      est_steam_tph: running.reduce((acc, b) => acc + b.readings.steamFlowTph, 0),
      avg_efficiency: running.length
        ? running.reduce((acc, b) => acc + b.readings.efficiencyPct, 0) / running.length
        : 0,
    };
  });

  const visiblePlantIds = new Set(visiblePlants.map((p) => p.id));
  const alerts: ApiAlert[] = state.alerts
    .filter((a) => visiblePlantIds.has(a.plantId))
    .map((a) => ({
      id: a.id,
      boiler_id: a.boilerId,
      boiler_tag: a.boilerTag,
      plant_id: a.plantId,
      alert_type: a.type,
      severity: a.severity.toLowerCase() as "info" | "warning" | "critical",
      status: a.status.toLowerCase(),
      title: `${a.boilerTag}: ${a.type}`,
      description: a.summary,
      opened_at: a.openedAt,
      current_level: a.currentLevel,
      occurrence_count: 1,
      next_escalation_at: a.nextEscalationAt,
      snapshot: {},
      timeline: a.timeline.map((t) => ({
        at: t.at,
        event: t.title,
        detail: t.detail,
        actor: a.assignedSupervisor,
      })),
    }));

  return {
    plants,
    analytics: {
      plants: analyticsPlants,
      top_problem_boilers: [],
      open_alerts: alerts.filter((a) => a.status !== "fixed").length,
      escalated_to_owner: alerts.filter((a) => a.current_level >= 3).length,
      total_alerts: alerts.length,
      mtta_min: 1.5,
      mttr_min: 18,
    },
    alerts,
  };
}

// ---------------- OVERVIEW ----------------
export function OverviewScreen() {
  const { state } = useBoilerwatch();
  const stateRef = useRef(state);
  stateRef.current = state;
  const [plants, setPlants] = useState<ApiPlant[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [alerts, setAlerts] = useState<ApiAlert[]>([]);
  const [me, setMe] = useState<{ email: string; role: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [faultTag, setFaultTag] = useState("AUR-B-002");
  const [faultType, setFaultType] = useState("steam_leak");
  const [timeScale, setTimeScale] = useState("1");
  const [msg, setMsg] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [meData, plantData, analyticsData, alertsData] = await Promise.all([
        apiFetch<{ email: string; role: string }>("/auth/me"),
        apiFetch<ApiPlant[]>("/plants"),
        apiFetch<AnalyticsData>("/reports/analytics"),
        apiFetch<{ items: ApiAlert[] }>("/alerts?page_size=10"),
      ]);
      setMe(meData);
      setPlants(plantData);
      setAnalytics(analyticsData);
      setAlerts(alertsData.items);
    } catch {
      const currentState = stateRef.current;
      const offline = buildOfflineOverview(currentState);
      setMe({ email: getStoredEmail() || currentState.activeUser, role: currentState.role });
      setPlants(offline.plants);
      setAnalytics(offline.analytics);
      setAlerts(offline.alerts);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [loadAll]);

  useAuthRefresh(loadAll);
  useLiveWebSocket((ev) => {
    if (ev.type === "alert_opened" || ev.type === "alert_escalated") {
      void loadAll();
    }
  });

  const switchDemoUser = async (email: string) => {
    await loginWithEmail(email);
    await loadAll();
  };

  const handleInject = async () => {
    try {
      await apiFetch("/simulator/inject", {
        method: "POST",
        body: JSON.stringify({ boiler_tag: faultTag, fault_type: faultType, severity: "critical" }),
      });
      setMsg(`Injected ${faultType} on ${faultTag}. Simulator will trigger rule & escalation!`);
      setTimeout(() => void loadAll(), 3000);
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : "Failed to inject fault");
    }
  };

  const handleTimeScale = async (scale: string) => {
    setTimeScale(scale);
    await apiFetch("/simulator/time-scale", {
      method: "POST",
      body: JSON.stringify({ scale: Number(scale) }),
    });
    setMsg(`Escalation timer speed set to ${scale}x`);
  };

  const totalBoilers = plants.reduce((acc, p) => acc + p.total_boilers, 0);
  const runningBoilers = plants.reduce((acc, p) => acc + p.running_boilers, 0);
  const faultBoilers = plants.reduce((acc, p) => acc + p.fault_boilers, 0);
  const maintenanceBoilers = plants.reduce((acc, p) => acc + p.maintenance_boilers, 0);
  const stoppedBoilers = Math.max(0, totalBoilers - runningBoilers - faultBoilers - maintenanceBoilers);
  const apActivePct = totalBoilers ? Math.round((runningBoilers / totalBoilers) * 100) : 0;

  const chartData = useMemo(() => {
    const base = analytics?.plants ?? [];
    if (base.length <= 1) return base;
    const apSummary = {
      id: "ap-region",
      code: "AP",
      name: "AP Region (Combined)",
      total_boilers: base.reduce((s, p) => s + p.total_boilers, 0),
      running_boilers: base.reduce((s, p) => s + p.running_boilers, 0),
      stopped_boilers: base.reduce((s, p) => s + p.stopped_boilers, 0),
      fault_boilers: base.reduce((s, p) => s + p.fault_boilers, 0),
      est_steam_tph: base.reduce((s, p) => s + p.est_steam_tph, 0),
      avg_efficiency: 0,
    };
    return [...base, apSummary];
  }, [analytics]);

  const mapCoords: Record<string, { x: number; y: number }> = {
    AUR: { x: 110, y: 185 },
    BAL: { x: 130, y: 130 },
    PUL: { x: 350, y: 80 },
    QIN: { x: 335, y: 110 },
    KUN: { x: 340, y: 135 },
    THA: { x: 245, y: 215 },
    IDN: { x: 280, y: 300 },
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Asia-Pacific Fleet Overview</h1>
          <p className="text-sm text-muted-foreground">
            Signed in as <span className="font-mono font-semibold text-foreground">{me?.email ?? getStoredEmail()}</span>{" "}
            {me?.role && <Badge variant="outline" className="ml-1 uppercase">{me.role}</Badge>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant={me?.email === "owner@goodyear-ap.com" ? "default" : "outline"} onClick={() => switchDemoUser("owner@goodyear-ap.com")}>
            Owner (All 7)
          </Button>
          <Button size="sm" variant={me?.email === "manager.kun@goodyear-ap.com" ? "default" : "outline"} onClick={() => switchDemoUser("manager.kun@goodyear-ap.com")}>
            Kunshan Manager
          </Button>
          <Button size="sm" variant={me?.email === "sup1.aur@goodyear-ap.com" ? "default" : "outline"} onClick={() => switchDemoUser("sup1.aur@goodyear-ap.com")}>
            AUR Supervisor
          </Button>
          <Button size="sm" variant="ghost" onClick={loadAll} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">VISIBLE PLANTS</CardTitle>
            <Building2 className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{plants.length}</div>
            <p className="text-xs text-muted-foreground">Server-side RBAC scoped</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">FLEET RUNNING</CardTitle>
            <Flame className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{runningBoilers} <span className="text-sm font-normal text-muted-foreground">/ {totalBoilers}</span></div>
            <p className="text-xs text-muted-foreground">{totalBoilers ? Math.round((runningBoilers / totalBoilers) * 100) : 0}% active</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">FAULTED BOILERS</CardTitle>
            <AlertTriangle className="h-4 w-4 text-red-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-red-500">{faultBoilers}</div>
            <p className="text-xs text-muted-foreground">{analytics?.open_alerts ?? 0} open alerts</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">ESCALATED TO OWNER</CardTitle>
            <ShieldAlert className="h-4 w-4 text-amber-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-amber-500">{analytics?.escalated_to_owner ?? 0}</div>
            <p className="text-xs text-muted-foreground">Level-3 active escalations</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">MTTA / MTTR</CardTitle>
            <Timer className="h-4 w-4 text-sky-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{analytics?.mtta_min ?? 0}m / {analytics?.mttr_min ?? 0}m</div>
            <p className="text-xs text-muted-foreground">Mean Ack / Repair</p>
          </CardContent>
        </Card>
      </div>

      {/* Controlled Demo Fault Injector */}
      {(me?.role === "owner" || me?.role === "plant_manager") && (
        <Card className="border-amber-500/30 bg-amber-500/5">
          <CardContent className="pt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Zap className="h-4 w-4 text-amber-500" />
              <span>Live Simulator Control:</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input className="w-32 h-8 font-mono text-xs" value={faultTag} onChange={(e) => setFaultTag(e.target.value)} placeholder="AUR-B-002" />
              <select className="h-8 rounded-md border bg-background px-2 text-xs" value={faultType} onChange={(e) => setFaultType(e.target.value)}>
                <option value="steam_leak">Steam Leak (Critical)</option>
                <option value="tube_leak">Tube Leak (Critical)</option>
                <option value="low_water">Low Drum Water</option>
                <option value="overpressure">Overpressure</option>
                <option value="high_flue_temp">High Flue Temp + CO</option>
                <option value="sensor_offline">Sensor Offline</option>
                <option value="unplanned_trip">Unplanned Trip</option>
              </select>
              <Button size="sm" variant="destructive" onClick={handleInject}>
                <Play className="h-3.5 w-3.5 mr-1" /> Inject Fault
              </Button>
              <select className="h-8 rounded-md border bg-background px-2 text-xs" value={timeScale} onChange={(e) => void handleTimeScale(e.target.value)}>
                <option value="1">Timer: 1x (Real)</option>
                <option value="15">Timer: 15x</option>
                <option value="60">Timer: 60x (Demo Fast)</option>
              </select>
            </div>
            {msg && <span className="text-xs text-amber-500 w-full">{msg}</span>}
          </CardContent>
        </Card>
      )}

      {/* Map + Stacked Chart */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Asia-Pacific Plant Map</CardTitle>
            <CardDescription>Pins coloured by worst active boiler fault status</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="relative rounded-lg border bg-slate-950/60 p-3 overflow-hidden">
              <svg viewBox="0 0 460 340" className="w-full h-64">
                <path d="M40,120 Q120,70 210,100 T380,60 L420,160 Q360,220 270,230 T120,240 Z" fill="rgba(148,163,184,0.08)" stroke="rgba(148,163,184,0.2)" />
                <path d="M220,250 Q290,260 340,310 L250,325 Z" fill="rgba(148,163,184,0.08)" stroke="rgba(148,163,184,0.2)" />
                {plants.map((p) => {
                  const pt = mapCoords[p.code] ?? { x: 200, y: 180 };
                  const fill = p.fault_boilers > 0 ? "#ef4444" : "#10b981";
                  return (
                    <g key={p.id}>
                      <circle cx={pt.x} cy={pt.y} r={p.fault_boilers > 0 ? 10 : 7} fill={fill} opacity={0.25} />
                      <circle cx={pt.x} cy={pt.y} r={5} fill={fill} stroke="#0f172a" strokeWidth={1.5} />
                      <text x={pt.x + 8} y={pt.y + 3} fontSize="10" fill="#e2e8f0" fontFamily="monospace">
                        {p.code} ({p.running_boilers}/{p.total_boilers})
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Fleet Status by Plant (Including AP Region)</CardTitle>
            <CardDescription>Running vs Stopped vs Faulted boilers across each plant &amp; combined AP Region</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                <XAxis dataKey="code" fontSize={12} />
                <YAxis fontSize={12} />
                <RechartsTooltip />
                <Legend />
                <Bar dataKey="running_boilers" name="Running" stackId="a" fill="#10b981" />
                <Bar dataKey="stopped_boilers" name="Stopped" stackId="a" fill="#64748b" />
                <Bar dataKey="fault_boilers" name="Fault" stackId="a" fill="#ef4444" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Combined AP Region Summary Panel */}
      <Card className="border-primary/40 bg-primary/5">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge className="font-mono">AP REGION</Badge>
              <CardTitle className="text-base">Asia-Pacific Combined Fleet ({plants.length} Plants)</CardTitle>
            </div>
            <span className="font-mono text-sm font-bold text-emerald-500">{apActivePct}% Active</span>
          </div>
          <CardDescription>
            Combined boiler fleet totals across all visible Asia-Pacific manufacturing plants
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 grid-cols-2 sm:grid-cols-5 text-sm">
            <div className="rounded-md border bg-card p-2.5">
              <div className="text-xs text-muted-foreground">Total AP Boilers</div>
              <div className="text-lg font-bold">{totalBoilers}</div>
            </div>
            <div className="rounded-md border bg-card p-2.5">
              <div className="text-xs text-muted-foreground">Running</div>
              <div className="text-lg font-bold text-emerald-500">{runningBoilers}</div>
            </div>
            <div className="rounded-md border bg-card p-2.5">
              <div className="text-xs text-muted-foreground">Stopped / Standby</div>
              <div className="text-lg font-bold">{stoppedBoilers}</div>
            </div>
            <div className="rounded-md border bg-card p-2.5">
              <div className="text-xs text-muted-foreground">Faults</div>
              <div className="text-lg font-bold text-red-500">{faultBoilers}</div>
            </div>
            <div className="rounded-md border bg-card p-2.5">
              <div className="text-xs text-muted-foreground">Maintenance</div>
              <div className="text-lg font-bold text-purple-500">{maintenanceBoilers}</div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {plants.map((plant) => (
              <Badge key={plant.id} variant="outline" className="font-mono text-xs">
                {plant.code}: {plant.running_boilers}/{plant.total_boilers} boilers
              </Badge>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* 7 Plant Cards */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {plants.map((plant) => {
          const pct = plant.total_boilers ? Math.round((plant.running_boilers / plant.total_boilers) * 100) : 0;
          return (
            <Link key={plant.id} to="/plants" className="block">
              <Card className="hover:border-primary/60 transition-colors h-full">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <Badge variant="secondary" className="font-mono">{plant.code}</Badge>
                    <span className="text-xs text-muted-foreground flex items-center gap-1">
                      <Clock className="h-3 w-3" /> {plant.timezone}
                    </span>
                  </div>
                  <CardTitle className="text-base mt-1">{plant.name}</CardTitle>
                  <CardDescription>{plant.city}, {plant.country}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span>Running: <strong>{plant.running_boilers}</strong> / {plant.total_boilers}</span>
                    <span className="font-mono text-emerald-500">{pct}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                    <div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="flex items-center justify-between text-xs pt-1">
                    <span className="text-red-500 flex items-center gap-1"><ShieldAlert className="h-3 w-3" /> {plant.fault_boilers} faults</span>
                    <span className="text-purple-500 flex items-center gap-1"><Wrench className="h-3 w-3" /> {plant.maintenance_boilers} maint</span>
                  </div>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>

      {/* Escalation Countdown & Top Problem Boilers */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Alerts Awaiting Escalation</CardTitle>
            <CardDescription>Live SLA countdowns (Supervisor → Plant Manager → Owner)</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {alerts.slice(0, 6).map((a) => (
              <div key={a.id} className="flex items-center justify-between rounded-md border p-2.5 text-sm">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className={severityColor[a.severity]}>{a.severity}</Badge>
                    <span className="font-mono font-semibold">{a.boiler_tag}</span>
                    <Badge variant="secondary">L{a.current_level}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground truncate mt-0.5">{a.title}</p>
                </div>
                <div className="text-right shrink-0 ml-2">
                  <div className="font-mono text-xs text-amber-500">{formatCountdown(a.next_escalation_at, nowMs)}</div>
                  <Link to="/alerts" className="text-xs text-primary hover:underline">Manage →</Link>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Top Problem Boilers</CardTitle>
            <CardDescription>Boilers with highest alert frequency across region</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {(analytics?.top_problem_boilers ?? []).map((b) => (
              <div key={b.id} className="flex items-center justify-between rounded-md border p-2.5 text-sm">
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="font-mono">{b.plant_code}</Badge>
                  <Link to="/boilers/$boilerId" params={{ boilerId: b.id }} className="font-mono font-semibold hover:underline">
                    {b.tag}
                  </Link>
                </div>
                <Badge variant="destructive">{b.alert_count} alerts</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

// ---------------- PLANTS & BOILERS HEATMAP ----------------
export function PlantsScreen() {
  const { state } = useBoilerwatch();
  const stateRef = useRef(state);
  stateRef.current = state;
  const [plants, setPlants] = useState<ApiPlant[]>([]);
  const [boilers, setBoilers] = useState<ApiBoiler[]>([]);
  const [total, setTotal] = useState(0);
  const [selectedPlantId, setSelectedPlantId] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "table">("grid");
  const [loading, setLoading] = useState(true);

  const loadPlants = useCallback(async () => {
    try {
      const p = await apiFetch<ApiPlant[]>("/plants");
      setPlants(p);
    } catch {
      setPlants(buildOfflineOverview(stateRef.current).plants);
    }
  }, []);

  const loadBoilers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: "1", page_size: "150" });
      if (selectedPlantId !== "all") params.set("plant_id", selectedPlantId);
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());
      const res = await apiFetch<{ items: ApiBoiler[]; total: number }>(`/boilers?${params.toString()}`);
      setBoilers(res.items);
      setTotal(res.total);
    } catch {
      const currentState = stateRef.current;
      const visiblePlantIds = new Set(buildOfflineOverview(currentState).plants.map((p) => p.id));
      const mapped: ApiBoiler[] = currentState.boilers
        .filter((b) => visiblePlantIds.has(b.plantId))
        .filter((b) => selectedPlantId === "all" || b.plantId === selectedPlantId)
        .filter((b) => {
          const normalized = b.status === "warning" || b.status === "critical" ? "fault" : b.status;
          return statusFilter === "all" || normalized === statusFilter;
        })
        .filter((b) => !search.trim() || b.tag.toLowerCase().includes(search.trim().toLowerCase()))
        .map((b) => ({
          id: b.id,
          plant_id: b.plantId,
          tag: b.tag,
          name: b.tag,
          boiler_type: b.type,
          fuel: b.fuel,
          capacity_tph: b.capacityTph,
          design_pressure_bar: b.designPressureBar,
          design_temp_c: 220,
          zone: `Zone ${b.zone}`,
          status: b.status === "warning" || b.status === "critical" ? "fault" : b.status,
        }));
      setBoilers(mapped);
      setTotal(mapped.length);
    } finally {
      setLoading(false);
    }
  }, [selectedPlantId, statusFilter, search]);

  useEffect(() => {
    void loadPlants();
  }, [loadPlants]);

  useEffect(() => {
    void loadBoilers();
  }, [loadBoilers]);

  useAuthRefresh(loadBoilers);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Plants & Boiler Fleet</h1>
          <p className="text-sm text-muted-foreground">Showing {boilers.length} of {total} boilers · Click any tile for live charts & fault markers</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-muted-foreground" />
            <Input className="pl-8 w-48" placeholder="Search tag..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <select className="h-9 rounded-md border bg-background px-2.5 text-sm" value={selectedPlantId} onChange={(e) => setSelectedPlantId(e.target.value)}>
            <option value="all">AP Region — All Accessible Plants</option>
            {plants.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.city}</option>)}
          </select>
          <select className="h-9 rounded-md border bg-background px-2.5 text-sm" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">All Statuses</option>
            <option value="running">Running</option>
            <option value="fault">Fault</option>
            <option value="standby">Standby</option>
            <option value="stopped">Stopped</option>
            <option value="maintenance">Maintenance</option>
            <option value="offline">Offline</option>
          </select>
          <Button size="icon" variant={viewMode === "grid" ? "default" : "outline"} onClick={() => setViewMode("grid")}><LayoutGrid className="h-4 w-4" /></Button>
          <Button size="icon" variant={viewMode === "table" ? "default" : "outline"} onClick={() => setViewMode("table")}><List className="h-4 w-4" /></Button>
        </div>
      </div>

      {loading ? (
        <div className="text-sm text-muted-foreground py-8">Loading boilers...</div>
      ) : viewMode === "grid" ? (
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {boilers.map((b) => (
            <Link key={b.id} to="/boilers/$boilerId" params={{ boilerId: b.id }} className="block">
              <Card className="p-3 space-y-1.5 hover:border-primary transition-colors">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-xs">{b.tag}</span>
                  <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${statusColor[b.status] ?? ""}`}>{b.status}</Badge>
                </div>
                <div className="text-[11px] text-muted-foreground truncate">{b.zone}</div>
                <div className="flex items-center justify-between text-[11px] pt-1 border-t">
                  <span>{b.boiler_type}</span>
                  <span className="font-mono">{b.capacity_tph}tph</span>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      ) : (
        <Card>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="p-3">Tag</th><th className="p-3">Zone</th><th className="p-3">Type</th><th className="p-3">Fuel</th><th className="p-3">Capacity</th><th className="p-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {boilers.map((b) => (
                  <tr key={b.id} className="border-b hover:bg-muted/20">
                    <td className="p-3 font-mono font-semibold"><Link to="/boilers/$boilerId" params={{ boilerId: b.id }} className="hover:underline text-primary">{b.tag}</Link></td>
                    <td className="p-3">{b.zone}</td>
                    <td className="p-3">{b.boiler_type}</td>
                    <td className="p-3">{b.fuel}</td>
                    <td className="p-3 font-mono">{b.capacity_tph} tph</td>
                    <td className="p-3"><Badge variant="outline" className={statusColor[b.status] ?? ""}>{b.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ---------------- ALERT CENTRE ----------------
export function AlertsScreen() {
  const [alerts, setAlerts] = useState<ApiAlert[]>([]);
  const [selected, setSelected] = useState<ApiAlert | null>(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadAlerts = useCallback(async () => {
    const q = statusFilter !== "all" ? `&status=${statusFilter}` : "";
    const res = await apiFetch<{ items: ApiAlert[] }>(`/alerts?page_size=100${q}`);
    setAlerts(res.items);
    if (selected) {
      const updated = res.items.find((x) => x.id === selected.id);
      if (updated) setSelected(updated);
    }
  }, [statusFilter, selected]);

  useEffect(() => {
    void loadAlerts();
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [loadAlerts]);

  useAuthRefresh(loadAlerts);
  useLiveWebSocket((ev) => {
    if (ev.type === "alert_opened" || ev.type === "alert_escalated") void loadAlerts();
  });

  const doAction = async (id: string, action: string, body?: object) => {
    await apiFetch(
      `/alerts/${id}/${action}`,
      body ? { method: "POST", body: JSON.stringify(body) } : { method: "POST" }
    );
    setComment("");
    await loadAlerts();
  };

  const bulkAck = async () => {
    if (!selectedIds.length) return;
    await apiFetch("/alerts/bulk-acknowledge", {
      method: "POST",
      body: JSON.stringify({ alert_ids: selectedIds }),
    });
    setSelectedIds([]);
    await loadAlerts();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Alert Centre & Escalation</h1>
          <p className="text-sm text-muted-foreground">Durable Supervisor → Plant Manager → Owner escalation workflow</p>
        </div>
        <div className="flex items-center gap-2">
          <select className="h-9 rounded-md border bg-background px-3 text-sm" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">All Statuses</option>
            <option value="open">Open</option>
            <option value="escalated">Escalated</option>
            <option value="acknowledged">Acknowledged</option>
            <option value="in_progress">In Progress</option>
            <option value="resolved">Resolved</option>
          </select>
          {selectedIds.length > 0 && (
            <Button size="sm" onClick={bulkAck}>Acknowledge Selected ({selectedIds.length})</Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-2">
          {alerts.map((a) => (
            <Card
              key={a.id}
              className={`cursor-pointer transition-colors ${selected?.id === a.id ? "border-primary" : ""}`}
              onClick={() => setSelected(a)}
            >
              <CardContent className="p-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(a.id)}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      setSelectedIds((prev) =>
                        e.target.checked ? [...prev, a.id] : prev.filter((x) => x !== a.id)
                      )
                    }
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="outline" className={severityColor[a.severity]}>{a.severity}</Badge>
                      <span className="font-mono font-semibold text-sm">{a.boiler_tag}</span>
                      <Badge variant="secondary">L{a.current_level}</Badge>
                      <Badge variant="outline">{a.status}</Badge>
                    </div>
                    <p className="text-sm font-medium truncate mt-1">{a.title}</p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-mono text-amber-500">{formatCountdown(a.next_escalation_at, nowMs)}</div>
                  <div className="text-[11px] text-muted-foreground">{a.occurrence_count}x</div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{selected ? `${selected.boiler_tag} — Alert Detail` : "Select an Alert"}</CardTitle>
            {selected && <CardDescription>{selected.title}</CardDescription>}
          </CardHeader>
          {selected && (
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => doAction(selected.id, "acknowledge")}>Acknowledge</Button>
                <Button size="sm" variant="outline" onClick={() => doAction(selected.id, "wip")}>Work in Progress</Button>
                <Button size="sm" variant="outline" onClick={() => doAction(selected.id, "snooze", { minutes: 15, reason: "On-site inspection" })}>Snooze 15m</Button>
              </div>
              <div className="space-y-2">
                <Input placeholder="Resolution / note comment..." value={comment} onChange={(e) => setComment(e.target.value)} />
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" disabled={!comment.trim()} onClick={() => doAction(selected.id, "note", { comment })}>Add Note</Button>
                  <Button size="sm" variant="default" disabled={comment.trim().length < 3} onClick={() => doAction(selected.id, "resolve", { comment })}>Mark Fixed</Button>
                </div>
              </div>
              <div>
                <div className="text-xs font-semibold uppercase text-muted-foreground mb-1">Snapshot Readings</div>
                <pre className="text-xs bg-muted p-2 rounded overflow-x-auto">{JSON.stringify(selected.snapshot, null, 2)}</pre>
              </div>
              <div>
                <div className="text-xs font-semibold uppercase text-muted-foreground mb-1">Escalation Timeline</div>
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {(selected.timeline ?? []).map((t, i) => (
                    <div key={i} className="text-xs border-l-2 border-primary/50 pl-2 py-0.5">
                      <div className="font-semibold">{t.event} <span className="font-normal text-muted-foreground">· {t.actor}</span></div>
                      <div className="text-muted-foreground">{t.detail}</div>
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          )}
        </Card>
      </div>
    </div>
  );
}

// ---------------- THRESHOLD MANAGER ----------------
export function ThresholdsScreen() {
  const [profiles, setProfiles] = useState<any[]>([]);
  const [proposals, setProposals] = useState<any[]>([]);
  const [metric, setMetric] = useState("steam_pressure_bar");
  const [warnMax, setWarnMax] = useState("18.5");
  const [critMax, setCritMax] = useState("20.5");
  const [backtest, setBacktest] = useState<any>(null);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const [p, prop] = await Promise.all([
      apiFetch<any[]>("/thresholds"),
      apiFetch<any[]>("/thresholds/proposals").catch(() => []),
    ]);
    setProfiles(p);
    setProposals(prop);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const runBacktest = async () => {
    const res = await apiFetch("/thresholds/backtest", {
      method: "POST",
      body: JSON.stringify({
        metric_key: metric,
        warning_max: warnMax ? Number(warnMax) : null,
        critical_max: critMax ? Number(critMax) : null,
      }),
    });
    setBacktest(res);
  };

  const publish = async () => {
    try {
      await apiFetch("/thresholds", {
        method: "POST",
        body: JSON.stringify({
          scope: "global",
          metric_key: metric,
          warning_max: warnMax ? Number(warnMax) : null,
          critical_max: critMax ? Number(critMax) : null,
          duration_seconds: 30,
          hysteresis: 0.3,
        }),
      });
      setMsg("Threshold published & versioned!");
      await load();
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : "Only Owner can publish");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Owner Threshold Manager</h1>
        <p className="text-sm text-muted-foreground">Inheritance: Global → Plant → Boiler Type → Individual Boiler (most specific wins)</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2"><Gauge className="h-4 w-4" /> Test & Publish Global Threshold</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2 items-center">
            <select className="h-9 rounded-md border bg-background px-3 text-sm" value={metric} onChange={(e) => setMetric(e.target.value)}>
              <option value="steam_pressure_bar">steam_pressure_bar</option>
              <option value="drum_level_pct">drum_level_pct</option>
              <option value="flue_gas_temp_c">flue_gas_temp_c</option>
              <option value="efficiency_pct">efficiency_pct</option>
              <option value="acoustic_db">acoustic_db</option>
            </select>
            <Input className="w-36" placeholder="Warning Max" value={warnMax} onChange={(e) => setWarnMax(e.target.value)} />
            <Input className="w-36" placeholder="Critical Max" value={critMax} onChange={(e) => setCritMax(e.target.value)} />
            <Button variant="outline" onClick={runBacktest}>Test vs Last 24h Data</Button>
            <Button onClick={publish}>Publish (Owner)</Button>
          </div>
          {backtest && (
            <div className="text-xs rounded border p-2.5 bg-muted/40">
              Backtest (24h): <strong>{backtest.warning_hits}</strong> warning hits, <strong className="text-red-500">{backtest.critical_hits}</strong> critical hits across <strong>{backtest.affected_boilers}</strong> boilers ({backtest.total_samples} samples).
            </div>
          )}
          {msg && <div className="text-xs text-emerald-500">{msg}</div>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Active Threshold Profiles</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs uppercase text-muted-foreground">
              <tr><th className="p-2">Metric</th><th className="p-2">Scope</th><th className="p-2">Warn Min/Max</th><th className="p-2">Crit Min/Max</th><th className="p-2">Duration</th><th className="p-2">Ver</th></tr>
            </thead>
            <tbody>
              {profiles.map((p) => (
                <tr key={p.id} className="border-b">
                  <td className="p-2 font-mono font-semibold">{p.metric_key}</td>
                  <td className="p-2"><Badge variant="outline">{p.scope}</Badge></td>
                  <td className="p-2 font-mono">{p.warning_min ?? "—"} / {p.warning_max ?? "—"}</td>
                  <td className="p-2 font-mono text-red-500">{p.critical_min ?? "—"} / {p.critical_max ?? "—"}</td>
                  <td className="p-2">{p.duration_seconds}s</td>
                  <td className="p-2">v{p.version}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {proposals.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base">Plant Manager Proposals</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {proposals.map((pr) => (
              <div key={pr.id} className="flex items-center justify-between border rounded p-2 text-sm">
                <span>{pr.metric_key} — {pr.reason}</span>
                <Badge>{pr.status}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ---------------- SCHEDULE ----------------
export function ScheduleScreen() {
  const [schedules, setSchedules] = useState<any[]>([]);
  const [plants, setPlants] = useState<ApiPlant[]>([]);
  const [plantId, setPlantId] = useState("");
  const [startTime, setStartTime] = useState("06:00");
  const [endTime, setEndTime] = useState("22:00");
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const [s, p] = await Promise.all([apiFetch<any[]>("/schedules?limit=60"), apiFetch<ApiPlant[]>("/plants")]);
    setSchedules(s);
    setPlants(p);
    if (!plantId && p[0]) setPlantId(p[0].id);
  }, [plantId]);

  useEffect(() => {
    void load();
  }, [load]);

  const bulkApply = async () => {
    if (!plantId) return;
    const res = await apiFetch<{ applied_count: number }>("/schedules/bulk", {
      method: "POST",
      body: JSON.stringify({ plant_id: plantId, start_time: `${startTime}:00`, end_time: `${endTime}:00` }),
    });
    setMsg(`Bulk schedule applied to ${res.applied_count} boilers.`);
    await load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Boiler ON/OFF Scheduling</h1>
        <p className="text-sm text-muted-foreground">24-hour planned schedule vs live boiler state</p>
      </div>
      <Card>
        <CardHeader><CardTitle className="text-base">Bulk Apply Plant Schedule</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap gap-2 items-center">
          <select className="h-9 rounded-md border bg-background px-3 text-sm" value={plantId} onChange={(e) => setPlantId(e.target.value)}>
            {plants.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.city}</option>)}
          </select>
          <Input type="time" className="w-32" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
          <Input type="time" className="w-32" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
          <Button onClick={bulkApply}>Apply to Plant</Button>
          {msg && <span className="text-xs text-emerald-500">{msg}</span>}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs uppercase text-muted-foreground">
              <tr><th className="p-3">Boiler</th><th className="p-3">Zone</th><th className="p-3">Planned Window</th><th className="p-3">Recurrence</th><th className="p-3">Actual Status</th></tr>
            </thead>
            <tbody>
              {schedules.map((s) => (
                <tr key={s.id} className="border-b">
                  <td className="p-3 font-mono font-semibold"><Link to="/boilers/$boilerId" params={{ boilerId: s.boiler_id }} className="hover:underline text-primary">{s.boiler_tag}</Link></td>
                  <td className="p-3">{s.zone}</td>
                  <td className="p-3 font-mono">{s.start_time.slice(0, 5)} – {s.end_time.slice(0, 5)}</td>
                  <td className="p-3">{s.recurrence_type}</td>
                  <td className="p-3"><Badge variant="outline" className={statusColor[s.boiler_status] ?? ""}>{s.boiler_status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

// ---------------- ESCALATION POLICY ----------------
export function EscalationScreen() {
  const [policies, setPolicies] = useState<any[]>([]);
  useEffect(() => {
    void apiFetch<any[]>("/alerts/policies").then(setPolicies);
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Escalation Policies</h1>
        <p className="text-sm text-muted-foreground">Level 1 (Supervisor) → Level 2 (Plant Manager) → Level 3 (Owner)</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {policies.map((pol) => (
          <Card key={pol.id}>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-base uppercase">{pol.severity} Severity Policy</CardTitle>
                <Badge variant="outline">{pol.scope}</Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {pol.levels.map((lvl: any) => (
                <div key={lvl.level} className="rounded border p-3 text-sm space-y-1">
                  <div className="flex items-center justify-between font-semibold">
                    <span>Level {lvl.level}: {lvl.role.replace("_", " ").toUpperCase()}</span>
                    <span className="font-mono text-xs text-amber-500">Ack {lvl.ack_timeout_min}m · Fix {lvl.fix_timeout_min}m</span>
                  </div>
                  <div className="text-xs text-muted-foreground">Channels: {lvl.notify_channels.join(", ")} · Repeat every {lvl.repeat_every_min}m</div>
                </div>
              ))}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

// ---------------- REPORTS ----------------
export function ReportsScreen() {
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  useEffect(() => {
    void apiFetch<AnalyticsData>("/reports/analytics").then(setAnalytics);
  }, []);

  const downloadCsv = async () => {
    const token = localStorage.getItem("bw_token");
    const res = await fetch(`${API_BASE}/reports/export/csv`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "boilerwatch_fleet_report.csv";
    a.click();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Fleet Analytics & Reports</h1>
          <p className="text-sm text-muted-foreground">MTTA: {analytics?.mtta_min ?? 0} min · MTTR: {analytics?.mttr_min ?? 0} min</p>
        </div>
        <Button onClick={downloadCsv}><Download className="h-4 w-4 mr-2" /> Export Fleet CSV</Button>
      </div>
      <Card>
        <CardHeader><CardTitle className="text-base">Steam Output & Efficiency by Plant</CardTitle></CardHeader>
        <CardContent className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={analytics?.plants ?? []}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
              <XAxis dataKey="code" />
              <YAxis />
              <RechartsTooltip />
              <Legend />
              <Bar dataKey="est_steam_tph" name="Est. Steam Output (tph)" fill="#0ea5e9" />
              <Bar dataKey="avg_efficiency" name="Avg Efficiency (%)" fill="#10b981" />
            </BarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>
    </div>
  );
}

// ---------------- ADMIN ----------------
export function AdminScreen() {
  const [users, setUsers] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  useEffect(() => {
    void apiFetch<any[]>("/users").then(setUsers).catch(() => {});
    void apiFetch<{ items: any[] }>("/audit-logs?page_size=25").then((r) => setLogs(r.items)).catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Platform Administration</h1>
        <p className="text-sm text-muted-foreground">Users, RBAC roles, and immutable audit log</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Users ({users.length})</CardTitle></CardHeader>
          <CardContent className="max-h-96 overflow-y-auto space-y-2">
            {users.map((u) => (
              <div key={u.id} className="flex items-center justify-between border rounded p-2 text-xs">
                <div><div className="font-semibold">{u.name}</div><div className="text-muted-foreground">{u.email}</div></div>
                <Badge variant="outline">{u.role}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Immutable Audit Log</CardTitle></CardHeader>
          <CardContent className="max-h-96 overflow-y-auto space-y-2">
            {logs.map((l) => (
              <div key={l.id} className="border rounded p-2 text-xs">
                <div className="flex justify-between font-semibold"><span>{l.action}</span><span className="text-muted-foreground">{new Date(l.ts).toLocaleString()}</span></div>
                <div className="text-muted-foreground">{l.user_email ?? "system"} · {l.resource_type}</div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
