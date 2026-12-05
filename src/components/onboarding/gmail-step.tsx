import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Loader2 } from "lucide-react";

import { GLASS } from "./look";

import { Button } from "@/components/ui/button";
import { gmailAuthUrl, gmailStatus } from "@/lib/engine.functions";

// ============================================================================
// Onboarding's Gmail step (the first beta tester, 5 Dec 2026). Connecting
// sends the browser to Google and back to the onboarding step after this one
// (gmailAuthUrl's returnTo, checked on both ends by oauthreturn.ts); the flow
// then starts the first reading once (gmailSync) and moves on. Inside
// onboarding a connected mailbox shows only "Gmail successfully connected":
// Sync now, Catch up and Disconnect stay in Settings (GmailSettings).
// ============================================================================

/** The connection query; the same key Settings' Gmail block uses. */
export const GMAIL_KEY = ["gmail-connection"] as const;

export function useGmailConnection(enabled = true) {
  const load = useServerFn(gmailStatus);
  return useQuery({
    queryKey: GMAIL_KEY,
    queryFn: () => load(),
    enabled,
    refetchOnWindowFocus: true,
  });
}

/** "Connect Gmail": opens Google's consent page, to come back to `returnTo` (one of the panel's pages). */
export function useGmailConnect(returnTo: string) {
  const connect = useServerFn(gmailAuthUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await connect({ data: { returnTo } });
      if (r.ok) {
        window.location.assign(r.url);
        return; // the page is leaving; stay busy
      }
      setError(r.message);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gmail could not be connected. Try again.");
    }
    setBusy(false);
  };
  return { start, busy, error };
}

export function GmailStep({
  note,
  connectError,
}: {
  /** What Google's return said, where the connection failed. */
  note?: string | null;
  connectError?: string | null;
}) {
  const q = useGmailConnection();
  if (q.isPending) {
    return (
      <div
        className="flex min-h-24 items-center gap-2 text-sm text-muted-foreground"
        aria-busy="true"
      >
        <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> Checking
        Gmail…
      </div>
    );
  }
  if (q.isError) {
    return (
      <div role="alert" className={`space-y-3 p-4 text-sm sm:p-5 ${GLASS}`}>
        <p className="text-destructive">The Gmail connection could not be checked.</p>
        <Button variant="outline" className="min-h-11" onClick={() => void q.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (q.data?.connected) {
    return (
      <div className={`space-y-3 p-4 sm:p-5 ${GLASS}`}>
        <p role="status" className="flex items-center gap-3 text-lg font-semibold text-foreground">
          <CheckCircle2 className="size-7 shrink-0 text-success" aria-hidden />
          Gmail successfully connected
        </p>
        {q.data.mismatch ? (
          <p role="alert" className="break-words text-sm text-warning">
            {q.data.mismatch} Connect the mailbox applications are sent as, or change your email in
            Settings.
          </p>
        ) : null}
      </div>
    );
  }
  return (
    <div className={`space-y-3 p-4 sm:p-5 ${GLASS}`}>
      <p className="text-base text-foreground">
        Press Connect Gmail below. Google asks you to allow ApplyNow, then brings you straight back
        here to the next step.
      </p>
      <p className="text-sm text-muted-foreground">
        Use the Gmail address you apply with, so confirmations and verification codes are seen.
      </p>
      {note || connectError ? (
        <p role="alert" className="break-words text-sm text-warning">
          {connectError ?? note}
        </p>
      ) : null}
    </div>
  );
}
