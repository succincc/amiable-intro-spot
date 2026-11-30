import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { JourneyHome } from "@/components/mission-control/journey-home";
export const Route = createFileRoute("/_authenticated/dashboard")({
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search["gmail"] === "string" ? { gmail: search["gmail"] } : {}),
    ...(typeof search["detail"] === "string" ? { detail: search["detail"] } : {}),
  }),
  head: () => ({ meta: [
    { title: "Home · ApplyNow" },
    { name: "description", content: "Your setup and private application activity in ApplyNow." },
    { property: "og:title", content: "Home · ApplyNow" },
    { property: "og:description", content: "Your setup and private application activity in ApplyNow." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: DashboardPage,
});

function DashboardPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [gmailBanner, setGmailBanner] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (search.gmail === undefined && search.detail === undefined) return;
    if (search.gmail === "connected" || search.gmail === "failed") {
      setGmailBanner({
        ok: search.gmail === "connected",
        text: search.detail ?? (search.gmail === "connected" ? "Gmail connected." : "Gmail connection failed."),
      });
    }
    void navigate({
      search: (prev) => {
        const { gmail: _gmail, detail: _detail, ...rest } = prev;
        return rest;
      },
      replace: true,
    });
  }, [search.gmail, search.detail, navigate]);
  return <JourneyHome gmailBanner={gmailBanner} />;
}
