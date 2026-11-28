import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { ErrorLine, Section } from "@/components/mission-control/async-state";
import { onboardingStatus } from "@/lib/onboarding.functions";

function formatField(key: string) {
  return key.replace(/_/g, " ");
}

export function RecordCard() {
  const fetchStatus = useServerFn(onboardingStatus);
  const q = useQuery({
    queryKey: ["onboarding-status"],
    refetchInterval: 120_000,
    queryFn: () => fetchStatus(),
  });

  if (q.isLoading) return null;
  if (q.error) {
    return (
      <Section title="your record">
        <ErrorLine error={q.error} onRetry={() => q.refetch()} />
      </Section>
    );
  }
  const data = q.data;
  if (!data || !data.ready) return null;

  return (
    <Section title="your record">
      <div className="space-y-3 border border-border bg-card p-3 text-xs">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="text-sm font-medium">
            {data.complete} of {data.total} answers on file
          </div>
          <div className={data.waitingOnAnswer > 0 ? "text-warning" : "text-muted-foreground"}>
            {data.waitingOnAnswer} postings waiting on an answer from you
          </div>
        </div>

        {data.blank.length ? (
          <div className="space-y-1">
            <div className="text-muted-foreground">still blank</div>
            <ul className="space-y-1">
              {data.blank.map((field) => (
                <li key={field}>
                  <Link to="/settings" className="text-warning hover:underline">
                    ○ {formatField(field)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {data.byRule.length ? (
          <div className="text-muted-foreground">
            {data.byRule.map(formatField).join(", ")} — worked out from your other answers
          </div>
        ) : null}
      </div>
    </Section>
  );
}