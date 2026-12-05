import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getJourney } from "@/lib/journey.functions";
import { useRealtimeInvalidate } from "@/hooks/use-mission-control";
import { HomeDashboard } from "./home-dashboard";

export function JourneyHome({ gmailBanner = null }: { gmailBanner?: { ok: boolean; text: string } | null }) {
  const load = useServerFn(getJourney);
  // The shell asks the same ["journey"] a moment earlier: a fresh answer is used, not asked again.
  const q = useQuery({ queryKey: ["journey"], queryFn: () => load(), refetchInterval: 60_000, refetchOnWindowFocus: true, staleTime: 15_000 });
  useRealtimeInvalidate("jobs", [["jobs"], ["activity"], ["journey"], ["stats"]]);
  useRealtimeInvalidate("emails", [["emails"], ["activity"]]);
  if (q.isPending && !q.data) return <div aria-busy="true" className="mx-auto max-w-[28rem] space-y-3 px-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-16 animate-pulse bg-muted" />)}</div>;
  // The last good answer stays shown while a refresh fails; only with none at all is it "Status unknown".
  if (!q.data) {
    return (
      <div role="alert" className="border border-destructive/50 px-3 py-2 text-sm text-destructive">
        <button type="button" onClick={() => void q.refetch()} className="text-left underline">
          Status unknown — Retry
        </button>
      </div>
    );
  }
  // Home is always the redesigned Home (certification, 3 Dec): before the first START the setup steps are the
  // "Before the first application" list inside the Start card, each linking to where it is done. The older
  // step-by-step page is gone (it was never shown, but its imports put Settings' cards in Home's download);
  // /onboarding and Settings hold every step.
  return <div className="space-y-6">
    {gmailBanner ? <p role="status" className={`glass rounded-2xl px-4 py-3 text-sm ${gmailBanner.ok ? "text-success" : "text-warning"}`}>{gmailBanner.text}</p> : null}
    <HomeDashboard journey={q.data} journeyPending={q.isPending} journeyError={false} onRetryJourney={() => void q.refetch()} />
  </div>;
}
