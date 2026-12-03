// ============================================================================
// inbox.server.ts: the Inbox's reads, small (asr/life performance audit,
// 3 Dec). Before: the page read `emails.*` with the posting's employer, 500
// rows at a time, every body included (a few KB each, up to ~1-2 MB a load),
// and read all of it again on every change to any of the person's mail
// (realtime). Now: a page of headers (no body, no draft) and the per-category
// counts in one call; one message's body, draft and reply state only when it
// is opened, marked read in the same call. The person's own session only.
// ============================================================================

export type InboxDb = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (t: string) => any;
};

export const INBOX_CATEGORIES = [
  "interview",
  "offer",
  "action_needed",
  "rejection",
  "confirmation",
  "other",
] as const;
const PINNED = ["interview", "offer", "action_needed"];
const HEAD_COLUMNS =
  "id,received_at,subject,from_addr,category,kind,is_read,job_id,reply_state,replied_at,jobs(company)";
const COUNT_CAP = 5000;

export type InboxRow = {
  id: string;
  received_at: string | null;
  subject: string | null;
  from_addr: string | null;
  category: string | null;
  kind: string | null;
  is_read: boolean | null;
  job_id: string | null;
  company: string | null;
  reply_state: string | null;
  replied_at: string | null;
};

export type InboxPage = {
  /** Per category: messages and unread ones (null category counted as "other"). */
  counts: Record<string, { total: number; unread: number }>;
  /** The counts stopped at 5,000 messages (said, never hidden). */
  countsCapped: boolean;
  /** First page of "all" only: the newest interviews, offers and messages needing a reply, shown first. */
  pinned: InboxRow[];
  rows: InboxRow[];
  offset: number;
  next: number | null;
};

const clip = (v: unknown, n: number) =>
  v === null || v === undefined ? null : String(v).slice(0, n);
type Raw = Omit<InboxRow, "company"> & { jobs?: { company?: string | null } | null };
const shape = (r: Raw): InboxRow => ({
  id: r.id,
  received_at: r.received_at,
  subject: clip(r.subject, 300),
  from_addr: clip(r.from_addr, 200),
  category: r.category,
  kind: r.kind,
  is_read: r.is_read,
  job_id: r.job_id,
  company: clip(r.jobs?.company ?? null, 120),
  reply_state: r.reply_state,
  replied_at: r.replied_at,
});

export async function inboxPage(
  db: InboxDb,
  q: { category: string | null; offset: number; limit: number },
): Promise<InboxPage> {
  const limit = Math.max(1, Math.min(Math.floor(q.limit) || 50, 100));
  const offset = Math.max(0, Math.floor(q.offset) || 0);
  let list = db.from("emails").select(HEAD_COLUMNS);
  if (q.category === "other") list = list.or("category.eq.other,category.is.null");
  else if (q.category) list = list.eq("category", q.category);
  const [rowsR, countR, pinnedR] = await Promise.all([
    list.order("received_at", { ascending: false }).range(offset, offset + limit),
    db.from("emails").select("category,is_read").limit(COUNT_CAP),
    !q.category && offset === 0
      ? db
          .from("emails")
          .select(HEAD_COLUMNS)
          .in("category", PINNED)
          .order("received_at", { ascending: false })
          .limit(20)
      : Promise.resolve({ data: [], error: null }),
  ]);
  for (const r of [rowsR, countR, pinnedR]) if (r.error) throw new Error(r.error.message);
  const counts: InboxPage["counts"] = Object.fromEntries(
    INBOX_CATEGORIES.map((c) => [c, { total: 0, unread: 0 }]),
  );
  const seen = (countR.data ?? []) as Array<{ category: string | null; is_read: boolean | null }>;
  for (const r of seen) {
    const c = counts[r.category ?? "other"] ?? counts["other"];
    if (!c) continue;
    c.total++;
    if (!r.is_read) c.unread++;
  }
  const raw = (rowsR.data ?? []) as Raw[];
  const more = raw.length > limit;
  const rows = raw.slice(0, limit).map(shape);
  return {
    counts,
    countsCapped: seen.length >= COUNT_CAP,
    pinned: ((pinnedR.data ?? []) as Raw[]).map(shape),
    rows,
    offset,
    next: more ? offset + limit : null,
  };
}

export type InboxMessage = {
  id: string;
  body: string | null;
  bodyCut: boolean;
  reply_draft: string | null;
  reply_state: string | null;
  reply_error: string | null;
  replied_at: string | null;
  is_read: boolean;
};

const BODY_MAX = 60_000;

/** One message, opened: its body (cut at 60,000 characters, said), its draft and reply state; marked read. */
export async function openMessage(db: InboxDb, id: string): Promise<InboxMessage | null> {
  const { data, error } = await db
    .from("emails")
    .select("id,body,snippet,reply_draft,reply_state,reply_error,replied_at,is_read")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const r = data as {
    id: string;
    body: string | null;
    snippet: string | null;
    reply_draft: string | null;
    reply_state: string | null;
    reply_error: string | null;
    replied_at: string | null;
    is_read: boolean | null;
  } | null;
  if (!r) return null;
  let isRead = Boolean(r.is_read);
  if (!isRead) {
    const { error: ue } = await db.from("emails").update({ is_read: true }).eq("id", id);
    if (!ue) isRead = true;
  }
  const body = r.body ?? r.snippet;
  return {
    id: r.id,
    body: body === null ? null : body.slice(0, BODY_MAX),
    bodyCut: (body?.length ?? 0) > BODY_MAX,
    reply_draft: r.reply_draft,
    reply_state: r.reply_state,
    reply_error: r.reply_error,
    replied_at: r.replied_at,
    is_read: isRead,
  };
}
