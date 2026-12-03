import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { PageHeader } from "@/components/mission-control/page-header";
import { Btn, Cursor, Empty, ErrorLine, inputCls, withQueryTimeout } from "@/components/mission-control/async-state";
import { supabase } from "@/integrations/supabase/client";
import { relTime, clockTime, useRealtimeInvalidate } from "@/hooks/use-mission-control";
import { listInbox, openInboxMessage } from "@/lib/inbox.functions";
import type { InboxPage, InboxRow } from "@/lib/inbox.server";

export const Route = createFileRoute("/_authenticated/inbox")({
  head: () => ({
    meta: [
      { title: "Inbox · ApplyNow" },
      { name: "description", content: "Job email, sorted into interviews, offers and rejections." },
      { property: "og:title", content: "Inbox · ApplyNow" },
      { property: "og:description", content: "Job email, sorted into interviews, offers and rejections." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Inbox,
});

const CATS: Array<{ key: string; label: string }> = [
  { key: "interview", label: "Interviews" },
  { key: "offer", label: "Offers" },
  { key: "action_needed", label: "Needs a reply" },
  { key: "rejection", label: "Not selected" },
  { key: "confirmation", label: "Receipts" },
  { key: "other", label: "Other" },
];
const COLOR: Record<string, string> = {
  action_needed: "bg-warning", interview: "bg-success", offer: "bg-cyan", rejection: "bg-destructive",
  confirmation: "bg-primary", other: "bg-muted-foreground",
};
const KIND_LABELS: Record<string, string> = {
  rejection: "Not selected",
  position_closed: "Position closed",
  status_update: "Update",
  recruiter_inquiry: "Recruiter",
  interview_invitation: "Interview",
  assessment: "Assessment",
  verification_code: "Code",
  acknowledgement: "Receipt",
  offer: "Offer",
};

function Inbox() {
  const qc = useQueryClient();
  const loadPage = useServerFn(listInbox);
  useRealtimeInvalidate("emails", [["inbox"]]);
  const [cat, setCat] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const q = useInfiniteQuery({
    queryKey: ["inbox", cat],
    queryFn: ({ pageParam }) =>
      withQueryTimeout(loadPage({ data: { category: cat, offset: pageParam, limit: 50 } })),
    initialPageParam: 0,
    getNextPageParam: (lastPage) => lastPage.next,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  const firstPage = q.data?.pages[0];
  const counts = firstPage?.counts ?? {};
  const countsCapped = firstPage?.countsCapped === true;
  const pinnedRows = cat === null ? (firstPage?.pinned ?? []) : [];
  const pinnedIds = new Set(pinnedRows.map((r) => r.id));
  const rows = (q.data?.pages ?? [])
    .flatMap((p) => p.rows)
    .filter((r) => !pinnedIds.has(r.id));
  const displayRows: InboxRow[] = [...pinnedRows, ...rows];

  function markRowReadInCache(id: string) {
    qc.setQueryData<InfiniteData<InboxPage>>(["inbox", cat], (prev) => {
      if (!prev) return prev;
      let changedCat: string | null = null;
      const markRow = (r: InboxRow): InboxRow => {
        if (r.id !== id || r.is_read) return r;
        changedCat = r.category ?? "other";
        return { ...r, is_read: true };
      };
      const pages = prev.pages.map((p) => ({
        ...p,
        pinned: p.pinned.map(markRow),
        rows: p.rows.map(markRow),
      }));
      if (!changedCat) return prev;
      const updatedPages = pages.map((p, idx) => {
        if (idx !== 0) return p;
        const bucket = p.counts[changedCat!];
        if (!bucket || bucket.unread <= 0) return p;
        return {
          ...p,
          counts: {
            ...p.counts,
            [changedCat!]: { ...bucket, unread: Math.max(0, bucket.unread - 1) },
          },
        };
      });
      return { ...prev, pages: updatedPages };
    });
  }

  return (
    <div className="page-stack">
      <PageHeader title="Inbox" description="Email from employers, sorted for you: interviews, offers, replies to send and receipts." />
      <div role="group" aria-label="Show" className="scroll-fade-x -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 pr-10 text-sm">
        {CATS.map((c) => {
          const unread = counts[c.key]?.unread ?? 0;
          return (
            <button type="button" key={c.key} onClick={() => setCat(cat === c.key ? null : c.key)} aria-pressed={cat === c.key} className={`min-h-11 shrink-0 whitespace-nowrap rounded-full border px-4 transition-colors duration-200 ${cat === c.key ? "border-primary bg-primary text-primary-foreground" : "border-input bg-muted text-foreground hover:bg-accent"}`}>
              {c.label}{unread ? <span className={`ml-1.5 font-semibold ${cat === c.key ? "" : "text-warning"}`}>{unread}{countsCapped ? "+" : ""}</span> : null}
            </button>
          );
        })}
      </div>
      {q.isLoading ? <Cursor /> : q.error ? <ErrorLine error={q.error} onRetry={() => void q.refetch()} /> : !displayRows.length ? <Empty>No messages from employers yet.</Empty> : (
        <>
        <div className="glass divide-y divide-border overflow-hidden rounded-2xl text-sm">
          {displayRows.map((e) => (
            <div key={e.id}>
              <button type="button" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? null : e.id)} className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left hover:bg-accent">
                <span className={`h-3 w-1.5 ${COLOR[e.category ?? "other"] ?? "bg-muted-foreground"}`} />
                <span className={`w-32 truncate ${e.is_read ? "text-muted-foreground" : ""}`}>{e.from_addr}</span>
                <span className={`min-w-0 flex-1 truncate ${e.is_read ? "text-muted-foreground" : ""}`}>
                  {e.subject}
                  {e.kind && KIND_LABELS[e.kind] ? <span className="ml-1.5 text-muted-foreground">· {KIND_LABELS[e.kind]}</span> : null}
                </span>
                {e.company ? (
                  <span className="hidden text-cyan sm:block">{e.company}</span>
                ) : (e.category === "rejection" || e.kind === "rejection") && !e.job_id ? (
                  <span className="hidden text-muted-foreground sm:block">Not tied to an application</span>
                ) : null}
                <ReplyState state={e.reply_state} at={e.replied_at} />
                <span className="w-8 text-right text-muted-foreground">{relTime(e.received_at)}</span>
              </button>
              {open === e.id ? (
                <InboxMessageDetail
                  id={e.id}
                  category={cat}
                  onMarkedRead={() => markRowReadInCache(e.id)}
                />
              ) : null}
            </div>
          ))}
        </div>
        {q.hasNextPage ? (
          <div>
            <Btn className="min-h-11" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
              {q.isFetchingNextPage ? "Loading…" : "Show more"}
            </Btn>
          </div>
        ) : null}
        </>
      )}
    </div>
  );
}

function InboxMessageDetail({ id, category, onMarkedRead }: { id: string; category: string | null; onMarkedRead: () => void }) {
  const qc = useQueryClient();
  const openMsg = useServerFn(openInboxMessage);
  const msgQ = useQuery({
    queryKey: ["inbox-message", id],
    queryFn: () => withQueryTimeout(openMsg({ data: { id } })),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (msgQ.data?.is_read) onMarkedRead();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [msgQ.data?.is_read, id]);

  if (msgQ.isPending) return <div className="bg-card p-3"><Cursor label="Loading message…" /></div>;
  if (msgQ.error) return <div className="bg-card p-3"><ErrorLine error={msgQ.error} onRetry={() => void msgQ.refetch()} /></div>;
  const m = msgQ.data;
  if (!m) return <div className="bg-card p-3 text-xs text-muted-foreground">Message not found.</div>;

  return (
    <div className="space-y-2 bg-card p-3">
      <div className="whitespace-pre-wrap break-words text-sm">
        {m.body ?? ""}
        {m.bodyCut ? <span className="ml-1 text-muted-foreground">…cut</span> : null}
      </div>
      {m.reply_error?.startsWith("held:") ? (
        <div className="break-words border border-warning/60 p-2 text-warning">Not sent automatically: {m.reply_error.slice(5).trim()}</div>
      ) : null}
      {m.reply_state === "failed" && m.reply_error === "sending" ? (
        <div className="break-words border border-warning/60 p-2 text-warning">This may already have been sent; check your Gmail Sent folder</div>
      ) : m.reply_state === "failed" && m.reply_error && !m.reply_error.startsWith("held:") ? (
        <div className="break-words border border-destructive/60 p-2 text-destructive">Reply failed: {m.reply_error}</div>
      ) : null}
      {m.reply_draft && m.reply_state !== "sent" && !(m.reply_state === "failed" && m.reply_error === "sending") ? (
        <ReplyEditor
          key={m.id + (m.reply_draft ?? "")}
          id={m.id}
          draft={m.reply_draft}
          state={m.reply_state}
          onDone={() => {
            void qc.invalidateQueries({ queryKey: ["inbox-message", id] });
            void qc.invalidateQueries({ queryKey: ["inbox", category] });
          }}
        />
      ) : null}
    </div>
  );
}

function ReplyState({ state, at }: { state: string | null; at: string | null }) {
  if (state === "draft") return <span className="text-warning">Drafted</span>;
  if (state === "approved") return <span className="text-cyan">Queued</span>;
  if (state === "sent") return <span className="text-success">Sent {at ? clockTime(at) : ""}</span>;
  if (state === "failed") return <span className="text-destructive">Failed</span>;
  return null;
}

function ReplyEditor({ id, draft, state, onDone }: { id: string; draft: string; state: string | null; onDone: () => void }) {
  const [text, setText] = useState(draft);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save(patch: { reply_state?: string; reply_draft?: string | null; reply_error?: string | null; reply_by?: "person" }) {
    setBusy(true); setErr(null);
    const { error } = await supabase.from("emails").update(patch).eq("id", id);
    setBusy(false);
    if (error) setErr(error.message); else onDone();
  }
  return (
    <div className="space-y-2 border border-border p-2">
      <div className="break-words text-muted-foreground">
        {state === "approved" ? "Queued. It is sent by the next mail round, within about half an hour." : "Reply draft"}
      </div>
      <textarea rows={8} className={inputCls} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        <Btn variant="primary" className="min-h-11" disabled={busy || !text.trim()} onClick={() => save({ reply_draft: text, reply_state: "approved", reply_error: null, reply_by: "person" })}>Send</Btn>
        <Btn className="min-h-11" disabled={busy} onClick={() => save({ reply_state: "none", reply_draft: null, reply_error: "discarded" })}>Discard</Btn>
        <Btn className="min-h-11" disabled={busy} onClick={() => save({ reply_draft: null })}>Rewrite</Btn>
      </div>
      {err ? <ErrorLine error={err} /> : null}
    </div>
  );
}
