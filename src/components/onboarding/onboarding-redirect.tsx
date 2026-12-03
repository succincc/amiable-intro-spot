import { useEffect } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { getOnboardingFlow } from "@/lib/onboardflow.functions";
import { FLOW_KEY, LATER_KEY } from "./onboarding-flow";

/**
 * Sends a person whose setup is not finished to /onboarding once per browser
 * session: a new member to the full flow, a member who already finished setting
 * up to "A few new things" (the server decides). "Save and exit" means not
 * again this session. Without migration 20261213140000 (ready false), nothing.
 */
export function OnboardingRedirect() {
  const load = useServerFn(getOnboardingFlow);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const q = useQuery({
    queryKey: FLOW_KEY,
    queryFn: () => load(),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  useEffect(() => {
    const f = q.data;
    if (!f?.ready || f.completedAt || pathname.startsWith("/onboarding")) return;
    let later = false;
    try {
      later = sessionStorage.getItem(LATER_KEY) === "1";
    } catch {
      later = false;
    }
    if (!later) void navigate({ to: "/onboarding" });
  }, [q.data, pathname, navigate]);
  return null;
}
