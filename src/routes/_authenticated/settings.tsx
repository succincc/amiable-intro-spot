import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { withQueryTimeout } from "@/components/mission-control/async-state";
import { SettingsControls } from "@/components/mission-control/settings-controls";
import { getJourney } from "@/lib/journey.functions";
export const Route = createFileRoute("/_authenticated/settings")({
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search["gmail"] === "string" ? { gmail: search["gmail"] } : {}),
    ...(typeof search["detail"] === "string" ? { detail: search["detail"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Settings · ApplyNow" },
      { name: "description", content: "Profile, resume, search rules and companies." },
      { property: "og:title", content: "Settings · ApplyNow" },
      { property: "og:description", content: "Profile, resume, search rules and companies." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Settings,
});

function Settings() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const rootNavigate = useNavigate();
  const loadJourney = useServerFn(getJourney);
  const journey = useQuery({
    queryKey: ["journey"],
    queryFn: () => withQueryTimeout(loadJourney()),
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
  });
  const [gmailBanner, setGmailBanner] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (search.gmail === undefined && search.detail === undefined) return;
    if (journey.isPending) return;
    if (journey.data && !journey.data.running) {
      void rootNavigate({
        to: "/dashboard",
        search: {
          ...(search.gmail !== undefined ? { gmail: search.gmail } : {}),
          ...(search.detail !== undefined ? { detail: search.detail } : {}),
        },
        replace: true,
      });
      return;
    }
    if (search.gmail === "connected" || search.gmail === "failed") {
      setGmailBanner({ ok: search.gmail === "connected", text: search.detail ?? (search.gmail === "connected" ? "Gmail connected." : "Gmail connection failed.") });
    }
    void navigate({ search: (prev) => {
      const { gmail: _gmail, detail: _detail, ...rest } = prev;
      return rest;
    }, replace: true });
  }, [search.gmail, search.detail, journey.isPending, journey.data, navigate, rootNavigate]);
  return <SettingsControls gmailBanner={gmailBanner} />;
}
