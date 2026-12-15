import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type FormEvent,
  type MouseEvent,
} from "react";
import ReactECharts from "echarts-for-react";
import type { EChartsOption } from "echarts";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  Download,
  FileSpreadsheet,
  Gauge,
  LayoutDashboard,
  LogOut,
  Maximize2,
  Moon,
  Search,
  Settings2,
  Sun,
  Table2,
  TrendingUp,
  Upload,
  X,
} from "lucide-react";
import * as XLSX from "xlsx";
import wordmark from "@/assets/goodyear-wordmark.png.asset.json";
import { Button } from "@/components/ui/button";
import {
  API_BASE,
  apiFetch,
  getStoredEmail,
  logout,
  plantCodeToId,
  resolveRoleAndPlant,
  useAuthSession,
} from "@/lib/apiClient";
import "./utility-app.css";

type AppPage = "overview" | "data" | "charts" | "alerts" | "settings" | "users" | "detail";
type MetricStatus = "met" | "amber" | "red" | "no_data";
type Role = "owner" | "plant_manager" | "supervisor" | "viewer";

interface Metric {
  key: string;
  name: string;
  unit: string;
  direction: "lower" | "higher";
  kind?: "ratio" | "sum";
  amber_limit_pct?: number;
  red_limit_pct?: number;
  owner_user_id?: string | null;
  email_recipients?: string[];
}

interface KpiRecord {
  id: string;
  plant_code: string;
  day: string;
  metric_key: string;
  name: string;
  unit: string;
  direction: "lower" | "higher";
  plan: number | null;
  actual: number | null;
  variance: number | null;
  variance_pct: number | null;
  status: MetricStatus;
  reason: string;
  is_demo: boolean;
  approved: boolean;
  unusual: boolean;
  production_mt?: number | null;
}

interface PlantSummary {
  code: string;
  name: string;
  today: string | null;
  met: number;
  missed: number;
  no_data: number;
}

interface DashboardData {
  month: string;
  selected_code: string;
  review_date: string;
  metrics: Metric[];
  records: KpiRecord[];
  plant_records: KpiRecord[];
  production: { plant_code: string; day: string; production_mt: number }[];
  plants: { id: string; code: string; name: string }[];
  plant_summaries: PlantSummary[];
  configs: Metric[];
  role: Role;
  user: { id: string; name: string; email: string };
  days_in_month: number;
  visible_codes: string[];
}

interface UtilityAlertRecord {
  id: string;
  plant_code: string;
  plant_name: string;
  metric_key: string;
  metric_name: string;
  start_date: string;
  last_red_date: string;
  severity: string;
  owner: string;
  reason: string;
  action: string;
  due_date: string | null;
  status: string;
  email_status: string;
}

interface KpiStats {
  today: KpiRecord | undefined;
  plan: number | null;
  actual: number | null;
  status: MetricStatus;
  variancePct: number | null;
  sparkline: number[];
  validDays: number;
}

const ROLE_NAMES: Record<Role, string> = {
  owner: "Owner",
  plant_manager: "Plant Manager",
  supervisor: "Supervisor",
  viewer: "Viewer",
};

const DAY_MS = 24 * 60 * 60 * 1000;
const EMPTY_RECORDS: KpiRecord[] = [];
const UTILITY_CODE_BY_PLANT_ID: Record<string, string> = {
  aurangabad: "AUR",
  ballabgarh: "BALL",
  qingdao: "GRT",
  kunshan: "CKT",
  pulandian: "PUL",
  thailand: "THAI",
  indonesia: "INDO",
};

function getDefaultUtilityPlantCode(): string {
  if (typeof window === "undefined") return "AP";
  const { role, plantId } = resolveRoleAndPlant(getStoredEmail());
  if (role === "Owner" || role === "Plant Manager") return "AP";
  return UTILITY_CODE_BY_PLANT_ID[plantId] ?? "AUR";
}

function monthDays(month: string) {
  const [yearPart, monthPart] = month.split("-");
  const year = Number(yearPart ?? 2026);
  const monthNumber = Number(monthPart ?? 12);
  return new Date(year, monthNumber, 0).getDate();
}

function displayNumber(value: number | null | undefined, digits = 1) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "No Data";
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(value);
}

function getStatus(
  metric: Metric,
  plan: number | null,
  actual: number | null,
): { status: MetricStatus; variancePct: number | null } {
  if (plan === null || actual === null) return { status: "no_data", variancePct: null };
  const adverse = metric.direction === "lower" ? actual - plan : plan - actual;
  const variancePct = plan === 0 ? null : (adverse / Math.abs(plan)) * 100;
  if (adverse <= 0) return { status: "met", variancePct };
  const redLimit = metric.red_limit_pct ?? 5;
  if (variancePct === null || variancePct > redLimit) return { status: "red", variancePct };
  return { status: "amber", variancePct };
}

function aggregateMetric(records: KpiRecord[], field: "plan" | "actual", metric: Metric) {
  const valid = records.filter((record) => record[field] !== null);
  if (!valid.length) return null;
  if (metric.kind !== "ratio") {
    return valid.reduce((total, record) => total + (record[field] ?? 0), 0);
  }
  const weighted = valid.filter((record) => record.production_mt && record.production_mt > 0);
  const denominator = weighted.reduce((total, record) => total + (record.production_mt ?? 0), 0);
  if (!denominator) return null;
  return (
    weighted.reduce(
      (total, record) => total + (record[field] ?? 0) * (record.production_mt ?? 0),
      0,
    ) / denominator
  );
}

function getStats(metric: Metric, records: KpiRecord[], reviewDate: string): KpiStats {
  const metricRecords = records
    .filter((record) => record.metric_key === metric.key && record.day <= reviewDate)
    .sort((left, right) => left.day.localeCompare(right.day));
  const today = metricRecords.find((record) => record.day === reviewDate);
  const valid = metricRecords.filter((record) => record.plan !== null && record.actual !== null);
  const plan = aggregateMetric(valid, "plan", metric);
  const actual = aggregateMetric(valid, "actual", metric);
  const { status, variancePct } = getStatus(metric, plan, actual);
  return {
    today,
    plan,
    actual,
    status,
    variancePct,
    sparkline: metricRecords
      .map((record) => record.actual)
      .filter((value): value is number => value !== null),
    validDays: valid.length,
  };
}

