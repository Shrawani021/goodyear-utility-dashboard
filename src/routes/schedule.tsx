import { createFileRoute } from "@tanstack/react-router";
import { DashboardShell } from "@/components/boilerwatch/shell";
import { ScheduleScreen } from "@/components/boilerwatch/screens";

export const Route = createFileRoute("/schedule")({
  component: () => (
    <DashboardShell activePage="schedule">
      <ScheduleScreen />
    </DashboardShell>
  ),
});
