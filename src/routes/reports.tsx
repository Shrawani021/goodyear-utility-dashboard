import { createFileRoute } from "@tanstack/react-router";
import { DashboardShell } from "@/components/boilerwatch/shell";
import { ReportsScreen } from "@/components/boilerwatch/screens";

export const Route = createFileRoute("/reports")({
  component: () => (
    <DashboardShell activePage="reports">
      <ReportsScreen />
    </DashboardShell>
  ),
});
