import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Activity,
  Bell,
  Building2,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronDown,
  CircleAlert,
  ClipboardList,
  Gauge,
  LayoutDashboard,
  LogOut,
  Moon,
  Search,
  Settings2,
  ShieldCheck,
  Sun,
  Users,
  Wrench,
  X,
} from "lucide-react";
import wordmark from "@/assets/goodyear-wordmark.png.asset.json";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BoilerwatchProvider } from "@/components/boilerwatch/context";
import {
  getBoilers,
  injectFault,
  markNotificationsRead,
  setRole,
  setSelectedPlant,
  setSettings,
  useDemoState,
} from "@/services/api";
import { apiFetch, logout, useAuthSession, useLiveWebSocket } from "@/lib/apiClient";
import { LoginScreen } from "@/components/boilerwatch/login-screen";
import type { FaultType, Severity, UserRole } from "@/types";

export type DashboardPage = "overview" | "plants" | "schedule" | "alerts" | "thresholds" | "escalation" | "reports" | "admin";

const navigation = [
  { label: "Overview", to: "/", page: "overview", icon: LayoutDashboard },
  { label: "Plants & boilers", to: "/plants", page: "plants", icon: Building2 },
  { label: "Schedule", to: "/schedule", page: "schedule", icon: CalendarDays },
  { label: "Alert centre", to: "/alerts", page: "alerts", icon: Bell },
  { label: "Thresholds", to: "/thresholds", page: "thresholds", icon: Gauge },
  { label: "Escalation policy", to: "/escalation", page: "escalation", icon: ShieldCheck },
  { label: "Reports", to: "/reports", page: "reports", icon: ChartNoAxesCombined },
  { label: "Admin", to: "/admin", page: "admin", icon: Settings2 },
] as const;

const roleOptions: { role: UserRole; name: string; caption: string }[] = [
  { role: "Owner", name: "AP Region Owner", caption: "All 7 plants · final escalation" },
  { role: "Plant Manager", name: "Plant Manager", caption: "One plant · Level 2 alerts" },
  { role: "Supervisor", name: "A. Rao", caption: "Assigned boilers · Level 1 alerts" },
  { role: "Viewer", name: "Operations Viewer", caption: "Read-only access" },
];

const faultTypes: FaultType[] = ["Steam leak", "Tube leak", "Low water level", "Overpressure", "High flue temperature", "Sensor offline", "Unplanned trip"];

const formatClock = (date: Date | null, timezone: string) => {
  if (!date) return "--:--:--";
  return new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(date);
};

export function DashboardShell({ activePage, children }: { activePage: DashboardPage; children: ReactNode }) {
  const { loggedIn } = useAuthSession();
  if (!loggedIn) {
    return <LoginScreen />;
  }
  return <AuthenticatedDashboardShell activePage={activePage}>{children}</AuthenticatedDashboardShell>;
}

