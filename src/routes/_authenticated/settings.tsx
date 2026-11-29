import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SettingsControls } from "@/components/mission-control/settings-controls";
export const Route = createFileRoute("/_authenticated/settings")({
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search["gmail"] === "string" ? { gmail: search["gmail"] } : {}),
    ...(typeof search["detail"] === "string" ? { detail: search["detail"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Settings · ApplyNow" },
      { name: "description", content: "Profile, resume, search rules, companies and the Chrome agent." },
      { property: "og:title", content: "Settings · ApplyNow" },
      { property: "og:description", content: "Profile, resume, search rules, companies and the Chrome agent." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Settings,
});

function Settings() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [gmailBanner, setGmailBanner] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (search.gmail === undefined && search.detail === undefined) return;
    if (search.gmail === "connected" || search.gmail === "failed") {
      setGmailBanner({ ok: search.gmail === "connected", text: search.detail ?? (search.gmail === "connected" ? "Gmail connected." : "Gmail connection failed.") });
    }
    void navigate({ search: (prev) => {
      const { gmail: _gmail, detail: _detail, ...rest } = prev;
      return rest;
    }, replace: true });
  }, [search.gmail, search.detail, navigate]);
  return <SettingsControls gmailBanner={gmailBanner} />;
}
