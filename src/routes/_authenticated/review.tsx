import { createFileRoute } from "@tanstack/react-router";
import { ReviewCard } from "@/components/mission-control/review-card";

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
  return <div className="space-y-6"><ReviewCard mode="questions" /></div>;
}
