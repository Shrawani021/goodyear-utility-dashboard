export type UtilityDemoStatus = "met" | "amber" | "red" | "no_data";

export interface UtilityDemoMetric {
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

export interface UtilityDemoRecord {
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
  status: UtilityDemoStatus;
  reason: string;
  is_demo: boolean;
  approved: boolean;
  unusual: boolean;
  production_mt?: number | null;
}

export interface UtilityDemoPlantSummary {
  code: string;
  name: string;
  today: string | null;
  met: number;
  missed: number;
  no_data: number;
}

export interface UtilityDemoDashboard {
  month: string;
  selected_code: string;
  review_date: string;
  metrics: UtilityDemoMetric[];
  records: UtilityDemoRecord[];
  plant_records: UtilityDemoRecord[];
  production: { plant_code: string; day: string; production_mt: number }[];
  plants: { id: string; code: string; name: string }[];
  plant_summaries: UtilityDemoPlantSummary[];
  configs: UtilityDemoMetric[];
  role: "owner" | "plant_manager" | "supervisor" | "viewer";
  user: { id: string; name: string; email: string };
  days_in_month: number;
  visible_codes: string[];
}

export interface UtilityDemoAlert {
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

const plants = [
  { id: "aurangabad", code: "AUR", name: "Aurangabad" },
  { id: "ballabgarh", code: "BALL", name: "Ballabgarh" },
  { id: "qingdao", code: "GRT", name: "Qingdao" },
  { id: "kunshan", code: "CKT", name: "Kunshan" },
  { id: "pulandian", code: "PUL", name: "Pulandian" },
  { id: "thailand", code: "THAI", name: "Thailand" },
  { id: "indonesia", code: "INDO", name: "Indonesia" },
];

const metrics: UtilityDemoMetric[] = [
  { key: "energy_btu_lb", name: "Energy", unit: "BTU/lb", direction: "lower", kind: "ratio" },
  { key: "water_kl_mt", name: "Water", unit: "KL/MT", direction: "lower", kind: "ratio" },
  { key: "absolute_cost_m", name: "Absolute cost", unit: "$M", direction: "lower", kind: "sum" },
  {
    key: "specific_cost_usd_mt",
    name: "Specific cost",
    unit: "$/MT",
    direction: "lower",
    kind: "ratio",
  },
  {
    key: "energy_price_usd_mmbtu",
    name: "Energy price",
    unit: "$/MMBTU",
    direction: "lower",
    kind: "ratio",
  },
  {
    key: "renewable_energy_pct",
    name: "Renewable energy",
    unit: "%",
    direction: "higher",
    kind: "ratio",
  },
  {
    key: "carbon_emission_tco2e",
    name: "Carbon emission",
    unit: "tCO2e",
    direction: "lower",
    kind: "sum",
  },
  {
    key: "electricity_kwh",
    name: "Electricity",
    unit: "kWh",
    direction: "lower",
    kind: "sum",
  },
  { key: "steam_mt", name: "Steam", unit: "MT", direction: "lower", kind: "sum" },
  { key: "n2_nm3", name: "N2", unit: "Nm3", direction: "lower", kind: "sum" },
  {
    key: "compressed_air_nm3",
    name: "Compressed air",
    unit: "Nm3",
    direction: "lower",
    kind: "sum",
  },
  { key: "leaks_count", name: "Leaks", unit: "number", direction: "lower", kind: "sum" },
  {
    key: "utility_downtime_min",
    name: "Utility downtime",
    unit: "min",
    direction: "lower",
    kind: "sum",
  },
];

const metricPlans: Record<string, number> = {
  energy_btu_lb: 9200,
  water_kl_mt: 0.42,
  absolute_cost_m: 1.18,
  specific_cost_usd_mt: 26.5,
  energy_price_usd_mmbtu: 8.6,
  renewable_energy_pct: 24,
  carbon_emission_tco2e: 310,
  electricity_kwh: 182000,
  steam_mt: 860,
  n2_nm3: 11800,
  compressed_air_nm3: 26800,
  leaks_count: 2,
  utility_downtime_min: 18,
};

function getStatus(
  metric: UtilityDemoMetric,
  plan: number,
  actual: number,
): { variance: number; variance_pct: number; status: UtilityDemoStatus } {
  const variance = metric.direction === "lower" ? actual - plan : plan - actual;
  const variancePct = (variance / Math.abs(plan)) * 100;
  return {
    variance,
    variance_pct: variancePct,
    status: variance <= 0 ? "met" : variancePct > 5 ? "red" : "amber",
  };
}

function makeRecord(
  plantCode: string,
  day: string,
  metric: UtilityDemoMetric,
  plan: number,
  actual: number,
  production: number,
): UtilityDemoRecord {
  const status = getStatus(metric, plan, actual);
  return {
    id: `${plantCode}-${metric.key}-${day}`,
    plant_code: plantCode,
    day,
    metric_key: metric.key,
    name: metric.name,
    unit: metric.unit,
    direction: metric.direction,
    plan,
    actual,
    variance: status.variance,
    variance_pct: status.variance_pct,
    status: status.status,
    reason: status.status === "red" ? "Sample demo variance" : "",
    is_demo: true,
    approved: false,
    unusual: false,
    production_mt: production,
  };
}

export function createUtilityDemoDashboard(
  month: string,
  selectedCode: string,
): UtilityDemoDashboard {
  const plantRecords: UtilityDemoRecord[] = [];
  const production: UtilityDemoDashboard["production"] = [];

  plants.forEach((plant, plantIndex) => {
    for (let dayNumber = 1; dayNumber <= 13; dayNumber += 1) {
      const day = `${month}-${String(dayNumber).padStart(2, "0")}`;
      const dailyProduction = 112 + plantIndex * 8 + (dayNumber % 5) * 2.5;
      production.push({ plant_code: plant.code, day, production_mt: dailyProduction });

      metrics.forEach((metric, metricIndex) => {
        const basePlan = (metricPlans[metric.key] ?? 1) * (1 + plantIndex * 0.035);
        let deviation =
          ((dayNumber + plantIndex * 3 + metricIndex * 5) % 11 - 5) * 0.012;
        if (metric.direction === "higher") deviation *= -1;
        if (metric.key === "utility_downtime_min" && [5, 11, 12, 13].includes(dayNumber)) {
          deviation = 0.08;
        }
        const plan = Number(basePlan.toFixed(3));
        const actual = Number((plan * (1 + deviation)).toFixed(3));
        plantRecords.push(makeRecord(plant.code, day, metric, plan, actual, dailyProduction));
      });
    }
  });

  const selected = selectedCode.toUpperCase();
  const records =
    selected === "AP"
      ? metrics.flatMap((metric) =>
          Array.from({ length: 13 }, (_, index) => {
            const day = `${month}-${String(index + 1).padStart(2, "0")}`;
            const rows = plantRecords.filter(
              (record) => record.metric_key === metric.key && record.day === day,
            );
            const plan =
              metric.kind === "ratio"
                ? rows.reduce((total, row) => total + (row.plan ?? 0) * (row.production_mt ?? 0), 0) /
                  rows.reduce((total, row) => total + (row.production_mt ?? 0), 0)
                : rows.reduce((total, row) => total + (row.plan ?? 0), 0);
            const actual =
              metric.kind === "ratio"
                ? rows.reduce((total, row) => total + (row.actual ?? 0) * (row.production_mt ?? 0), 0) /
                  rows.reduce((total, row) => total + (row.production_mt ?? 0), 0)
                : rows.reduce((total, row) => total + (row.actual ?? 0), 0);
            return makeRecord(
              "AP",
              day,
              metric,
              Number(plan.toFixed(3)),
              Number(actual.toFixed(3)),
              rows.reduce((total, row) => total + (row.production_mt ?? 0), 0),
            );
          }),
        )
      : plantRecords.filter((record) => record.plant_code === selected);

  const latestDay = `${month}-13`;
  const plantSummaries = plants.map((plant) => {
    const todaysRows = plantRecords.filter(
      (record) => record.plant_code === plant.code && record.day === latestDay,
    );
    const missed = todaysRows.filter(
      (record) => record.status === "amber" || record.status === "red",
    ).length;
    const met = todaysRows.filter((record) => record.status === "met").length;
    return {
      code: plant.code,
      name: plant.name,
      today: latestDay,
      met,
      missed,
      no_data: metrics.length - met - missed,
    };
  });

  const configuredMetrics = metrics.map((metric) => ({
    ...metric,
    amber_limit_pct: 3,
    red_limit_pct: 5,
    owner_user_id: null,
    email_recipients: ["demo.owner@goodyear-ap.com"],
  }));

  return {
    month,
    selected_code: selected,
    review_date: latestDay,
    metrics: configuredMetrics,
    records,
    plant_records: plantRecords,
    production,
    plants,
    plant_summaries: plantSummaries,
    configs: configuredMetrics,
    role: "owner",
    user: { id: "demo-owner", name: "AP Demo Owner", email: "demo.owner@goodyear-ap.com" },
    days_in_month: new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate(),
    visible_codes: plants.map((plant) => plant.code),
  };
}

export const utilityDemoAlerts: UtilityDemoAlert[] = [
  {
    id: "demo-alert-energy",
    plant_code: "AUR",
    plant_name: "Aurangabad",
    metric_key: "energy_btu_lb",
    metric_name: "Energy",
    start_date: "2026-12-11",
    last_red_date: "2026-12-13",
    severity: "red",
    owner: "AP Regional Utility Owner",
    reason: "Higher fuel consumption during the latest production run.",
    action: "Review boiler tuning and burner settings.",
    due_date: "2026-12-17",
    status: "open",
    email_status: "sent",
  },
  {
    id: "demo-alert-water",
    plant_code: "CKT",
    plant_name: "Kunshan",
    metric_key: "water_kl_mt",
    metric_name: "Water",
    start_date: "2026-12-12",
    last_red_date: "2026-12-13",
    severity: "red",
    owner: "AP Regional Utility Owner",
    reason: "Water intensity exceeded the target for two days.",
    action: "Inspect cooling-water reuse and leak checks.",
    due_date: "2026-12-18",
    status: "in_progress",
    email_status: "sent",
  },
  {
    id: "demo-alert-downtime",
    plant_code: "THAI",
    plant_name: "Thailand",
    metric_key: "utility_downtime_min",
    metric_name: "Utility downtime",
    start_date: "2026-12-13",
    last_red_date: "2026-12-13",
    severity: "red",
    owner: "AP Regional Utility Owner",
    reason: "Sample downtime entry for dashboard demonstration.",
    action: "Review the daily maintenance log.",
    due_date: "2026-12-19",
    status: "open",
    email_status: "not_configured",
  },
];
