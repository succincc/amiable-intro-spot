import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AvailabilityCard } from "@/components/mission-control/availability-card";
import { EmployerAddressesCard } from "@/components/mission-control/employer-addresses-card";
import { ResolveAllCard } from "@/components/mission-control/resolve-all-card";
import { ReviewCard } from "@/components/mission-control/review-card";
import { StandingAnswersCard } from "@/components/mission-control/standing-answers-card";
import { WorkAuthQuestions } from "@/components/mission-control/work-auth-questions";
import type { ResolveItem } from "@/lib/resolveall.server";

export const Route = createFileRoute("/_authenticated/review")({
  head: () => ({
    meta: [
      { title: "Questions · ApplyNow" },
      { name: "description", content: "Questions waiting on your answer and what ApplyNow knows about you." },
      { property: "og:title", content: "Questions · ApplyNow" },
      { property: "og:description", content: "Questions waiting on your answer and what ApplyNow knows about you." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Review,
});

function Review() {
  const [standingFocus, setStandingFocus] = useState<string | null>(null);
  const [workAuthOpen, setWorkAuthOpen] = useState(false);

  function openItem(item: ResolveItem) {
    if (item.ask.startsWith("standing:")) {
      const key = item.ask.slice("standing:".length);
      setStandingFocus(key);
      document.getElementById(`standing-q-${key}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    } else if (item.ask === "availability:profile") {
      document.getElementById("work-availability-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (item.ask === "fact:work_authorized" || item.ask === "fact:needs_sponsorship") {
      setWorkAuthOpen(true);
      window.setTimeout(() => document.getElementById("work-auth-questions")?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
    } else {
      document.getElementById("review-card-questions")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  return (
    <div className="space-y-6">
      <ResolveAllCard onOpenItem={openItem} />
      <StandingAnswersCard focusKey={standingFocus} />
      {workAuthOpen ? <WorkAuthQuestions /> : null}
      <AvailabilityCard />
      <div id="review-card-questions">
        <ReviewCard mode="questions" />
      </div>
      <EmployerAddressesCard />
    </div>
  );
}
