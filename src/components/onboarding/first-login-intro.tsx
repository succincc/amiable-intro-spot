import { lazy, Suspense, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { getOnboardingFlow, setIntroSeen } from "@/lib/onboardflow.functions";
import { FLOW_KEY } from "./flow-keys";
import { SENT_KEY } from "./onboarding-redirect";

// Loaded only for the person who is about to see it: nobody else downloads the cards.
const ProductIntro = lazy(() =>
  import("@/components/mission-control/product-intro").then((m) => ({ default: m.ProductIntro })),
);

/**
 * The welcome and product introduction, once, on a new member's first sign-in after approval (the owner, 5 Dec 2026:
 * "after sign up is approved / first time logging in, then lead to onboarding"). Shown while the person's setup is
 * the full one, not finished, and the introduction not yet seen (member_setup.intro_seen_at); a member reset to new
 * (admin "reset to new") sees it again. Finishing it or skipping it marks it seen and opens onboarding.
 * OnboardingRedirect waits for it. Without migration 20261213140000 (ready false), nothing.
 */
export function FirstLoginIntro() {
  const load = useServerFn(getOnboardingFlow);
  const markSeen = useServerFn(setIntroSeen);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [closed, setClosed] = useState(false);
  const q = useQuery({
    queryKey: FLOW_KEY,
    queryFn: () => load(),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const f = q.data;
  const show = !closed && !!f?.ready && !f.introSeen && !f.completedAt && f.path === "full";
  if (!show) return null;
  const done = () => {
    setClosed(true);
    void markSeen({ data: { seen: true } })
      .catch(() => undefined)
      .finally(() => void qc.invalidateQueries({ queryKey: FLOW_KEY }));
    // Onboarding is opened here, so the once-a-session redirect does not open it again.
    try {
      sessionStorage.setItem(SENT_KEY, "1");
    } catch {
      /* private mode: the redirect may open it once more */
    }
    void navigate({ to: "/onboarding" });
  };
  return (
    <Suspense fallback={<div className="fixed inset-0 z-50 bg-background" aria-busy="true" />}>
      <ProductIntro open onClose={done} doneLabel="Set up my account" />
    </Suspense>
  );
}
