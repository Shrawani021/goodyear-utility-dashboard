import { describe, expect, it } from "vitest";

import { createUtilityDemoDashboard } from "@/services/utilityDemoData";

describe("utility demo data", () => {
  it("provides complete AP sample data for charts and the data table", () => {
    const data = createUtilityDemoDashboard("2026-12", "AP");

    expect(data.metrics).toHaveLength(13);
    expect(data.plants).toHaveLength(7);
    expect(data.records).toHaveLength(13 * 13);
    expect(data.plant_records).toHaveLength(13 * 13 * 7);
    expect(data.records.every((record) => record.is_demo)).toBe(true);
    expect(data.production).toHaveLength(13 * 7);
  });

  it("limits the selected plant view while retaining AP-wide source records", () => {
    const data = createUtilityDemoDashboard("2026-12", "AUR");

    expect(data.selected_code).toBe("AUR");
    expect(data.records).toHaveLength(13 * 13);
    expect(data.records.every((record) => record.plant_code === "AUR")).toBe(true);
    expect(data.plant_records.some((record) => record.plant_code === "BALL")).toBe(true);
  });
});