function Sparkline({ values, status }: { values: number[]; status: MetricStatus }) {
  if (values.length < 2) {
    return <div className="u-spark-empty" aria-label="Not enough trend data" />;
  }
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const span = maximum - minimum || 1;
  const path = values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * 100;
      const y = 28 - ((value - minimum) / span) * 24;
      return `${index === 0 ? "M" : "L"}${x},${y}`;
    })
    .join(" ");
  const stroke = status === "red" ? "#d84242" : status === "amber" ? "#e5a317" : "#12845f";
  return (
    <svg className="u-sparkline" viewBox="0 0 100 32" role="img" aria-label="Month-to-date trend">
      <path d={path} fill="none" stroke={stroke} strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

interface UtilityUser {
  id: string;
  name: string;
  email: string;
  role: Role | "operator";
  is_active: boolean;
}

function UsersPage({
  plants,
  notify,
}: {
  plants: DashboardData["plants"];
  notify: (message: string) => void;
}) {
  const [users, setUsers] = useState<UtilityUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const [plantId, setPlantId] = useState(plants[0]?.id ?? "");
  const [error, setError] = useState("");

  const loadUsers = useCallback(() => {
    setLoadingUsers(true);
    apiFetch<UtilityUser[]>("/users")
      .then(setUsers)
      .catch((loadError: unknown) =>
        setError(loadError instanceof Error ? loadError.message : "Unable to load users."),
      )
      .finally(() => setLoadingUsers(false));
  }, []);
  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const createUser = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    try {
      await apiFetch("/users", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim().toLowerCase(),
          password,
          role,
          plant_ids: role === "owner" ? [] : plantId ? [plantId] : [],
        }),
      });
      setName("");
      setEmail("");
      setPassword("");
      notify("Account created.");
      loadUsers();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Unable to create account.");
    }
  };

  return (
    <div className="u-content">
      <div className="u-page-heading">
        <div>
          <p className="u-eyebrow">OWNER CONTROLS</p>
          <h1>User management</h1>
          <p>Create accounts and assign role-based plant access.</p>
        </div>
      </div>
      <section className="u-user-create-card">
        <h2>Create a user</h2>
        <form className="u-user-create-form" onSubmit={createUser}>
          <label>
            <span>Full name</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              minLength={2}
            />
          </label>
          <label>
            <span>Work email</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label>
            <span>Temporary password</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              minLength={8}
              autoComplete="new-password"
            />
          </label>
          <label>
            <span>Role</span>
            <select value={role} onChange={(event) => setRole(event.target.value as Role)}>
              <option value="viewer">Viewer</option>
              <option value="supervisor">Supervisor</option>
              <option value="plant_manager">Plant Manager</option>
              <option value="owner">Owner</option>
            </select>
          </label>
          {role !== "owner" && (
            <label>
              <span>Assigned plant</span>
              <select value={plantId} onChange={(event) => setPlantId(event.target.value)} required>
                {plants.map((plant) => (
                  <option value={plant.id} key={plant.id}>
                    {plant.name} ({plant.code})
                  </option>
                ))}
              </select>
            </label>
          )}
          <Button type="submit" className="u-login-submit">
            Create account
          </Button>
        </form>
        {error && (
          <p className="u-form-error" role="alert">
            {error}
          </p>
        )}
      </section>
      <section className="u-users-list-card">
        <div className="u-section-heading">
          <div>
            <h2>Accounts</h2>
            <p>
              {users.length} account{users.length === 1 ? "" : "s"}
            </p>
          </div>
        </div>
        {loadingUsers ? (
          <div className="u-loading-panel">
            <span className="u-spinner" /> Loading accounts...
          </div>
        ) : (
          <div className="u-users-table-wrap">
            <table className="u-users-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Account</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td>{user.name}</td>
                    <td>{user.email}</td>
                    <td>
                      <span className="u-role-pill">
                        {ROLE_NAMES[user.role as Role] ?? "Supervisor"}
                      </span>
                    </td>
                    <td>{user.is_active ? "Active" : "Disabled"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function StatusBadge({ status }: { status: MetricStatus }) {
  const label = status === "met" ? "MET" : status === "no_data" ? "NO DATA" : "MISS";
  return <span className={`u-status u-status-${status}`}>{label}</span>;
}

function UtilityLogin() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const response = await fetch(`${API_BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(
          body?.error?.message ?? body?.detail ?? "Unable to sign in. Check your credentials.",
        );
      }
      const tokenData = await response.json();
      const profileResponse = await fetch(`${API_BASE}/auth/me`, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (!profileResponse.ok) throw new Error("Unable to load your account profile.");
      const profile = await profileResponse.json();
      const plantsResponse = await fetch(`${API_BASE}/plants`, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (!plantsResponse.ok) throw new Error("Unable to load your assigned plant.");
      const assignedPlants = (await plantsResponse.json()) as { code: string }[];
      localStorage.setItem("bw_token", tokenData.access_token);
      localStorage.setItem("bw_refresh_token", tokenData.refresh_token);
      localStorage.setItem("bw_email", profile.email);
      localStorage.setItem("bw_user_name", profile.name);
      localStorage.setItem("bw_user_role", profile.role);
      if (assignedPlants[0]) {
        localStorage.setItem("bw_user_plant", plantCodeToId(assignedPlants[0].code));
      }
      localStorage.setItem("bw_logged_in", "1");
      window.dispatchEvent(new Event("bw-auth-changed"));
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : "Unable to sign in.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="u-login-page">
      <div className="u-login-brand">
        <img src={wordmark.url} alt="Goodyear" />
        <span>ASIA PACIFIC · UTILITY OPERATIONS</span>
      </div>
      <section className="u-login-card">
        <div className="u-login-icon">
          <Activity size={21} />
        </div>
        <p className="u-eyebrow">DAILY PERFORMANCE CONTROL</p>
        <h1>Welcome back</h1>
        <p className="u-login-copy">Sign in to review utility performance across Asia Pacific.</p>
        <form className="u-login-form" onSubmit={submit}>
          <label>
            <span>Work email</span>
            <input
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@goodyear.com"
              required
            />
          </label>
          <label>
            <span>Password</span>
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter your password"
              required
            />
          </label>
          {error && (
            <div className="u-form-error" role="alert">
              {error}
            </div>
          )}
          <Button className="u-login-submit" type="submit" disabled={busy}>
            {busy ? "Signing in..." : "Sign in"}
          </Button>
          <p className="u-login-footnote">
            <CircleHelp size={14} /> Your access level comes from your account.
          </p>
        </form>
      </section>
      <p className="u-login-footer">SECURE UTILITY PERFORMANCE · DECEMBER 2026 ONWARD</p>
    </div>
  );
}

function ChartCard({
  title,
  subtitle,
  option,
  height = 300,
  onFullscreen,
}: {
  title: string;
  subtitle: string;
  option: EChartsOption;
  height?: number;
  onFullscreen: (title: string, option: EChartsOption) => void;
}) {
  const chartRef = (node: HTMLDivElement | null) => {
    if (!node) return;
    node.dataset["chartTitle"] = title;
  };
  const download = (event: MouseEvent<HTMLButtonElement>) => {
    const root = event.currentTarget.closest(".u-chart-card");
    const canvas = root?.querySelector("canvas");
    if (!canvas) return;
    const link = document.createElement("a");
    link.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  };
  return (
    <section className="u-chart-card">
      <div className="u-chart-heading">
        <div>
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>
        <div className="u-chart-actions">
          <button type="button" aria-label={`Download ${title} chart`} onClick={download}>
            <Download size={16} />
          </button>
          <button
            type="button"
            aria-label={`View ${title} full screen`}
            onClick={() => onFullscreen(title, option)}
          >
            <Maximize2 size={16} />
          </button>
        </div>
      </div>
      <div ref={chartRef}>
        <ReactECharts option={option} notMerge lazyUpdate style={{ height }} />
      </div>
    </section>
  );
}

function statusColor(status: MetricStatus) {
  if (status === "met") return "#16845e";
  if (status === "amber") return "#e5a317";
  if (status === "red") return "#d84242";
  return "#9ca7b5";
}

function MetricDetail({
  metric,
  records,
  selectedCode,
  reviewDate,
  onBack,
}: {
  metric: Metric;
  records: KpiRecord[];
  selectedCode: string;
  reviewDate: string;
  onBack: () => void;
}) {
  const stat = getStats(metric, records, reviewDate);
  const days = monthDays(reviewDate.slice(0, 7));
  const rows = records.filter(
    (record) => record.metric_key === metric.key && record.day <= reviewDate,
  );
  const x = Array.from({ length: Number(reviewDate.slice(8, 10)) }, (_, index) =>
    String(index + 1),
  );
  const planSeries = x.map(
    (day) => rows.find((record) => Number(record.day.slice(8, 10)) === Number(day))?.plan ?? null,
  );
  const actualSeries = x.map(
    (day) => rows.find((record) => Number(record.day.slice(8, 10)) === Number(day))?.actual ?? null,
  );
  const trendOption: EChartsOption = {
    color: ["#182f62", "#f0c600"],
    tooltip: {
      trigger: "axis",
      valueFormatter: (value) => `${displayNumber(Number(value), 2)} ${metric.unit}`,
    },
    legend: { top: 4, right: 12, textStyle: { color: "#7b8797" } },
    grid: { top: 44, right: 20, bottom: 30, left: 62 },
    xAxis: {
      type: "category",
      boundaryGap: false,
      data: x.map((day) => `${day} Dec`),
      axisLabel: { color: "#7b8797" },
    },
    yAxis: {
      type: "value",
      axisLabel: { color: "#7b8797" },
      splitLine: { lineStyle: { color: "#edf0f4" } },
    },
    series: [
      {
        name: "Plan",
        type: "line",
        data: planSeries,
        smooth: true,
        symbol: "none",
        lineStyle: { width: 2, type: "dashed" },
      },
      {
        name: "Actual",
        type: "line",
        data: actualSeries,
        smooth: true,
        symbol: "circle",
        symbolSize: 5,
        lineStyle: { width: 3 },
        areaStyle: { opacity: 0.14 },
      },
    ],
  };
  return (
    <div className="u-content">
      <button className="u-back-link" type="button" onClick={onBack}>
        <ArrowLeft size={16} /> Back to overview
      </button>
      <div className="u-page-heading">
        <div>
          <p className="u-eyebrow">{selectedCode} · DECEMBER KPI DETAIL</p>
          <h1>{metric.name}</h1>
          <p>
            {metric.unit} · {metric.direction === "lower" ? "Lower is better" : "Higher is better"}
          </p>
        </div>
        <StatusBadge status={stat.today?.status ?? "no_data"} />
      </div>
      <div className="u-detail-stats">
        <div>
          <span>Today actual</span>
          <strong>{displayNumber(stat.today?.actual, 2)}</strong>
          <small>
            Plan {displayNumber(stat.today?.plan, 2)} {metric.unit}
          </small>
        </div>
        <div>
          <span>Month-to-date actual</span>
          <strong>{displayNumber(stat.actual, 2)}</strong>
          <small>
            {stat.validDays} valid days · {metric.unit}
          </small>
        </div>
        <div>
          <span>MTD variance</span>
          <strong>
            {stat.variancePct === null
              ? "—"
              : `${stat.variancePct > 0 ? "+" : ""}${displayNumber(stat.variancePct, 1)}%`}
          </strong>
          <small>{metric.direction === "lower" ? "Actual vs plan" : "Plan shortfall"}</small>
        </div>
      </div>
      <ChartCard
        title="Daily plan vs actual"
        subtitle={`${metric.name} · ${days} days in month`}
        option={trendOption}
        height={390}
        onFullscreen={() => {}}
      />
      <div className="u-detail-note">
        <CircleHelp size={16} /> MTD ratios are production-weighted. Blank days remain “No Data” and
        are excluded from MTD.
      </div>
    </div>
  );
}

function createChartOptions(
  data: DashboardData,
  metric: Metric,
  records: KpiRecord[],
  alerts: UtilityAlertRecord[],
  reviewDate: string,
) {
  const selectedRecords = records.filter(
    (record) => record.metric_key === metric.key && record.day <= reviewDate,
  );
  const byDay = new Map(selectedRecords.map((record) => [Number(record.day.slice(8, 10)), record]));
  const dayNumbers = Array.from(
    { length: Number(reviewDate.slice(8, 10)) },
    (_, index) => index + 1,
  );
  const trendOption: EChartsOption = {
    color: ["#19346f", "#efc500"],
    tooltip: {
      trigger: "axis",
      valueFormatter: (value) => `${displayNumber(Number(value), 2)} ${metric.unit}`,
    },
    legend: { top: 5, right: 14, textStyle: { color: "#788596" } },
    grid: { top: 45, right: 22, bottom: 32, left: 66 },
    xAxis: {
      type: "category",
      boundaryGap: false,
      data: dayNumbers.map((day) => `${day}`),
      axisLabel: { color: "#788596" },
    },
    yAxis: {
      type: "value",
      axisLabel: { color: "#788596" },
      splitLine: { lineStyle: { color: "#edf0f4" } },
    },
    series: [
      {
        name: "Plan",
        type: "line",
        data: dayNumbers.map((day) => byDay.get(day)?.plan ?? null),
        smooth: true,
        symbol: "none",
        lineStyle: { type: "dashed", width: 2 },
      },
      {
        name: "Actual",
        type: "line",
        data: dayNumbers.map((day) => byDay.get(day)?.actual ?? null),
        smooth: true,
        symbol: "circle",
        symbolSize: 5,
        lineStyle: { width: 3 },
        areaStyle: { opacity: 0.16 },
      },
    ],
  };

  const plantSeries = data.plants
    .map((plant) => {
      const plantMetrics = records.filter(
        (record) =>
          record.plant_code === plant.code &&
          record.metric_key === metric.key &&
          record.day <= reviewDate,
      );
      return {
        code: plant.code,
        actual: aggregateMetric(plantMetrics, "actual", metric),
        plan: aggregateMetric(plantMetrics, "plan", metric),
      };
    })
    .filter((plant) => plant.actual !== null || plant.plan !== null);
  const comparisonOption: EChartsOption = {
    color: ["#1c3974", "#eac900"],
    tooltip: { trigger: "axis" },
    legend: { top: 2, right: 10, textStyle: { color: "#788596" } },
    grid: { top: 42, right: 18, bottom: 38, left: 60 },
    xAxis: {
      type: "category",
      data: plantSeries.map((plant) => plant.code),
      axisLabel: { color: "#788596" },
    },
    yAxis: {
      type: "value",
      axisLabel: { color: "#788596" },
      splitLine: { lineStyle: { color: "#edf0f4" } },
    },
    series: [
      {
        name: "Plan",
        type: "bar",
        data: plantSeries.map((plant) => plant.plan),
        barMaxWidth: 18,
        itemStyle: { borderRadius: [4, 4, 0, 0] },
      },
      {
        name: "Actual",
        type: "bar",
        data: plantSeries.map((plant) => plant.actual),
        barMaxWidth: 18,
        itemStyle: { borderRadius: [4, 4, 0, 0] },
      },
    ],
  };

  const plantLabels = data.plants.map((plant) => plant.code);
  const heatmapData: (number | string)[][] = [];
  for (const [plantIndex, plant] of data.plants.entries()) {
    for (let day = 1; day <= Number(reviewDate.slice(8, 10)); day += 1) {
      const record = records.find(
        (item) =>
          item.plant_code === plant.code &&
          item.metric_key === metric.key &&
          Number(item.day.slice(8, 10)) === day,
      );
      const value =
        record?.status === "met"
          ? 0
          : record?.status === "amber"
            ? 1
            : record?.status === "red"
              ? 2
              : 3;
      heatmapData.push([day - 1, plantIndex, value]);
    }
  }
  const heatmapOption: EChartsOption = {
    tooltip: {
      position: "top",
      formatter: (params) => {
        const item = Array.isArray(params) ? params[0] : params;
        if (!item || !Array.isArray(item.value)) return "";
        const dayIndex = Number(item.value[0] ?? 0);
        const plantIndex = Number(item.value[1] ?? 0);
        const statusIndex = Number(item.value[2] ?? 3);
        const plant = plantLabels[plantIndex] ?? "Plant";
        const status = ["Met", "Amber miss", "Red miss", "No data"][statusIndex] ?? "No data";
        return `${plant} · Day ${dayIndex + 1}<br/>${status}`;
      },
    },
    grid: { top: 10, right: 14, bottom: 50, left: 58 },
    xAxis: {
      type: "category",
      data: dayNumbers.map((day) => `${day}`),
      splitArea: { show: true },
      axisLabel: { color: "#788596" },
    },
    yAxis: {
      type: "category",
      data: plantLabels,
      splitArea: { show: true },
      axisLabel: { color: "#788596" },
    },
    visualMap: {
      min: 0,
      max: 3,
      show: true,
      orient: "horizontal",
      left: "center",
      bottom: 0,
      pieces: [
        { value: 0, color: "#31a77d" },
        { value: 1, color: "#f0b832" },
        { value: 2, color: "#e15a52" },
        { value: 3, color: "#e9edf2" },
      ],
      textStyle: { color: "#788596" },
    },
    series: [
      {
        name: metric.name,
        type: "heatmap",
        data: heatmapData,
        label: { show: false },
        emphasis: { itemStyle: { shadowBlur: 9, shadowColor: "rgba(0,0,0,.22)" } },
      },
    ],
  };

  const mtdStat = getStats(metric, selectedRecords, reviewDate);
  const gaugeHasData =
    mtdStat.plan !== null &&
    mtdStat.actual !== null &&
    !(metric.direction === "higher" && mtdStat.plan === 0);
  const achievement = !gaugeHasData
    ? 0
    : metric.direction === "lower"
      ? mtdStat.actual === 0
        ? 120
        : Math.min(120, (mtdStat.plan! / mtdStat.actual!) * 100)
      : Math.min(120, (mtdStat.actual! / mtdStat.plan!) * 100);
  const gaugeOption: EChartsOption = {
    series: [
      {
        type: "gauge",
        startAngle: 210,
        endAngle: -30,
        min: 0,
        max: 120,
        progress: { show: true, width: 13, itemStyle: { color: statusColor(mtdStat.status) } },
        axisLine: {
          lineStyle: {
            width: 13,
            color: [
              [0.8, "#e5ebf1"],
              [1, "#f2f4f7"],
            ],
          },
        },
        pointer: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { show: false },
        detail: {
          valueAnimation: true,
          formatter: !gaugeHasData ? "No Data" : "{value}%",
          color: "#182b53",
          fontSize: 24,
          offsetCenter: [0, "4%"],
        },
        data: [{ value: Number(achievement.toFixed(1)), name: "MTD" }],
        title: { offsetCenter: [0, "48%"], color: "#7b8797", fontSize: 12 },
      },
    ],
  };

  const contribution = data.plants.map((plant) => {
    const plantRows = records.filter(
      (record) =>
        record.plant_code === plant.code &&
        record.metric_key === metric.key &&
        record.day <= reviewDate,
    );
    const plan = aggregateMetric(plantRows, "plan", metric);
    const actual = aggregateMetric(plantRows, "actual", metric);
    const adverse =
      plan === null || actual === null
        ? 0
        : metric.direction === "lower"
          ? actual - plan
          : plan - actual;
    const plantProduction = plantRows.reduce(
      (total, record) => total + (record.production_mt ?? 0),
      0,
    );
    const totalProduction = records
      .filter((record) => record.metric_key === metric.key && record.day <= reviewDate)
      .reduce((total, record) => total + (record.production_mt ?? 0), 0);
    const miss =
      metric.kind === "ratio"
        ? totalProduction > 0
          ? (adverse * plantProduction) / totalProduction
          : 0
        : adverse;
    return { code: plant.code, miss };
  });
  const waterfallOption: EChartsOption = {
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    grid: { top: 16, right: 18, bottom: 38, left: 58 },
    xAxis: {
      type: "category",
      data: contribution.map((item) => item.code),
      axisLabel: { color: "#788596" },
    },
    yAxis: {
      type: "value",
      axisLabel: { color: "#788596" },
      splitLine: { lineStyle: { color: "#edf0f4" } },
    },
    series: [
      {
        name: "Base",
        type: "bar",
        stack: "total",
        itemStyle: { borderColor: "transparent", color: "transparent" },
        emphasis: { itemStyle: { borderColor: "transparent", color: "transparent" } },
        data: contribution.map((item) => (item.miss < 0 ? item.miss : 0)),
      },
      {
        name: "Gap contribution",
        type: "bar",
        stack: "total",
        data: contribution.map((item) => Math.abs(item.miss)),
        itemStyle: { color: "#e9b900", borderRadius: [4, 4, 0, 0] },
      },
    ],
  };

  const causeCounts = new Map<string, number>();
  for (const alert of alerts) {
    if (alert.metric_key === "utility_downtime_min" || alert.metric_key === "leaks_count") {
      const cause = alert.reason.trim() || "Unclassified";
      causeCounts.set(cause, (causeCounts.get(cause) ?? 0) + 1);
    }
  }
  const causeRows = [...causeCounts.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 8);
  let running = 0;
  const totalCauses = causeRows.reduce((total, [, count]) => total + count, 0) || 1;
  const paretoOption: EChartsOption = {
    tooltip: { trigger: "axis" },
    legend: { top: 2, right: 10, textStyle: { color: "#788596" } },
    grid: { top: 42, right: 48, bottom: 56, left: 52 },
    xAxis: {
      type: "category",
      data: causeRows.length ? causeRows.map(([cause]) => cause) : ["No classified causes"],
      axisLabel: { rotate: 20, color: "#788596", interval: 0 },
    },
    yAxis: [
      { type: "value", name: "Alerts", axisLabel: { color: "#788596" } },
      {
        type: "value",
        name: "Cumulative %",
        max: 100,
        axisLabel: { formatter: "{value}%", color: "#788596" },
      },
    ],
    series: [
      {
        name: "Downtime / leak alerts",
        type: "bar",
        data: causeRows.map(([, count]) => count),
        itemStyle: { color: "#19346f", borderRadius: [4, 4, 0, 0] },
      },
      {
        name: "Cumulative",
        type: "line",
        yAxisIndex: 1,
        data: causeRows.map(([, count]) => {
          running += count;
          return Math.round((running / totalCauses) * 100);
        }),
        smooth: true,
        lineStyle: { color: "#e9b900", width: 3 },
        itemStyle: { color: "#e9b900" },
      },
    ],
    ...(causeRows.length
      ? {}
      : {
          graphic: [
            {
              type: "text" as const,
              left: "center",
              top: "48%",
              style: {
                text: "Add root causes to alerts to build this Pareto",
                fill: "#8290a1",
                fontSize: 13,
              },
            },
          ],
        }),
  };

  return {
    trendOption,
    comparisonOption,
    heatmapOption,
    gaugeOption,
    waterfallOption,
    paretoOption,
  };
}

export function UtilityApp() {
  const { hydrated, loggedIn } = useAuthSession();
  const [page, setPage] = useState<AppPage>("overview");
  const [month, setMonth] = useState("2026-12");
  const [plantCode, setPlantCode] = useState("AP");
  const [reviewDate, setReviewDate] = useState("2026-12-13");
  const [data, setData] = useState<DashboardData | null>(null);
  const [alerts, setAlerts] = useState<UtilityAlertRecord[]>([]);
  const [selectedMetric, setSelectedMetric] = useState<Metric | null>(null);
  const [activeFilter, setActiveFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [darkMode, setDarkMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [fullscreen, setFullscreen] = useState<{ title: string; option: EChartsOption } | null>(
    null,
  );

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    return () => document.documentElement.classList.remove("dark");
  }, [darkMode]);

  useEffect(() => {
    if (!hydrated || !loggedIn) return;
    let active = true;
    const requestPlantCode = plantCode === "AP" ? getDefaultUtilityPlantCode() : plantCode;
    if (requestPlantCode !== plantCode) setPlantCode(requestPlantCode);
    setLoading(true);
    setError("");
    Promise.all([
      apiFetch<DashboardData>(
        `/utility/dashboard?month=${encodeURIComponent(month)}&plant_code=${encodeURIComponent(requestPlantCode)}`,
      ),
      apiFetch<UtilityAlertRecord[]>("/utility/alerts"),
    ])
      .then(([dashboard, alertRows]) => {
        if (!active) return;
        const configuredMetrics = dashboard.metrics.map((metric) => ({
          ...metric,
          ...dashboard.configs.find((config) => config.key === metric.key),
        }));
        setData({ ...dashboard, metrics: configuredMetrics });
        setAlerts(alertRows);
        setReviewDate((current) => (current.startsWith(month) ? current : dashboard.review_date));
      })
      .catch((loadError: unknown) => {
        if (active)
          setError(loadError instanceof Error ? loadError.message : "Unable to load utility data.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [hydrated, loggedIn, month, plantCode, refresh]);

  const displayRecords = data?.records ?? EMPTY_RECORDS;
  const allPlantsRecords = data?.plant_records ?? EMPTY_RECORDS;
  const statsByMetric = useMemo(() => {
    const entries = (data?.metrics ?? []).map(
      (metric) => [metric.key, getStats(metric, displayRecords, reviewDate)] as const,
    );
    return new Map(entries);
  }, [data?.metrics, displayRecords, reviewDate]);
  const latestDay = useMemo(() => {
    const days = displayRecords
      .map((record) => record.day)
      .filter((day) => day <= `${month}-${String(monthDays(month)).padStart(2, "0")}`);
    return days.sort().at(-1) ?? reviewDate;
  }, [displayRecords, month, reviewDate]);

  if (!hydrated) {
    return (
      <div className="u-loading-screen">
        <span className="u-spinner" /> Loading secure session...
      </div>
    );
  }
  if (!loggedIn) return <UtilityLogin />;

  const storedRole = resolveRoleAndPlant(getStoredEmail()).role;
  const role =
    data?.role ??
    (storedRole === "Owner"
      ? "owner"
      : storedRole === "Plant Manager"
        ? "plant_manager"
        : storedRole === "Supervisor"
          ? "supervisor"
          : "viewer");
  const canViewAP = role === "owner" || role === "plant_manager";
  const canEdit = role === "owner" || role === "supervisor";
  const canApprove = role === "owner" || role === "plant_manager";
  const isOwner = role === "owner";

  const notify = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 3800);
  };

  const setRecord = async (
    record: KpiRecord,
    changes: Partial<Pick<KpiRecord, "plan" | "actual" | "reason">>,
  ) => {
    if (!canEdit) return;
    const body = {
      plant_code: record.plant_code,
      day: record.day,
      metric_key: record.metric_key,
      plan: changes.plan !== undefined ? changes.plan : record.plan,
      actual: changes.actual !== undefined ? changes.actual : record.actual,
      reason: changes.reason !== undefined ? changes.reason : record.reason,
    };
    try {
      await apiFetch("/utility/records", { method: "PUT", body: JSON.stringify(body) });
      notify("Daily KPI saved.");
      setRefresh((value) => value + 1);
    } catch (saveError) {
      notify(saveError instanceof Error ? saveError.message : "Unable to save daily KPI.");
    }
  };

  const setProduction = async (record: {
    plant_code: string;
    day: string;
    production_mt: number;
  }) => {
    try {
      await apiFetch("/utility/production", { method: "PUT", body: JSON.stringify(record) });
      notify("Daily production saved.");
      setRefresh((value) => value + 1);
    } catch (saveError) {
      notify(saveError instanceof Error ? saveError.message : "Unable to save daily production.");
    }
  };

  const approveRecord = async (record: KpiRecord) => {
    try {
      await apiFetch(`/utility/records/${record.id}/approve`, { method: "POST" });
      notify("Data approved.");
      setRefresh((value) => value + 1);
    } catch (approveError) {
      notify(approveError instanceof Error ? approveError.message : "Unable to approve data.");
    }
  };

  const changeAlert = async (
    alert: UtilityAlertRecord,
    patch: { reason?: string; action?: string; status?: string },
  ) => {
    try {
      await apiFetch(`/utility/alerts/${alert.id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      notify("Alert updated.");
      setRefresh((value) => value + 1);
    } catch (alertError) {
      notify(alertError instanceof Error ? alertError.message : "Unable to update alert.");
    }
  };

  const updateConfig = async (config: Metric, amber: number, red: number, recipients: string[]) => {
    try {
      await apiFetch("/utility/config", {
        method: "PUT",
        body: JSON.stringify({
          metric_key: config.key,
          amber_limit_pct: amber,
          red_limit_pct: red,
          owner_user_id: config.owner_user_id ?? null,
          email_recipients: recipients,
        }),
      });
      notify(`${config.name} alert limits saved.`);
      setRefresh((value) => value + 1);
    } catch (configError) {
      notify(configError instanceof Error ? configError.message : "Unable to update KPI settings.");
    }
  };

  const openDetail = (metric: Metric) => {
    setSelectedMetric(metric);
    setPage("detail");
  };

  const choosePage = (nextPage: AppPage) => {
    setPage(nextPage);
    setSelectedMetric(null);
  };

  return (
    <div className={`u-app${darkMode ? " u-dark" : ""}`}>
      <aside className="u-sidebar">
        <div className="u-brand">
          <img src={wordmark.url} alt="Goodyear" />
          <span>ASIA PACIFIC</span>
        </div>
        <div className="u-sidebar-title">UTILITY DAILY KPIs</div>
        <nav className="u-nav" aria-label="Main navigation">
          <button
            className={page === "overview" || page === "detail" ? "is-active" : ""}
            onClick={() => choosePage("overview")}
          >
            <LayoutDashboard size={18} />
            <span>Overview</span>
          </button>
          <button className={page === "data" ? "is-active" : ""} onClick={() => choosePage("data")}>
            <Table2 size={18} />
            <span>Daily data</span>
          </button>
          <button
            className={page === "charts" ? "is-active" : ""}
            onClick={() => choosePage("charts")}
          >
            <TrendingUp size={18} />
            <span>Insights</span>
          </button>
          <button
            className={page === "alerts" ? "is-active" : ""}
            onClick={() => choosePage("alerts")}
          >
            <Bell size={18} />
            <span>Alerts & actions</span>
            {alerts.length > 0 && <b>{alerts.length}</b>}
          </button>
          {isOwner && (
            <button
              className={page === "settings" ? "is-active" : ""}
              onClick={() => choosePage("settings")}
            >
              <Settings2 size={18} />
              <span>Targets & limits</span>
            </button>
          )}
          {isOwner && (
            <button
              className={page === "users" ? "is-active" : ""}
              onClick={() => choosePage("users")}
            >
              <Activity size={18} />
              <span>Users</span>
            </button>
          )}
        </nav>
        <div className="u-sidebar-bottom">
          <div className="u-sidebar-status">
            <span /> SYSTEM OPERATIONAL
          </div>
          <div>DECEMBER 2026 · AP REGION</div>
        </div>
      </aside>

      <main className="u-workspace">
        <header className="u-topbar">
          <div className="u-mobile-brand">
            <img src={wordmark.url} alt="Goodyear" />
            <span>UTILITY AP</span>
          </div>
          <div className="u-topbar-context">
            <span className="u-context-dot" /> DAILY UTILITY CONTROL
          </div>
          <div className="u-topbar-actions">
            <label className="u-select-field">
              <span>Plant</span>
              <select
                value={plantCode}
                onChange={(event) => setPlantCode(event.target.value)}
                aria-label="Select plant"
              >
                {canViewAP && <option value="AP">Asia Pacific total</option>}
                {(data?.plants ?? []).map((plant) => (
                  <option value={plant.code} key={plant.code}>
                    {plant.name} ({plant.code})
                  </option>
                ))}
              </select>
              <ChevronDown size={14} />
            </label>
            <label className="u-month-field">
              <span>Month</span>
              <input
                type="month"
                min="2026-12"
                value={month}
                onChange={(event) => {
                  setMonth(event.target.value || "2026-12");
                  setReviewDate(`${event.target.value || "2026-12"}-13`);
                }}
                aria-label="Select month"
              />
            </label>
            <label className="u-date-field">
              <span>Review date</span>
              <input
                type="date"
                min={`${month}-01`}
                max={`${month}-${String(monthDays(month)).padStart(2, "0")}`}
                value={reviewDate}
                onChange={(event) => setReviewDate(event.target.value)}
                aria-label="Review date"
              />
            </label>
            <Button
              className="u-latest-button"
              variant="outline"
              onClick={() => setReviewDate(latestDay)}
            >
              Latest
            </Button>
            <button
              type="button"
              className="u-icon-button u-alert-button"
              onClick={() => choosePage("alerts")}
              aria-label={`${alerts.length} open alerts`}
            >
              <Bell size={18} />
              {alerts.length > 0 && <i>{alerts.length}</i>}
            </button>
            <button
              type="button"
              className="u-icon-button"
              onClick={() => setDarkMode((value) => !value)}
              aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
            >
              {darkMode ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <div className="u-user-chip">
              <span>{data?.user.name.slice(0, 1).toUpperCase() ?? "U"}</span>
              <div>
                <b>{data?.user.name ?? "Loading profile"}</b>
                <small>{ROLE_NAMES[role]}</small>
              </div>
              <ChevronDown size={15} />
            </div>
            <button type="button" className="u-icon-button" onClick={logout} aria-label="Sign out">
              <LogOut size={18} />
            </button>
          </div>
        </header>

        <section className="u-main-content">
          {error ? (
            <div className="u-error-panel">
              <AlertTriangle size={25} />
              <div>
                <h2>Utility data is unavailable</h2>
                <p>{error}</p>
                <Button variant="outline" onClick={() => setRefresh((value) => value + 1)}>
                  Try again
                </Button>
              </div>
            </div>
          ) : loading && !data ? (
            <div className="u-loading-panel">
              <span className="u-spinner" /> Loading daily utility data...
            </div>
          ) : data ? (
            <>
              {data.records.some((record) => record.is_demo) && (
                <div className="u-demo-banner">
                  <Activity size={15} /> DEMO DATA · Example values are simulated and must not be
                  used as operational results.
                </div>
              )}
              {page === "overview" && (
                <OverviewPage
                  data={data}
                  records={displayRecords}
                  statsByMetric={statsByMetric}
                  reviewDate={reviewDate}
                  filter={activeFilter}
                  setFilter={setActiveFilter}
                  search={search}
                  setSearch={setSearch}
                  onOpenMetric={openDetail}
                  onPage={choosePage}
                />
              )}
              {page === "detail" && selectedMetric && (
                <MetricDetail
                  metric={selectedMetric}
                  records={displayRecords}
                  selectedCode={plantCode}
                  reviewDate={reviewDate}
                  onBack={() => choosePage("overview")}
                />
              )}
              {page === "data" && (
                <DataPage
                  data={data}
                  records={allPlantsRecords}
                  production={data.production}
                  selectedCode={plantCode}
                  month={month}
                  reviewDate={reviewDate}
                  canEdit={canEdit}
                  canApprove={canApprove}
                  onSave={setRecord}
                  onApprove={approveRecord}
                  onSaveProduction={setProduction}
                  notify={notify}
                  onRefresh={() => setRefresh((value) => value + 1)}
                />
              )}
              {page === "charts" && (
                <ChartsPage
                  data={data}
                  metric={
                    data.metrics.find((metric) => metric.key === "energy_btu_lb") ?? {
                      key: "energy_btu_lb",
                      name: "Energy",
                      unit: "BTU/lb",
                      direction: "lower",
                      kind: "ratio",
                    }
                  }
                  records={allPlantsRecords}
                  alerts={alerts}
                  reviewDate={reviewDate}
                  onFullscreen={(title, option) => setFullscreen({ title, option })}
                />
              )}
              {page === "alerts" && (
                <AlertsPage alerts={alerts} role={role} onUpdate={changeAlert} />
              )}
              {page === "settings" && isOwner && (
                <SettingsPage configs={data.configs} onSave={updateConfig} />
              )}
              {page === "settings" && !isOwner && (
                <div className="u-no-access">
                  Only an Owner can change KPI targets and alert limits.
                </div>
              )}
              {page === "users" && isOwner && <UsersPage plants={data.plants} notify={notify} />}
            </>
          ) : null}
        </section>
      </main>
      {notice && (
        <div className="u-toast" role="status">
          <CheckCircle2 size={17} />
          {notice}
          <button onClick={() => setNotice("")} aria-label="Dismiss message">
            <X size={15} />
          </button>
        </div>
      )}
      {fullscreen && (
        <div
          className="u-fullscreen-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setFullscreen(null);
          }}
        >
          <section
            className="u-fullscreen-chart"
            role="dialog"
            aria-modal="true"
            aria-label={`${fullscreen.title} full-screen chart`}
          >
            <div className="u-chart-heading">
              <div>
                <p className="u-eyebrow">FULL-SCREEN VIEW</p>
                <h3>{fullscreen.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setFullscreen(null)}
                aria-label="Close full-screen chart"
              >
                <X />
              </button>
            </div>
            <ReactECharts
              option={fullscreen.option}
              notMerge
              lazyUpdate
              style={{ height: "calc(100% - 65px)" }}
            />
          </section>
        </div>
      )}
    </div>
  );
}

function OverviewPage({
  data,
  records,
  statsByMetric,
  reviewDate,
  filter,
  setFilter,
  search,
  setSearch,
  onOpenMetric,
  onPage,
}: {
  data: DashboardData;
  records: KpiRecord[];
  statsByMetric: Map<string, KpiStats>;
  reviewDate: string;
  filter: string;
  setFilter: (filter: string) => void;
  search: string;
  setSearch: (value: string) => void;
  onOpenMetric: (metric: Metric) => void;
  onPage: (page: AppPage) => void;
}) {
  const plants = data.plant_summaries;
  const filteredMetrics = data.metrics.filter((metric) => {
    const stats = statsByMetric.get(metric.key);
    const todayStatus = stats?.today?.status ?? "no_data";
    if (!metric.name.toLowerCase().includes(search.toLowerCase())) return false;
    if (filter === "daily" && todayStatus !== "amber" && todayStatus !== "red") return false;
    if (filter === "mtd" && stats?.status !== "amber" && stats?.status !== "red") return false;
    if (filter === "met" && todayStatus !== "met") return false;
    return true;
  });
  const metToday = data.metrics.filter(
    (metric) => statsByMetric.get(metric.key)?.today?.status === "met",
  ).length;
  const missedToday = data.metrics.filter((metric) => {
    const status = statsByMetric.get(metric.key)?.today?.status;
    return status === "amber" || status === "red";
  }).length;
  const noDataToday = data.metrics.length - metToday - missedToday;
  const filters: { value: string; label: string }[] = [
    { value: "all", label: "All" },
    { value: "daily", label: "Daily misses" },
    { value: "mtd", label: "MTD misses" },
    { value: "met", label: "Met" },
  ];

  return (
    <div className="u-content">
      <div className="u-page-heading">
        <div>
          <p className="u-eyebrow">AP REGION · DAILY UTILITY CONTROL</p>
          <h1>
            {data.selected_code === "AP"
              ? "Utility performance"
              : (data.plants.find((plant) => plant.code === data.selected_code)?.name ??
                "Plant performance")}
          </h1>
          <p>
            Plan vs actual ·{" "}
            {new Date(`${reviewDate}T00:00:00`).toLocaleDateString("en-GB", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </p>
        </div>
        <div className="u-heading-actions">
          <span className="u-live-label">
            <span /> Live data
          </span>
          <button className="u-secondary-button" type="button" onClick={() => onPage("data")}>
            <FileSpreadsheet size={16} /> Enter daily data
          </button>
        </div>
      </div>
      <div className="u-overview-band">
        <div className="u-overview-total">
          <div className="u-band-icon">
            <Gauge size={19} />
          </div>
          <div>
            <span>KPIs reviewed</span>
            <strong>
              {metToday + missedToday}
              <small> / {data.metrics.length}</small>
            </strong>
          </div>
        </div>
        <div className="u-band-divider" />
        <div className="u-band-stat">
          <span className="u-band-dot u-dot-green" /> <b>{metToday}</b>
          <span>Met plan</span>
        </div>
        <div className="u-band-stat">
          <span className="u-band-dot u-dot-amber" /> <b>{missedToday}</b>
          <span>Missed plan</span>
        </div>
        <div className="u-band-stat">
          <span className="u-band-dot u-dot-grey" /> <b>{noDataToday}</b>
          <span>No data</span>
        </div>
        <div className="u-band-caption">
          <span>{data.selected_code}</span>
          <small>PLANT / REGION</small>
        </div>
      </div>
      <div className="u-section-heading">
        <div>
          <h2>Plant status</h2>
          <p>Daily KPIs met and missed by site</p>
        </div>
        <button type="button" className="u-text-link" onClick={() => onPage("charts")}>
          View insights <ArrowUpRight size={15} />
        </button>
      </div>
      <div className="u-plant-cards">
        {plants.length ? (
          plants.map((plant) => (
            <div
              className={`u-plant-card${plant.code === data.selected_code ? " is-selected" : ""}`}
              key={plant.code}
            >
              <div className="u-plant-card-top">
                <span className="u-plant-code">{plant.code}</span>
                <span className="u-plant-live">
                  <span />
                </span>
              </div>
              <b>{plant.name}</b>
              <div className="u-plant-card-stats">
                <span>
                  <i className="u-dot-green" />
                  {plant.met} met
                </span>
                <span>
                  <i className="u-dot-amber" />
                  {plant.missed} missed
                </span>
              </div>
              <small>{plant.no_data} no data</small>
            </div>
          ))
        ) : (
          <div className="u-no-data">No plant data available for this account.</div>
        )}
      </div>
      <div className="u-section-heading u-kpi-heading">
        <div>
          <h2>Daily KPI performance</h2>
          <p>Today’s actual, plan, variance and month-to-date trend</p>
        </div>
        <button type="button" className="u-text-link" onClick={() => onPage("data")}>
          Open data table <ArrowUpRight size={15} />
        </button>
      </div>
      <div className="u-metric-toolbar">
        <div className="u-filter-tabs">
          {filters.map(({ value, label }) => (
            <button
              type="button"
              key={value}
              className={filter === value ? "is-active" : ""}
              onClick={() => setFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="u-search">
          <Search size={16} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search KPI"
          />
        </label>
      </div>
      <div className="u-metric-grid">
        {filteredMetrics.map((metric, index) => {
          const stats = statsByMetric.get(metric.key);
          const today = stats?.today;
          const status = today?.status ?? "no_data";
          const arrow =
            status === "met" ? <ArrowDownRight size={14} /> : <ArrowUpRight size={14} />;
          return (
            <button
              className={`u-metric-card u-card-${status}`}
              key={metric.key}
              onClick={() => onOpenMetric(metric)}
            >
              <div className="u-metric-card-head">
                <span className="u-metric-icon">{String(index + 1).padStart(2, "0")}</span>
                <StatusBadge status={status} />
              </div>
              <h3>{metric.name}</h3>
              <div className="u-metric-value">
                {displayNumber(today?.actual, 2)}
                <small> {metric.unit}</small>
              </div>
              <div className="u-metric-plan">
                <span>Plan</span>
                <b>
                  {displayNumber(today?.plan, 2)} {metric.unit}
                </b>
              </div>
              <div className="u-metric-card-foot">
                <span className={`u-variance u-variance-${status}`}>
                  {arrow}
                  {today?.variance_pct === null || today?.variance_pct === undefined
                    ? "—"
                    : `${Math.abs(today.variance_pct).toFixed(1)}%`}
                </span>
                <Sparkline values={stats?.sparkline ?? []} status={stats?.status ?? "no_data"} />
              </div>
              <div className="u-mtd-caption">
                MTD <b>{displayNumber(stats?.actual, 2)}</b>
                <span>{stats?.validDays ?? 0} valid days</span>
              </div>
            </button>
          );
        })}
        {!filteredMetrics.length && <div className="u-no-data">No KPIs match these filters.</div>}
      </div>
      <p className="u-data-footnote">
        <CircleHelp size={14} /> Blank values are not treated as zero. MTD includes valid daily data
        only; ratios are weighted by production.
      </p>
    </div>
  );
}

function DataPage({
  data,
  records,
  production,
  selectedCode,
  month,
  reviewDate,
  canEdit,
  canApprove,
  onSave,
  onApprove,
  onSaveProduction,
  notify,
  onRefresh,
}: {
  data: DashboardData;
  records: KpiRecord[];
  production: DashboardData["production"];
  selectedCode: string;
  month: string;
  reviewDate: string;
  canEdit: boolean;
  canApprove: boolean;
  onSave: (
    record: KpiRecord,
    changes: Partial<Pick<KpiRecord, "plan" | "actual" | "reason">>,
  ) => void;
  onApprove: (record: KpiRecord) => void;
  onSaveProduction: (record: { plant_code: string; day: string; production_mt: number }) => void;
  notify: (message: string) => void;
  onRefresh: () => void;
}) {
  const days = data.days_in_month;
  const tablePlants =
    selectedCode === "AP"
      ? data.plants
      : data.plants.filter((plant) => plant.code === selectedCode);
  const [uploading, setUploading] = useState(false);
  const [reasonPlant, setReasonPlant] = useState(
    selectedCode === "AP" ? (data.plants[0]?.code ?? "AP") : selectedCode,
  );
  const [reasonMetric, setReasonMetric] = useState(data.metrics[0]?.key ?? "");
  const [reasonDay, setReasonDay] = useState(Number(reviewDate.slice(8, 10)));
  const [reasonText, setReasonText] = useState("");
  const [productionPlant, setProductionPlant] = useState(
    selectedCode === "AP" ? (data.plants[0]?.code ?? "AP") : selectedCode,
  );
  const [productionDay, setProductionDay] = useState(reviewDate);
  const [productionValue, setProductionValue] = useState("");
  const getRecord = (plant: string, metric: string, day: number) =>
    records.find(
      (record) =>
        record.plant_code === plant &&
        record.metric_key === metric &&
        Number(record.day.slice(8, 10)) === day,
    );
  const selectedReasonRecord = getRecord(reasonPlant, reasonMetric, reasonDay);
  useEffect(() => {
    setReasonText(selectedReasonRecord?.reason ?? "");
  }, [selectedReasonRecord?.id, selectedReasonRecord?.reason]);
  useEffect(() => {
    const nextPlant = selectedCode === "AP" ? (data.plants[0]?.code ?? "AP") : selectedCode;
    setReasonPlant(nextPlant);
    setProductionPlant(nextPlant);
  }, [selectedCode, data.plants]);
  useEffect(() => {
    setReasonDay(Number(reviewDate.slice(8, 10)));
    setProductionDay(reviewDate);
  }, [reviewDate]);
  useEffect(() => {
    const saved = production.find(
      (item) => item.plant_code === productionPlant && item.day === productionDay,
    );
    setProductionValue(saved ? String(saved.production_mt) : "");
  }, [production, productionPlant, productionDay]);
  const reducePeriod = (values: KpiRecord[], metric: Metric, field: "plan" | "actual") => {
    if (metric.kind === "ratio") return aggregateMetric(values, field, metric);
    const valid = values.filter((record) => record[field] !== null);
    return valid.length ? valid.reduce((total, record) => total + (record[field] ?? 0), 0) : null;
  };
  const saveWorkbook = () => {
    const output = records.map((record) => ({
      Plant: record.plant_code,
      Date: record.day,
      KPI: record.metric_key,
      Plan: record.plan,
      Actual: record.actual,
      Reason: record.reason,
    }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(output), "Daily KPIs");
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(
        production.map((row) => ({
          Plant: row.plant_code,
          Date: row.day,
          "Production MT": row.production_mt,
        })),
      ),
      "Production",
    );
    XLSX.writeFile(workbook, `goodyear-utility-${month}.xlsx`);
  };
  const uploadWorkbook = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { cellDates: true });
      const sheet = workbook.Sheets["Daily KPIs"] ?? workbook.Sheets[workbook.SheetNames[0] ?? ""];
      if (!sheet) throw new Error("Workbook does not contain a worksheet.");
      const imported = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });
      const asIsoDate = (rawDate: unknown) => {
        if (rawDate instanceof Date) {
          return `${rawDate.getFullYear()}-${String(rawDate.getMonth() + 1).padStart(2, "0")}-${String(rawDate.getDate()).padStart(2, "0")}`;
        }
        if (typeof rawDate === "number") {
          const date = new Date(Math.round((rawDate - 25569) * DAY_MS));
          return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
        }
        return String(rawDate ?? "").slice(0, 10);
      };
      const importedRecords = imported.map((row) => {
        const day = asIsoDate(row["Date"] ?? row["day"]);
        return {
          plant_code: String(row["Plant"] ?? row["plant_code"] ?? "")
            .trim()
            .toUpperCase(),
          day,
          metric_key: String(row["KPI"] ?? row["metric_key"] ?? "").trim(),
          plan: row["Plan"] === null || row["Plan"] === "" ? null : Number(row["Plan"]),
          actual: row["Actual"] === null || row["Actual"] === "" ? null : Number(row["Actual"]),
          reason: String(row["Reason"] ?? row["reason"] ?? ""),
        };
      });
      let savedCount = 0;
      if (importedRecords.length) {
        const result = await apiFetch<{ saved_count: number }>("/utility/records/bulk", {
          method: "POST",
          body: JSON.stringify({ records: importedRecords }),
        });
        savedCount += result.saved_count;
      }
      const productionSheet = workbook.Sheets["Production"];
      if (productionSheet) {
        const importedProduction = XLSX.utils
          .sheet_to_json<Record<string, unknown>>(productionSheet, { defval: null })
          .map((row) => ({
            plant_code: String(row["Plant"] ?? row["plant_code"] ?? "")
              .trim()
              .toUpperCase(),
            day: asIsoDate(row["Date"] ?? row["day"]),
            production_mt: Number(row["Production MT"] ?? row["production_mt"]),
          }));
        if (importedProduction.length) {
          const result = await apiFetch<{ saved_count: number }>("/utility/production/bulk", {
            method: "POST",
            body: JSON.stringify({ records: importedProduction }),
          });
          savedCount += result.saved_count;
        }
      }
      if (!savedCount) throw new Error("No KPI or production rows found in the selected workbook.");
      notify(`${savedCount} KPI and production records imported.`);
      onRefresh();
    } catch (uploadError) {
      notify(uploadError instanceof Error ? uploadError.message : "Unable to import workbook.");
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  };
  const rowInput = (
    record: KpiRecord | undefined,
    plantCode: string,
    metric: Metric,
    day: number,
    field: "plan" | "actual",
  ) => {
    const dateString = `${month}-${String(day).padStart(2, "0")}`;
    const current = record?.[field] ?? null;
    if (!canEdit) {
      return (
        <span className={current === null ? "u-empty-value" : ""}>
          {current === null ? "—" : displayNumber(current, 2)}
          {canApprove &&
            field === "actual" &&
            record &&
            record.actual !== null &&
            !record.approved && (
              <button
                type="button"
                className="u-approve-cell"
                title="Approve this daily value"
                onClick={() => onApprove(record)}
              >
                <CheckCircle2 size={13} />
              </button>
            )}
        </span>
      );
    }
    const row = record ?? {
      id: `${plantCode}-${metric.key}-${dateString}`,
      plant_code: plantCode,
      day: dateString,
      metric_key: metric.key,
      name: metric.name,
      unit: metric.unit,
      direction: metric.direction,
      plan: null,
      actual: null,
      variance: null,
      variance_pct: null,
      status: "no_data" as MetricStatus,
      reason: "",
      is_demo: false,
      approved: false,
      unusual: false,
    };
    return (
      <span className="u-editable-grid-cell">
        <input
          className="u-grid-input"
          type="number"
          min="0"
          step="any"
          aria-label={`${metric.name} ${field} for ${plantCode} on day ${day}`}
          defaultValue={current ?? ""}
          onBlur={(event) => {
            const value =
              event.currentTarget.value === "" ? null : Number(event.currentTarget.value);
            if (value !== current) onSave(row, { [field]: value });
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
        {canApprove &&
          field === "actual" &&
          record &&
          record.actual !== null &&
          !record.approved && (
            <button
              type="button"
              className="u-approve-cell"
              title="Approve this daily value"
              onClick={() => onApprove(record)}
            >
              <CheckCircle2 size={13} />
            </button>
          )}
      </span>
    );
  };

  return (
    <div className="u-content">
      <div className="u-page-heading">
        <div>
          <p className="u-eyebrow">DAILY PLAN & ACTUAL ENTRY</p>
          <h1>Daily data table</h1>
          <p>Excel-style monthly grid · {month} · blanks remain No Data</p>
        </div>
        <div className="u-heading-actions">
          <label className={`u-secondary-button${!canEdit ? " is-disabled" : ""}`}>
            <Upload size={16} />
            {uploading ? "Importing..." : "Upload Excel"}
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              disabled={!canEdit || uploading}
              onChange={uploadWorkbook}
            />
          </label>
          <button type="button" className="u-secondary-button" onClick={saveWorkbook}>
            <Download size={16} />
            Export Excel
          </button>
        </div>
      </div>
      {!canEdit && (
        <div className="u-info-banner">
          <CircleHelp size={16} /> You have read-only data access. Ask a Supervisor to enter or
          correct daily values.
        </div>
      )}
      {canApprove && (
        <div className="u-info-banner">
          <CheckCircle2 size={16} /> Plant Managers and Owners can approve daily actuals. Use the
          approval control beside each day's actual value.
        </div>
      )}
      {canEdit && (
        <form
          className="u-production-form"
          onSubmit={(event) => {
            event.preventDefault();
            const value = Number(productionValue);
            if (!Number.isFinite(value) || value < 0) {
              notify("Enter a valid non-negative production value.");
              return;
            }
            onSaveProduction({
              plant_code: productionPlant,
              day: productionDay,
              production_mt: value,
            });
          }}
        >
          <div>
            <b>Production basis</b>
            <small>Required to weight Asia Pacific ratios correctly.</small>
          </div>
          <label>
            <span>Plant</span>
            <select
              value={productionPlant}
              onChange={(event) => setProductionPlant(event.target.value)}
            >
              {tablePlants.map((plant) => (
                <option value={plant.code} key={plant.code}>
                  {plant.name} ({plant.code})
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Production date</span>
            <input
              type="date"
              min={`${month}-01`}
              max={`${month}-${String(days).padStart(2, "0")}`}
              value={productionDay}
              onChange={(event) => setProductionDay(event.target.value)}
              required
            />
          </label>
          <label>
            <span>Production (MT)</span>
            <input
              type="number"
              min="0"
              step="any"
              value={productionValue}
              onChange={(event) => setProductionValue(event.target.value)}
              required
            />
          </label>
          <Button type="submit" variant="outline">
            Save production
          </Button>
        </form>
      )}
      {canEdit && (
        <form
          className="u-reason-form"
          onSubmit={(event) => {
            event.preventDefault();
            const record = selectedReasonRecord ?? {
              id: `${reasonPlant}-${reasonMetric}-${month}-${String(reasonDay).padStart(2, "0")}`,
              plant_code: reasonPlant,
              day: `${month}-${String(reasonDay).padStart(2, "0")}`,
              metric_key: reasonMetric,
              name:
                data.metrics.find((metric) => metric.key === reasonMetric)?.name ?? reasonMetric,
              unit: data.metrics.find((metric) => metric.key === reasonMetric)?.unit ?? "",
              direction:
                data.metrics.find((metric) => metric.key === reasonMetric)?.direction ?? "lower",
              plan: null,
              actual: null,
              variance: null,
              variance_pct: null,
              status: "no_data" as MetricStatus,
              reason: "",
              is_demo: false,
              approved: false,
              unusual: false,
            };
            onSave(record, { reason: reasonText });
          }}
        >
          <div>
            <b>Reason for miss</b>
            <small>Add or update the explanation for a daily variance.</small>
          </div>
          <label>
            <span>Plant</span>
            <select value={reasonPlant} onChange={(event) => setReasonPlant(event.target.value)}>
              {tablePlants.map((plant) => (
                <option value={plant.code} key={plant.code}>
                  {plant.name} ({plant.code})
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>KPI</span>
            <select value={reasonMetric} onChange={(event) => setReasonMetric(event.target.value)}>
              {data.metrics.map((metric) => (
                <option value={metric.key} key={metric.key}>
                  {metric.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Day</span>
            <select
              value={reasonDay}
              onChange={(event) => setReasonDay(Number(event.target.value))}
            >
              {Array.from({ length: days }, (_, index) => (
                <option value={index + 1} key={index + 1}>
                  {String(index + 1).padStart(2, "0")}
                </option>
              ))}
            </select>
          </label>
          <textarea
            value={reasonText}
            onChange={(event) => setReasonText(event.target.value)}
            rows={2}
            placeholder="Describe the reason for the miss..."
          />
          <Button type="submit" variant="outline">
            Save reason
          </Button>
        </form>
      )}
      <div className="u-table-legend">
        <span>Plan / Actual per plant and day</span>
        <span className="u-table-target">TARGET: {reviewDate}</span>
      </div>
      <div className="u-grid-scroll">
        <table className="u-data-grid">
          <thead>
            <tr>
              <th className="u-sticky-metric">KPI</th>
              <th className="u-sticky-plant">Plant</th>
              <th>Value</th>
              {["WK1", "WK2", "WK3", "WK4", "WK5", "MTD"].map((heading) => (
                <th className="u-week-column" key={heading}>
                  {heading}
                </th>
              ))}
              {Array.from({ length: days }, (_, index) => (
                <th className="u-day-heading" key={index}>
                  {index + 1}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.metrics.map((metric) =>
              tablePlants.map((plant) => {
                const plantRows = records.filter(
                  (record) =>
                    record.plant_code === plant.code &&
                    record.metric_key === metric.key &&
                    record.day <= reviewDate,
                );
                const weekRanges = [
                  [1, 7],
                  [8, 14],
                  [15, 21],
                  [22, 28],
                  [29, days],
                ];
                const summaryCell = (field: "plan" | "actual", range?: [number, number]) => {
                  const subset = plantRows.filter((record) => {
                    const day = Number(record.day.slice(8, 10));
                    return range ? day >= range[0] && day <= range[1] : true;
                  });
                  return displayNumber(reducePeriod(subset, metric, field), 2);
                };
                return (["plan", "actual"] as const).map((field, rowIndex) => (
                  <tr
                    className={rowIndex === 0 ? "u-plan-row" : "u-actual-row"}
                    key={`${metric.key}-${plant.code}-${field}`}
                  >
                    {rowIndex === 0 && (
                      <th className="u-sticky-metric" rowSpan={2}>
                        {metric.name}
                        <small>{metric.unit}</small>
                      </th>
                    )}
                    {rowIndex === 0 && (
                      <td className="u-sticky-plant" rowSpan={2}>
                        <span className="u-grid-plant-code">{plant.code}</span>
                        {plant.name}
                      </td>
                    )}
                    <td className="u-grid-value-type">{field.toUpperCase()}</td>
                    {weekRanges.map((range, weekIndex) => (
                      <td className="u-week-cell" key={`${field}-wk${weekIndex + 1}`}>
                        {summaryCell(field, range as [number, number])}
                      </td>
                    ))}
                    <td className="u-week-cell u-mtd-cell">{summaryCell(field)}</td>
                    {Array.from({ length: days }, (_, index) => {
                      const day = index + 1;
                      const record = getRecord(plant.code, metric.key, day);
                      return (
                        <td className="u-grid-cell" key={`${field}-${day}`}>
                          {rowInput(record, plant.code, metric, day, field)}
                        </td>
                      );
                    })}
                  </tr>
                ));
              }),
            )}
          </tbody>
        </table>
      </div>
      <div className="u-grid-footnote">
        <CircleHelp size={15} /> Ratio MTD and weekly values are production-weighted. Additive
        utilities are summed. Only valid values are included.
      </div>
    </div>
  );
}

function ChartsPage({
  data,
  metric,
  records,
  alerts,
  reviewDate,
  onFullscreen,
}: {
  data: DashboardData;
  metric: Metric;
  records: KpiRecord[];
  alerts: UtilityAlertRecord[];
  reviewDate: string;
  onFullscreen: (title: string, option: EChartsOption) => void;
}) {
  const [selectedMetricKey, setSelectedMetricKey] = useState(metric.key);
  const selectedMetric = data.metrics.find((item) => item.key === selectedMetricKey) ?? metric;
  const options = createChartOptions(data, selectedMetric, records, alerts, reviewDate);
  return (
    <div className="u-content">
      <div className="u-page-heading">
        <div>
          <p className="u-eyebrow">DATA STORY · AP REGION</p>
          <h1>Performance insights</h1>
          <p>Compare plan and actual, spot plant trends, and explore utility miss patterns.</p>
        </div>
        <label className="u-chart-metric-picker">
          <span>Chart KPI</span>
          <select
            value={selectedMetricKey}
            onChange={(event) => setSelectedMetricKey(event.target.value)}
          >
            {data.metrics.map((item) => (
              <option key={item.key} value={item.key}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="u-charts-grid">
        <ChartCard
          title="Plan vs actual trend"
          subtitle={`${selectedMetric.name} · ${selectedMetric.unit} · Daily plan and actual`}
          option={options.trendOption}
          height={330}
          onFullscreen={onFullscreen}
        />
        <ChartCard
          title="Plant comparison"
          subtitle="Month-to-date plan and actual · select plant to compare"
          option={options.comparisonOption}
          height={330}
          onFullscreen={onFullscreen}
        />
        <ChartCard
          title="Plant × day performance"
          subtitle="Green: met · Amber: within limit · Red: beyond limit · Grey: no data"
          option={options.heatmapOption}
          height={340}
          onFullscreen={onFullscreen}
        />
        <ChartCard
          title="MTD plan achievement"
          subtitle={`Direction-aware achievement · ${selectedMetric.name}`}
          option={options.gaugeOption}
          height={340}
          onFullscreen={onFullscreen}
        />
        <ChartCard
          title="Plant contribution to AP gap"
          subtitle="Positive contribution means worse than plan · negative means better"
          option={options.waterfallOption}
          height={330}
          onFullscreen={onFullscreen}
        />
        <ChartCard
          title="Downtime & leak Pareto"
          subtitle="Derived from alert reason text; add causes to improve classification"
          option={options.paretoOption}
          height={330}
          onFullscreen={onFullscreen}
        />
      </div>
      <p className="u-data-footnote">
        <CircleHelp size={14} /> AP ratios are weighted by recorded production. No missing value is
        plotted as zero.
      </p>
    </div>
  );
}

function AlertsPage({
  alerts,
  role,
  onUpdate,
}: {
  alerts: UtilityAlertRecord[];
  role: Role;
  onUpdate: (
    alert: UtilityAlertRecord,
    patch: { reason?: string; action?: string; status?: string },
  ) => void;
}) {
  return (
    <div className="u-content">
      <div className="u-page-heading">
        <div>
          <p className="u-eyebrow">OWNER · ACTION · ESCALATION</p>
          <h1>Alerts & actions</h1>
          <p>Red misses, daily reminders and escalation history</p>
        </div>
        <span className="u-alert-count">
          <AlertTriangle size={17} /> {alerts.length} open
        </span>
      </div>
      <div className="u-alert-rule-strip">
        <span>
          <i className="u-dot-green" /> Meets plan
        </span>
        <span>
          <i className="u-dot-amber" /> Up to 5% worse
        </span>
        <span>
          <i className="u-dot-red" /> More than 5% worse
        </span>
        <small>Daily alert checks run on the scheduled worker.</small>
      </div>
      {!alerts.length ? (
        <div className="u-empty-card">
          <CheckCircle2 size={30} />
          <h2>No open utility alerts</h2>
          <p>Out-of-control KPIs and missing-data reminders will appear here.</p>
        </div>
      ) : (
        <div className="u-alert-list">
          {alerts.map((alert) => (
            <article className={`u-alert-card u-alert-${alert.severity}`} key={alert.id}>
              <div className="u-alert-card-top">
                <span className="u-alert-severity">
                  {alert.severity === "red" ? "OUT OF CONTROL" : "DATA REMINDER"}
                </span>
                <span className={`u-alert-status u-alert-status-${alert.status}`}>
                  {alert.status.replace("_", " ")}
                </span>
              </div>
              <h2>
                {alert.metric_name} <small>· {alert.plant_name}</small>
              </h2>
              <div className="u-alert-meta">
                <span>Started {alert.start_date}</span>
                <span>Latest {alert.last_red_date}</span>
                <span>Owner {alert.owner}</span>
                <span>Email: {alert.email_status.replace("_", " ")}</span>
              </div>
              <AlertEditor alert={alert} role={role} onUpdate={onUpdate} />
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function AlertEditor({
  alert,
  role,
  onUpdate,
}: {
  alert: UtilityAlertRecord;
  role: Role;
  onUpdate: (
    alert: UtilityAlertRecord,
    patch: { reason?: string; action?: string; status?: string },
  ) => void;
}) {
  const [reason, setReason] = useState(alert.reason);
  const [action, setAction] = useState(alert.action);
  const canClose = role === "owner" || role === "plant_manager";
  return (
    <div className="u-alert-editor">
      <label>
        <span>Reason</span>
        <textarea
          rows={2}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Add the root cause..."
        />
      </label>
      <label>
        <span>Corrective action</span>
        <textarea
          rows={2}
          value={action}
          onChange={(event) => setAction(event.target.value)}
          placeholder="Describe the next action..."
        />
      </label>
      <div className="u-alert-editor-actions">
        <button
          type="button"
          className="u-secondary-button"
          onClick={() => onUpdate(alert, { reason, action })}
        >
          Save details
        </button>
        {alert.status === "open" && (
          <button
            type="button"
            className="u-secondary-button"
            onClick={() => onUpdate(alert, { status: "in_progress" })}
          >
            Start action
          </button>
        )}
        {canClose && alert.status !== "resolved" && (
          <button
            type="button"
            className="u-resolve-button"
            onClick={() => onUpdate(alert, { status: "resolved" })}
          >
            <Check size={15} /> Close action
          </button>
        )}
      </div>
    </div>
  );
}

function SettingsPage({
  configs,
  onSave,
}: {
  configs: Metric[];
  onSave: (config: Metric, amber: number, red: number, recipients: string[]) => void;
}) {
  const [values, setValues] = useState<
    Record<string, { amber: string; red: string; recipients: string }>
  >(() =>
    Object.fromEntries(
      configs.map((config) => [
        config.key,
        {
          amber: String(config.amber_limit_pct ?? 5),
          red: String(config.red_limit_pct ?? 5),
          recipients: (config.email_recipients ?? []).join(", "),
        },
      ]),
    ),
  );
  return (
    <div className="u-content">
      <div className="u-page-heading">
        <div>
          <p className="u-eyebrow">OWNER CONTROLS</p>
          <h1>Targets & alert limits</h1>
          <p>
            Daily target values are entered in the data table. Configure warning limits and
            recipients here.
          </p>
        </div>
      </div>
      <div className="u-info-banner">
        <CircleHelp size={16} /> Green means actual meets plan. Amber is a miss within the
        configured red limit; red is beyond it. Daily plan targets remain in the data grid.
      </div>
      <div className="u-settings-list">
        {configs.map((config) => {
          const current = values[config.key] ?? { amber: "5", red: "5", recipients: "" };
          return (
            <section className="u-settings-row" key={config.key}>
              <div className="u-settings-name">
                <b>{config.name}</b>
                <small>
                  {config.unit} ·{" "}
                  {config.direction === "lower" ? "Lower is better" : "Higher is better"}
                </small>
              </div>
              <label>
                <span>Amber limit (%)</span>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={current.amber}
                  onChange={(event) =>
                    setValues((old) => ({
                      ...old,
                      [config.key]: { ...current, amber: event.target.value },
                    }))
                  }
                />
              </label>
              <label>
                <span>Red limit (%)</span>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={current.red}
                  onChange={(event) =>
                    setValues((old) => ({
                      ...old,
                      [config.key]: { ...current, red: event.target.value },
                    }))
                  }
                />
              </label>
              <label className="u-settings-recipients">
                <span>Email recipients (comma separated)</span>
                <input
                  type="text"
                  value={current.recipients}
                  onChange={(event) =>
                    setValues((old) => ({
                      ...old,
                      [config.key]: { ...current, recipients: event.target.value },
                    }))
                  }
                  placeholder="owner@example.com"
                />
              </label>
              <button
                type="button"
                className="u-secondary-button"
                onClick={() =>
                  onSave(
                    config,
                    Number(current.amber),
                    Number(current.red),
                    current.recipients
                      .split(",")
                      .map((email) => email.trim())
                      .filter(Boolean),
                  )
                }
              >
                Save
              </button>
            </section>
          );
        })}
      </div>
      <p className="u-data-footnote">
        <CircleHelp size={14} /> Email notifications require SMTP_HOST and SMTP_PORT to be
        configured on the backend. Delivery status is shown on each alert.
      </p>
    </div>
  );
}
