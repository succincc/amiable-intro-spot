import { createFileRoute, Link } from "@tanstack/react-router";
import { DashboardDiagnostics } from "@/components/mission-control/dashboard-diagnostics";
import { SettingsControls } from "@/components/mission-control/settings-controls";
export const Route = createFileRoute("/_authenticated/advanced")({
  head: () => ({ meta: [
    { title: "Advanced · ApplyNow" },
    { name: "description", content: "Technical controls and private diagnostics for your ApplyNow search." },
    { property: "og:title", content: "Advanced · ApplyNow" },
    { property: "og:description", content: "Technical controls and private diagnostics for your ApplyNow search." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Advanced,
});
function Advanced() {
  const { access } = Route.useRouteContext();
  return <div className="space-y-6"><h1 className="text-xl font-medium">Advanced</h1>
    <p className="text-sm text-muted-foreground">Technical controls and diagnostics. Autopilot runs without any of these; START and STOP are on Home.</p>
    <DashboardDiagnostics /><SettingsControls advanced isOwner={access === "owner"} />
    <section className="space-y-2 border-t border-border pt-4">
      <h2 className="text-sm font-medium">Links</h2>
      <div className="flex flex-wrap gap-4 text-sm text-primary">
        <Link to="/jobs" className="min-h-11 py-3 underline">Jobs</Link>
        <Link to="/answers" className="min-h-11 py-3 underline">Answers</Link>
        <Link to="/practice" className="min-h-11 py-3 underline">Practice</Link>
        {access === "owner" ? <Link to="/admin" className="min-h-11 py-3 underline">Admin</Link> : null}
      </div>
    </section>
  </div>;
}