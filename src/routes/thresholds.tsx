import { createFileRoute } from "@tanstack/react-router";
import { DashboardShell } from "@/components/boilerwatch/shell";
import { ThresholdsScreen } from "@/components/boilerwatch/screens";

export const Route = createFileRoute("/thresholds")({
  component: () => (
    <DashboardShell activePage="thresholds">
      <ThresholdsScreen />
    </DashboardShell>
  ),
});
