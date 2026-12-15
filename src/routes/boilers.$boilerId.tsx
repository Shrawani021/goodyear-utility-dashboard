import { useCallback, useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Flame, Gauge, Play, Power, ShieldAlert, Wrench } from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { DashboardShell } from "@/components/boilerwatch/shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { apiFetch, isLoggedIn, useLiveWebSocket } from "@/lib/apiClient";

export const Route = createFileRoute("/boilers/$boilerId")({
  component: BoilerDetailRoute,
});

function BoilerDetailRoute() {
  const { boilerId } = Route.useParams();
  const [boiler, setBoiler] = useState<any>(null);
  const [series, setSeries] = useState<any[]>([]);
  const [latest, setLatest] = useState<any>(null);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [thresholds, setThresholds] = useState<Record<string, any>>({});
  const [adherence, setAdherence] = useState<any>(null);
  const [range, setRange] = useState<"1h" | "24h" | "7d" | "30d">("24h");
  const [msg, setMsg] = useState("");

  const loadAll = useCallback(async () => {
    if (!isLoggedIn()) return;
    try {
      const [b, s, l, a, th, adh] = await Promise.all([
        apiFetch<any>(`/boilers/${boilerId}`),
        apiFetch<any[]>(`/telemetry/${boilerId}?range=${range}`),
        apiFetch<any>(`/telemetry/${boilerId}/latest`),
        apiFetch<{ items: any[] }>(`/alerts?boiler_id=${boilerId}&page_size=20`),
        apiFetch<Record<string, any>>(`/thresholds/effective/${boilerId}`),
        apiFetch<any>(`/schedules/adherence/${boilerId}`),
      ]);
      setBoiler(b);
      setSeries(
        s.map((pt) => ({
          ...pt,
          label: new Date(pt.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        }))
      );
      setLatest(l);
      setAlerts(a.items);
      setThresholds(th);
      setAdherence(adh);
    } catch {
      // Handled gracefully when backend is unavailable or unauthenticated.
    }
  }, [boilerId, range]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useLiveWebSocket((ev) => {
    if (ev.type === "boiler_telemetry" && ev.data?.["boiler_id"] === boilerId) {
      setLatest(ev.data);
    }
    if ((ev.type === "alert_opened" || ev.type === "alert_escalated") && ev.data?.["boiler_id"] === boilerId) {
      void loadAll();
    }
  });

  const sendStateEvent = async (event: string) => {
    await apiFetch("/schedules/events", {
      method: "POST",
      body: JSON.stringify({ boiler_id: boilerId, event, reason: "Manual operator action from UI" }),
    });
    setMsg(`Logged manual event: ${event}`);
    await loadAll();
  };

  const injectLeak = async () => {
    if (!boiler) return;
    await apiFetch("/simulator/inject", {
      method: "POST",
      body: JSON.stringify({ boiler_tag: boiler.tag, fault_type: "steam_leak", severity: "critical" }),
    });
    setMsg(`Injected critical steam_leak on ${boiler.tag}. Watch alert & chart update!`);
    setTimeout(() => void loadAll(), 3500);
  };

  const pCrit = thresholds["steam_pressure_bar"]?.critical_max ?? 20.5;
  const pWarn = thresholds["steam_pressure_bar"]?.warning_max ?? 18.5;

  // Highlight fault points where pressure or acoustic breached
  const faultPoints = series.filter(
    (pt) => (pt.steam_pressure_bar && pt.steam_pressure_bar >= pWarn) || (pt.acoustic_db && pt.acoustic_db >= 78)
  );

  return (
    <DashboardShell activePage="plants">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link to="/plants">
              <Button variant="outline" size="icon"><ArrowLeft className="h-4 w-4" /></Button>
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-bold font-mono">{boiler?.tag ?? "Loading..."}</h1>
                {boiler && <Badge variant="outline">{boiler.status}</Badge>}
              </div>
              <p className="text-sm text-muted-foreground">
                {boiler?.name} · {boiler?.zone} · {boiler?.boiler_type} ({boiler?.fuel}, {boiler?.capacity_tph} tph)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(["1h", "24h", "7d", "30d"] as const).map((r) => (
              <Button key={r} size="sm" variant={range === r ? "default" : "outline"} onClick={() => setRange(r)}>
                {r}
              </Button>
            ))}
            <Button size="sm" variant="outline" onClick={() => sendStateEvent("ON")}><Power className="h-3.5 w-3.5 mr-1 text-emerald-500" /> ON</Button>
            <Button size="sm" variant="outline" onClick={() => sendStateEvent("OFF")}><Power className="h-3.5 w-3.5 mr-1 text-slate-400" /> OFF</Button>
            <Button size="sm" variant="outline" onClick={() => sendStateEvent("MAINTENANCE_START")}><Wrench className="h-3.5 w-3.5 mr-1 text-purple-500" /> Maint</Button>
            <Button size="sm" variant="destructive" onClick={injectLeak}><Play className="h-3.5 w-3.5 mr-1" /> Inject Leak</Button>
          </div>
        </div>

        {msg && <div className="text-xs text-amber-500 border border-amber-500/30 bg-amber-500/10 rounded p-2">{msg}</div>}

        {/* Live Telemetry Cards */}
        <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
          <Card className="p-3"><div className="text-xs text-muted-foreground">Steam Pressure</div><div className="text-xl font-bold font-mono">{latest?.steam_pressure_bar ?? "—"} <span className="text-xs font-normal">bar</span></div></Card>
          <Card className="p-3"><div className="text-xs text-muted-foreground">Steam Temp</div><div className="text-xl font-bold font-mono">{latest?.steam_temp_c ?? "—"} <span className="text-xs font-normal">°C</span></div></Card>
          <Card className="p-3"><div className="text-xs text-muted-foreground">Steam Flow</div><div className="text-xl font-bold font-mono">{latest?.steam_flow_tph ?? "—"} <span className="text-xs font-normal">tph</span></div></Card>
          <Card className="p-3"><div className="text-xs text-muted-foreground">Drum Level</div><div className="text-xl font-bold font-mono">{latest?.drum_level_pct ?? "—"} <span className="text-xs font-normal">%</span></div></Card>
          <Card className="p-3"><div className="text-xs text-muted-foreground">Efficiency</div><div className="text-xl font-bold font-mono">{latest?.efficiency_pct ?? "—"} <span className="text-xs font-normal">%</span></div></Card>
          <Card className="p-3"><div className="text-xs text-muted-foreground">Acoustic Leak</div><div className="text-xl font-bold font-mono">{latest?.acoustic_db ?? "—"} <span className="text-xs font-normal">dB</span></div></Card>
        </div>

        {/* Time-series charts with fault highlighting */}
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2"><Gauge className="h-4 w-4" /> Steam Pressure & Flow (Fault Highlighted)</CardTitle>
              <CardDescription>Red bands & dashed lines indicate warning/critical threshold breaches</CardDescription>
            </CardHeader>
            <CardContent className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={series}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                  <XAxis dataKey="label" fontSize={11} />
                  <YAxis fontSize={11} />
                  <Tooltip />
                  <Legend />
                  <ReferenceLine y={pWarn} stroke="#f59e0b" strokeDasharray="4 4" label="Warn" />
                  <ReferenceLine y={pCrit} stroke="#ef4444" strokeDasharray="4 4" label="Crit" />
                  {faultPoints.slice(0, 5).map((fp, i) => (
                    <ReferenceArea key={i} x1={fp.label} x2={fp.label} fill="#ef4444" fillOpacity={0.22} />
                  ))}
                  <Line type="monotone" dataKey="steam_pressure_bar" name="Pressure (bar)" stroke="#0ea5e9" dot={false} strokeWidth={2} />
                  <Line type="monotone" dataKey="steam_flow_tph" name="Steam Flow (tph)" stroke="#10b981" dot={false} strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2"><Flame className="h-4 w-4" /> Drum Level, Flue Temp & Acoustic Index</CardTitle>
              <CardDescription>Acoustic spike or low drum water highlights leak/fault risk</CardDescription>
            </CardHeader>
            <CardContent className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={series}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                  <XAxis dataKey="label" fontSize={11} />
                  <YAxis fontSize={11} />
                  <Tooltip />
                  <Legend />
                  <ReferenceLine y={78} stroke="#ef4444" strokeDasharray="4 4" label="Acoustic Limit" />
                  <Line type="monotone" dataKey="drum_level_pct" name="Drum Level (%)" stroke="#8b5cf6" dot={false} strokeWidth={2} />
                  <Line type="monotone" dataKey="acoustic_db" name="Acoustic (dB)" stroke="#f97316" dot={false} strokeWidth={2} />
                  <Line type="monotone" dataKey="efficiency_pct" name="Efficiency (%)" stroke="#10b981" dot={false} strokeWidth={1.5} />
                </LineChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </div>

        {/* Planned vs Actual + Threshold Inheritance + Alert History */}
        <div className="grid gap-4 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">24h Planned vs Actual</CardTitle>
              <CardDescription>Schedule Adherence: <strong>{adherence?.adherence_pct ?? 100}%</strong></CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="text-xs text-muted-foreground">Planned (top) vs Actual (bottom)</div>
              <div className="grid grid-cols-12 gap-1">
                {(adherence?.timeline ?? []).slice(0, 24).map((h: any, idx: number) => (
                  <div key={idx} className="space-y-0.5" title={h.hour}>
                    <div className={`h-2.5 rounded-sm ${h.planned ? "bg-sky-500" : "bg-muted"}`} />
                    <div className={`h-2.5 rounded-sm ${h.actual ? "bg-emerald-500" : "bg-muted"}`} />
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Effective Thresholds</CardTitle></CardHeader>
            <CardContent className="space-y-1.5 text-xs">
              {Object.entries(thresholds).map(([k, v]) => (
                <div key={k} className="flex justify-between border-b pb-1">
                  <span className="font-mono">{k}</span>
                  <span><Badge variant="outline" className="mr-1">{v.inherited_from}</Badge> {v.warning_max ?? v.warning_min ?? "—"} / {v.critical_max ?? v.critical_min ?? "—"}</span>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base flex items-center gap-2"><ShieldAlert className="h-4 w-4 text-red-500" /> Alert History ({alerts.length})</CardTitle></CardHeader>
            <CardContent className="space-y-2 max-h-56 overflow-y-auto">
              {alerts.map((a) => (
                <div key={a.id} className="border rounded p-2 text-xs">
                  <div className="flex justify-between font-semibold">
                    <span>{a.title}</span>
                    <Badge variant="outline">{a.status}</Badge>
                  </div>
                  <div className="text-muted-foreground mt-0.5">L{a.current_level} · {new Date(a.opened_at).toLocaleString()}</div>
                </div>
              ))}
              {alerts.length === 0 && <div className="text-xs text-muted-foreground">No alerts recorded for this boiler.</div>}
            </CardContent>
          </Card>
        </div>
      </div>
    </DashboardShell>
  );
}
