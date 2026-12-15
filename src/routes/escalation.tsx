import { createFileRoute } from "@tanstack/react-router";
import { DashboardShell } from "@/components/boilerwatch/shell";
import { EscalationScreen } from "@/components/boilerwatch/screens";

export const Route = createFileRoute("/escalation")({
  component: () => (
    <DashboardShell activePage="escalation">
      <EscalationScreen />
    </DashboardShell>
  ),
});
