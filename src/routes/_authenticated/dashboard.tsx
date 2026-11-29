import { createFileRoute } from "@tanstack/react-router";
import { JourneyHome } from "@/components/mission-control/journey-home";
export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [
    { title: "Home · ApplyNow" },
    { name: "description", content: "Your six-step setup and private application activity in ApplyNow." },
    { property: "og:title", content: "Home · ApplyNow" },
    { property: "og:description", content: "Your six-step setup and private application activity in ApplyNow." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: JourneyHome,
});
