import { createFileRoute } from "@tanstack/react-router";
import { DashboardShell } from "@/components/boilerwatch/shell";
import { PlantsScreen } from "@/components/boilerwatch/screens";

export const Route = createFileRoute("/plants")({
  component: () => (
    <DashboardShell activePage="plants">
      <PlantsScreen />
    </DashboardShell>
  ),
});
