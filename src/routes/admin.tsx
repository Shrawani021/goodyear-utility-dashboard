import { createFileRoute } from "@tanstack/react-router";
import { DashboardShell } from "@/components/boilerwatch/shell";
import { AdminScreen } from "@/components/boilerwatch/screens";

export const Route = createFileRoute("/admin")({
  component: () => (
    <DashboardShell activePage="admin">
      <AdminScreen />
    </DashboardShell>
  ),
});
