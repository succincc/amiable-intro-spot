import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  disconnectExternalAccount,
  listExternalAccounts,
  setExternalAccountPrefs,
  startExternalAccountOAuth,
  validateExternalAccount,
} from "@/lib/external-accounts.functions";
import type { ExternalAccountSummary, ExternalProviderId } from "@/lib/external-accounts";
import { withQueryTimeout } from "@/components/mission-control/async-state";

const STATUS_LABEL: Record<ExternalAccountSummary["status"], string> = {
  connected: "Connected",
  disconnected: "Disconnected",
  awaiting_approval: "Awaiting provider approval",
  expired: "Expired — reconnect",
  error: "Connection error",
  revoked: "Disconnected",
};

export function ConnectedAccountsCard() {
  const qc = useQueryClient();
  const load = useServerFn(listExternalAccounts);
  const startOAuth = useServerFn(startExternalAccountOAuth);
  const validate = useServerFn(validateExternalAccount);
  const disconnect = useServerFn(disconnectExternalAccount);
  const updatePrefs = useServerFn(setExternalAccountPrefs);
  const [notice, setNotice] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["external-accounts"],
    queryFn: () => withQueryTimeout(load()),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const connectMut = useMutation({
    mutationFn: (provider: ExternalProviderId) => startOAuth({ data: { provider } }),
    onSuccess: (res) => {
      if (res.ok) {
        window.location.href = res.url;
      } else {
        setNotice(res.reason);
      }
    },
    onError: (e: unknown) => setNotice(e instanceof Error ? e.message : "Could not start connection."),
  });

  const validateMut = useMutation({
    mutationFn: (provider: ExternalProviderId) => validate({ data: { provider } }),
    onSuccess: (res) => {
      setNotice(res.ok ? (res.refreshed ? "Token refreshed and verified." : "Connection verified.") : (res.error ?? "Validation failed."));
      void qc.invalidateQueries({ queryKey: ["external-accounts"] });
    },
  });

  const disconnectMut = useMutation({
    mutationFn: (provider: ExternalProviderId) => disconnect({ data: { provider } }),
    onSuccess: () => {
      setNotice("Account disconnected and tokens cleared.");
      void qc.invalidateQueries({ queryKey: ["external-accounts"] });
    },
  });

  const prefsMut = useMutation({
    mutationFn: (data: { provider: ExternalProviderId; search_enabled?: boolean; respect_autopilot?: boolean }) =>
      updatePrefs({ data }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["external-accounts"] }),
  });

  return (
    <section className="glass space-y-3 rounded-2xl p-4" aria-labelledby="connected-accounts-heading">
      <div>
        <h3 id="connected-accounts-heading" className="text-base font-medium">Connected Accounts</h3>
        <p className="text-xs text-muted-foreground">
          Official OAuth connections only. ApplyNow never asks for or stores job-board passwords, and keeps application submission disabled unless officially authorized by the provider.
        </p>
      </div>

      {notice ? <p role="status" className="text-xs text-muted-foreground">{notice}</p> : null}
      {query.isPending ? <p className="text-xs text-muted-foreground">Loading account connections…</p> : null}
      {query.isError ? <p className="text-xs text-destructive">Could not load connected accounts.</p> : null}

      <ul className="divide-y divide-border">
        {(query.data ?? []).map((acct) => (
          <li key={acct.provider} className="space-y-2 py-3 first:pt-1 last:pb-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-sm font-medium">{acct.name}</span>
                {acct.account_label ? <span className="ml-2 text-xs text-muted-foreground">{acct.account_label}</span> : null}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="rounded-full bg-muted px-2.5 py-0.5 text-foreground">{STATUS_LABEL[acct.status]}</span>
                {acct.search_enabled ? <span className="rounded-full bg-accent px-2.5 py-0.5 text-accent-foreground">Search enabled</span> : null}
                <span className="rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
                  {acct.apply_enabled ? "Application enabled" : "Application disabled"}
                </span>
              </div>
            </div>

            <p className="text-xs text-muted-foreground">{acct.approval_requirement}</p>
            {acct.last_error ? <p className="text-xs text-destructive">{acct.last_error}</p> : null}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {acct.status !== "connected" ? (
                <button
                  type="button"
                  onClick={() => connectMut.mutate(acct.provider)}
                  disabled={connectMut.isPending}
                  className="inline-flex min-h-9 items-center rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-50"
                >
                  {acct.configured ? `Connect ${acct.name}` : "Check approval status"}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => validateMut.mutate(acct.provider)}
                    disabled={validateMut.isPending}
                    className="inline-flex min-h-9 items-center rounded-lg border border-border px-3 text-xs font-medium"
                  >
                    Validate
                  </button>
                  <button
                    type="button"
                    onClick={() => disconnectMut.mutate(acct.provider)}
                    disabled={disconnectMut.isPending}
                    className="inline-flex min-h-9 items-center rounded-lg border border-border px-3 text-xs font-medium text-destructive"
                  >
                    Disconnect
                  </button>
                  {acct.search_capable ? (
                    <label className="inline-flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={acct.search_enabled}
                        onChange={(e) => prefsMut.mutate({ provider: acct.provider, search_enabled: e.target.checked })}
                      />
                      Use for search
                    </label>
                  ) : null}
                  <label className="inline-flex items-center gap-1.5 text-xs">
                    <input
                      type="checkbox"
                      checked={acct.respect_autopilot}
                      onChange={(e) => prefsMut.mutate({ provider: acct.provider, respect_autopilot: e.target.checked })}
                    />
                    Follow START/STOP
                  </label>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}