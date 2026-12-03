import { createFileRoute } from "@tanstack/react-router";

import { OnboardingFlow } from "@/components/onboarding/onboarding-flow";

export const Route = createFileRoute("/_authenticated/onboarding")({
  head: () => ({
    meta: [
      { title: "Set up · ApplyNow" },
      {
        name: "description",
        content:
          "Set up ApplyNow: about you, your resume, the work you want, and the questions every application asks.",
      },
    ],
  }),
  component: OnboardingFlow,
});
