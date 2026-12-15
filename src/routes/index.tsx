import { createFileRoute } from "@tanstack/react-router";
import { UtilityApp } from "@/components/utility/utility-app";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Goodyear Asia Pacific – Utility Daily KPI Dashboard" },
      {
        name: "description",
        content:
          "Daily plan versus actual utility performance across Goodyear Asia Pacific plants.",
      },
      { property: "og:title", content: "Goodyear Asia Pacific – Utility Daily KPI Dashboard" },
      {
        property: "og:description",
        content:
          "Daily plan versus actual utility performance across Goodyear Asia Pacific plants.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  return <UtilityApp />;
}