function AuthenticatedDashboardShell({ activePage, children }: { activePage: DashboardPage; children: ReactNode }) {
  const state = useDemoState();
  const navigate = useNavigate();
  const [now, setNow] = useState<Date | null>(null);
  const [search, setSearch] = useState("");
  const [searchMessage, setSearchMessage] = useState("");
  const [faultOpen, setFaultOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [roleDraft, setRoleDraft] = useState<UserRole>(state.role);
  const [plantDraft, setPlantDraft] = useState(state.selectedPlantId);
  const [faultPlantId, setFaultPlantId] = useState(state.selectedPlantId);
  const [faultBoilerId, setFaultBoilerId] = useState("aur-b-002");
  const [faultType, setFaultType] = useState<FaultType>("Steam leak");
  const [faultSeverity, setFaultSeverity] = useState<Severity>("Critical");
  const activePlant = state.plants.find((plant) => plant.id === state.selectedPlantId) ?? state.plants[0];
  const targetPlant = state.plants.find((plant) => plant.id === faultPlantId) ?? state.plants[0];
  const faultsForPlant = useMemo(() => getBoilers(faultPlantId), [faultPlantId, state.boilers]);
  const unreadNotifications = state.notifications.filter((notification) => !notification.read && notification.role === state.role);
  const latestUnread = unreadNotifications[0];
  const canInject = state.role === "Owner" || state.role === "Plant Manager";

  const wsConnected = useLiveWebSocket((ev) => {
    if (ev.type === "alert_opened" || ev.type === "alert_escalated") {
      const title = String(ev.data?.["title"] || ev.data?.["boiler_tag"] || "Boiler Alert");
      setToast(`${ev.type === "alert_escalated" ? "ESCALATED: " : "NEW ALERT: "}${title}`);
    }
  });

  useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!latestUnread) return;
    setToast(`${latestUnread.title} — ${latestUnread.detail}`);
    const timer = window.setTimeout(() => setToast(""), 7000);
    return () => window.clearTimeout(timer);
  }, [latestUnread?.id]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", state.settings.darkMode);
  }, [state.settings.darkMode]);

  const currentPlant = state.settings.plantLocalTime ? activePlant : null;
  const clockTimezone = currentPlant?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const clockLabel = currentPlant ? currentPlant.timezone.split("/").at(-1)?.replaceAll("_", " ") ?? "LOCAL" : "LOCAL";

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const match = state.boilers.find((boiler) => boiler.tag.toLowerCase() === search.trim().toLowerCase());
    if (!match) {
      setSearchMessage("No boiler found");
      return;
    }
    setSearchMessage("");
    setSelectedPlant(match.plantId);
    void navigate({ to: "/boilers/$boilerId", params: { boilerId: match.id } });
  };

  const chooseRole = (role: UserRole, plantId = state.selectedPlantId) => {
    setRole(role, plantId);
    setPlantDraft(plantId);
    setRoleDraft(role);
  };

  const submitDemoLogin = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    chooseRole(roleDraft, plantDraft);
    setLoginOpen(false);
  };

  const submitFault = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    injectFault({ plantId: faultPlantId, boilerId: faultBoilerId, faultType, severity: faultSeverity });
    const faultMap: Record<FaultType, string> = {
      "Steam leak": "steam_leak",
      "Tube leak": "tube_leak",
      "Low water level": "low_water",
      Overpressure: "overpressure",
      "High flue temperature": "high_flue_temp",
      "Sensor offline": "sensor_offline",
      "Unplanned trip": "unplanned_trip",
    };
    const boilerObj = faultsForPlant.find((b) => b.id === faultBoilerId);
    const tag = boilerObj?.tag || faultBoilerId.toUpperCase();
    void apiFetch("/simulator/inject", {
      method: "POST",
      body: JSON.stringify({
        boiler_tag: tag,
        fault_type: faultMap[faultType] || "steam_leak",
        severity: faultSeverity.toLowerCase(),
      }),
    })
      .then(() => setToast(`Fault injected on ${tag} (${faultType})`))
      .catch((e: unknown) => setToast(e instanceof Error ? e.message : "Fault injection failed"));
    setSelectedPlant(faultPlantId);
    setFaultOpen(false);
  };

  const openLogin = () => {
    setRoleDraft(state.role);
    setPlantDraft(state.selectedPlantId);
    setLoginOpen(true);
  };

  return (
    <BoilerwatchProvider value={{ state, now, notify: setToast }}>
      <div className="bw-app">
        <aside className="bw-sidebar">
          <Link to="/" className="bw-brand" aria-label="BoilerWatch AP overview">
            <img src={wordmark.url} alt="Goodyear" className="bw-wordmark" />
            <span className="bw-brand-caption">BOILERWATCH AP</span>
          </Link>
          <div className="bw-rail-label">UTILITY OPERATIONS</div>
          <nav className="bw-nav" aria-label="Main navigation">
            {navigation.map((item) => {
              const Icon = item.icon;
              const selected = activePage === item.page;
              return (
                <Link
                  key={item.page}
                  to={item.to}
                  className={`bw-nav-link${selected ? " is-active" : ""}`}
                  aria-current={selected ? "page" : undefined}
                >
                  <Icon aria-hidden="true" />
                  <span>{item.label}</span>
                  {item.page === "alerts" && state.alerts.filter((alert) => alert.status === "Open").length > 0 && (
                    <span className="bw-nav-count">{state.alerts.filter((alert) => alert.status === "Open").length}</span>
                  )}
                </Link>
              );
            })}
          </nav>
          <div className="bw-sidebar-bottom">
            <div className="bw-live-status"><span className="bw-live-dot" /> {wsConnected ? "LIVE STREAM · WS" : "TIMESCALEDB · SYNC"}</div>
            <div className="bw-sidebar-foot">AP REGION · ASIA PACIFIC<br />{state.boilers.length} BOILERS · {state.plants.length} PLANTS</div>
          </div>
        </aside>

        <div className="bw-workspace">
          <header className="bw-topbar">
            <div className="bw-topbar-left">
              <span className="bw-mobile-brand">BOILERWATCH <b>AP</b></span>
              <span className="bw-context-label">UTILITY CONTROL ROOM</span>
            </div>
            <div className="bw-topbar-actions">
              <form className="bw-global-search" onSubmit={submitSearch} role="search">
                <Search aria-hidden="true" />
                <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find boiler tag…" aria-label="Search boiler tag" />
                <Button type="submit" variant="ghost" size="icon" aria-label="Search boiler"><Search /></Button>
                {searchMessage && <span className="bw-search-message" role="status">{searchMessage}</span>}
              </form>
              <label className="bw-header-select-label">
                <span>Plant</span>
                <select
                  className="bw-select bw-header-select"
                  value={state.selectedPlantId}
                  onChange={(event) => setSelectedPlant(event.target.value)}
                  aria-label="Select plant"
                >
                  {state.plants.map((plant) => <option key={plant.id} value={plant.id}>{plant.name}</option>)}
                </select>
              </label>
              <label className="bw-header-select-label bw-role-select-label">
                <span>Viewing as</span>
                <select className="bw-select bw-header-select" value={state.role} onChange={(event) => chooseRole(event.target.value as UserRole)} aria-label="Switch demo role">
                  {roleOptions.map((option) => <option key={option.role} value={option.role}>{option.role}</option>)}
                </select>
              </label>
              <div className="bw-clock" aria-label={`Current plant local time ${formatClock(now, clockTimezone)} ${clockLabel}`}>
                <Activity aria-hidden="true" />
                <span>{formatClock(now, clockTimezone)}</span>
                <small>{clockLabel}</small>
              </div>
              <div className="bw-notification-wrap">
                <Button variant="ghost" size="icon" className="bw-icon-action" aria-label="Open notifications" onClick={() => setNotificationOpen((open) => !open)}>
                  <Bell />
                  {unreadNotifications.length > 0 && <span className="bw-bell-count">{unreadNotifications.length}</span>}
                </Button>
                {notificationOpen && (
                  <div className="bw-popover bw-notification-popover">
                    <div className="bw-popover-heading"><strong>Notifications</strong><Button variant="link" size="sm" onClick={markNotificationsRead}>Mark read</Button></div>
                    {unreadNotifications.length ? unreadNotifications.slice(0, 5).map((notification) => (
                      <div className="bw-notification-item" key={notification.id}><b>{notification.title}</b><span>{notification.detail}</span></div>
                    )) : <p className="bw-empty-note">No unread notifications for this role.</p>}
                  </div>
                )}
              </div>
              <Button variant="ghost" size="icon" className="bw-icon-action" aria-label={state.settings.darkMode ? "Switch to light theme" : "Switch to dark theme"} onClick={() => setSettings({ darkMode: !state.settings.darkMode })}>
                {state.settings.darkMode ? <Sun /> : <Moon />}
              </Button>
              <Button variant="ghost" className="bw-user-button" onClick={openLogin} aria-label="Open demo role picker">
                <span className="bw-avatar">{state.activeUser.slice(0, 1)}</span>
                <span className="bw-user-name">{state.activeUser}</span>
                <ChevronDown aria-hidden="true" />
              </Button>
              <Button variant="ghost" size="icon" className="bw-icon-action" aria-label="Sign out" title="Sign out" onClick={logout}>
                <LogOut />
              </Button>
            </div>
          </header>

          <main className="bw-main">
            {children}
          </main>
        </div>

        {canInject && (
          <Button className="bw-fault-launch" variant="brand" onClick={() => { setFaultPlantId(state.selectedPlantId); setFaultBoilerId(state.selectedPlantId === "aurangabad" ? "aur-b-002" : getBoilers(state.selectedPlantId)[0]?.id ?? "aur-b-002"); setFaultOpen(true); }}>
            <Wrench aria-hidden="true" /> Simulate fault
          </Button>
        )}

        {faultOpen && (
          <div className="bw-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setFaultOpen(false); }}>
            <section className="bw-modal bw-fault-modal" role="dialog" aria-modal="true" aria-labelledby="fault-dialog-title">
              <div className="bw-modal-top"><div><span className="bw-eyebrow">CONTROLLED DEMO</span><h2 id="fault-dialog-title">Inject a simulated fault</h2></div><Button variant="ghost" size="icon" aria-label="Close fault panel" onClick={() => setFaultOpen(false)}><X /></Button></div>
              <p className="bw-modal-intro">The selected boiler will update immediately and enter the alert escalation chain.</p>
              <form className="bw-form-grid" onSubmit={submitFault}>
                <label className="bw-field"><span>Plant</span><select className="bw-select" value={faultPlantId} onChange={(event) => { setFaultPlantId(event.target.value); setFaultBoilerId(getBoilers(event.target.value)[0]?.id ?? ""); }}>
                  {state.plants.map((plant) => <option value={plant.id} key={plant.id}>{plant.name}</option>)}
                </select></label>
                <label className="bw-field"><span>Boiler</span><select className="bw-select" value={faultBoilerId} onChange={(event) => setFaultBoilerId(event.target.value)}>
                  {faultsForPlant.map((boiler) => <option value={boiler.id} key={boiler.id}>{boiler.tag}</option>)}
                </select></label>
                <label className="bw-field"><span>Fault type</span><select className="bw-select" value={faultType} onChange={(event) => setFaultType(event.target.value as FaultType)}>
                  {faultTypes.map((type) => <option value={type} key={type}>{type}</option>)}
                </select></label>
                <label className="bw-field"><span>Severity</span><select className="bw-select" value={faultSeverity} onChange={(event) => setFaultSeverity(event.target.value as Severity)}>
                  <option value="Critical">Critical</option><option value="Warning">Warning</option>
                </select></label>
                <div className="bw-modal-actions"><Button variant="outline" type="button" onClick={() => setFaultOpen(false)}>Cancel</Button><Button variant="brand" type="submit"><CircleAlert /> Inject fault</Button></div>
              </form>
              {targetPlant && <p className="bw-footnote">This action changes only browser demo data.</p>}
            </section>
          </div>
        )}

        {loginOpen && (
          <div className="bw-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setLoginOpen(false); }}>
            <section className="bw-modal" role="dialog" aria-modal="true" aria-labelledby="login-dialog-title">
              <div className="bw-modal-top"><div><span className="bw-eyebrow">DEMO SESSION</span><h2 id="login-dialog-title">Choose a role</h2></div><Button variant="ghost" size="icon" aria-label="Close role picker" onClick={() => setLoginOpen(false)}><X /></Button></div>
              <p className="bw-modal-intro">Switch views instantly. This demo does not use a real password or account.</p>
              <form onSubmit={submitDemoLogin} className="bw-role-cards">
                {roleOptions.map((option) => (
                  <label className={`bw-role-card${roleDraft === option.role ? " is-selected" : ""}`} key={option.role}>
                    <input type="radio" name="demo-role" value={option.role} checked={roleDraft === option.role} onChange={() => setRoleDraft(option.role)} />
                    <span><b>{option.role}</b><small>{option.caption}</small></span>
                  </label>
                ))}
                {roleDraft === "Plant Manager" && <label className="bw-field"><span>Assigned plant</span><select className="bw-select" value={plantDraft} onChange={(event) => setPlantDraft(event.target.value)}>
                  {state.plants.map((plant) => <option key={plant.id} value={plant.id}>{plant.name}</option>)}
                </select></label>}
                <Button variant="brand" className="bw-full-button" type="submit">Continue as {roleDraft}</Button>
                <Button variant="outline" className="bw-full-button" type="button" onClick={() => { setLoginOpen(false); logout(); }}>
                  <LogOut className="h-4 w-4 mr-2" /> Sign out to Login Page
                </Button>
              </form>
            </section>
          </div>
        )}

        {toast && <div className="bw-toast" role="status"><Bell aria-hidden="true" /><span>{toast}</span><Button variant="ghost" size="icon" aria-label="Dismiss notification" onClick={() => setToast("")}><X /></Button></div>}
      </div>
    </BoilerwatchProvider>
  );
}