import { createFileRoute } from "@tanstack/react-router";
import { DashboardShell } from "@/components/boilerwatch/shell";
import { AlertsScreen } from "@/components/boilerwatch/screens";

export const Route = createFileRoute("/alerts")({
  component: () => (
    <DashboardShell activePage="alerts">
      <AlertsScreen />
    </DashboardShell>
  ),
});
