/* eslint-disable @typescript-eslint/no-explicit-any */
// mailcatchup.server.ts — the mailbox catch-up (rules in mailcatchup.ts; docs/RESILIENCE.md, "Gmail during
// downtime"). One person's mailbox per call, through their own scoped client.
//
// The cursor lives in email_sync.catchup_cursor (migration 20261204110000). Without that column the catch-up
// still reads from the newest message on file (less the overlap) and files what it finds, but keeps no
// cursor of its own: it says so (`persisted: false`).
import { CATCHUP, advanceCursor, catchUpQuery, type CatchUpOptions, type Seen } from "@/lib/mailcatchup";

type Deps = {
  now?: number;
  list?: (supabase: any, query: string, cap: number) => Promise<{ ids: string[]; more: boolean } | null>;
  fetchById?: (supabase: any, ids: string[]) => Promise<Array<{ message_id: string; received_at?: string | null }>>;
  ingest?: (supabase: any, messages: any[], opts: { handled?: string[] }) => Promise<{ errors?: number }>;
  opts?: CatchUpOptions;
};

/** The cursor and where it is kept: { cursor, rowId, column }. */
async function readCursor(supabase: any) {
  const { data, error } = await supabase.from("email_sync").select("id, catchup_cursor").order("id", { ascending: true }).limit(1);
  if (!error) return { cursor: (data?.[0]?.catchup_cursor as string | null) ?? null, rowId: (data?.[0]?.id as number | undefined) ?? null, column: true };
  // A database without the migration: no column, no cursor of our own.
  return { cursor: null, rowId: null, column: false };
}

/** Receive times of the given ids already filed (durably recorded before this pass). */
async function onFile(supabase: any, ids: string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from("emails").select("message_id, received_at").in("message_id", ids.slice(i, i + 100));
    if (error) throw new Error(`emails could not be read (${String(error.code ?? "error")})`);
    for (const r of data ?? []) out.set(String(r.message_id), r.received_at ?? null);
  }
  return out;
}

async function newestOnFile(supabase: any): Promise<string | null> {
  const { data } = await supabase.from("emails").select("received_at").eq("direction", "in").order("received_at", { ascending: false }).limit(1);
  return (data?.[0]?.received_at as string | null) ?? null;
}

export async function catchUp(supabase: any, deps: Deps = {}) {
  const o = deps.opts ?? CATCHUP;
  const now = deps.now ?? Date.now();
  const gm = deps.list && deps.fetchById ? null : await import("@/lib/gmail.server");
  const list = deps.list ?? gm!.listMessageIds;
  const fetchById = deps.fetchById ?? gm!.fetchMessagesById;
  const ingest = deps.ingest ?? (await import("@/lib/email.server")).ingestMessages;

  const at = await readCursor(supabase);
  // No cursor yet: start from the newest message on file (it is recorded), so the first pass covers any gap
  // since then; with nothing on file, the ordinary window.
  const start = at.cursor ?? (await newestOnFile(supabase).catch(() => null));
  const q = catchUpQuery(start, now, o);
  const listed = await list(supabase, q.query, o.listCap);
  if (!listed) return { ok: false as const, error: "no Gmail connection", persisted: at.column };
  // Gmail lists newest first; the catch-up goes oldest first and takes the oldest `cap` this call.
  const oldest = [...listed.ids].reverse();
  const take = oldest.slice(0, o.cap);
  const known = await onFile(supabase, take);
  const seen = new Map<string, Seen>();
  for (const id of take) if (known.has(id)) seen.set(id, { message_id: id, received_at: known.get(id) ?? null });
  const durable = new Set<string>(known.keys());
  let cursor = at.cursor;
  let read = 0;
  let filed = 0;
  let errors = 0;
  let saved = 0;
  let stopped = false;
  const save = async (to: string | null) => {
    if (!at.column || at.rowId === null || !to || to === at.cursor) return;
    const { error } = await supabase.from("email_sync").update({ catchup_cursor: to, catchup_at: new Date(now).toISOString() }).eq("id", at.rowId);
    if (error) throw new Error(`the cursor could not be saved (${String(error.code ?? "error")})`);
    at.cursor = to;
    saved++;
  };
  const toRead = take.filter((id) => !known.has(id));
  for (let i = 0; i < toRead.length && !stopped; i += o.batch) {
    const ids = toRead.slice(i, i + o.batch);
    const fetched = await fetchById(supabase, ids);
    read += fetched.length;
    for (const m of fetched) seen.set(m.message_id, { message_id: m.message_id, received_at: m.received_at ?? null });
    const handled: string[] = [];
    const r = await ingest(supabase, fetched, { handled });
    errors += Number(r?.errors ?? 0);
    // Durable: what the reading filed (its write answered without error) or left out on purpose, and what the
    // table holds now (read back).
    const back = await onFile(supabase, ids);
    for (const id of handled) durable.add(id);
    for (const [id, t] of back) { durable.add(id); if (!seen.get(id)?.received_at) seen.set(id, { message_id: id, received_at: t }); }
    filed += ids.filter((id) => back.has(id)).length;
    // The cursor over everything up to the end of this batch, oldest first; saved before the next batch.
    const upto = take.slice(0, take.indexOf(ids[ids.length - 1] ?? "") + 1).map((id) => seen.get(id) ?? { message_id: id, received_at: null });
    const adv = advanceCursor(cursor, upto, durable);
    cursor = adv.cursor;
    await save(cursor);
    if (adv.stoppedAt !== null) stopped = true;
  }
  // Every message of this call already on file: the cursor moves over them all the same.
  if (!toRead.length) {
    const adv = advanceCursor(cursor, take.map((id) => seen.get(id)!), durable);
    cursor = adv.cursor;
    await save(cursor);
  }
  return {
    ok: true as const,
    from: q.from,
    clamped: q.clamped,
    behind_h: q.behindH,
    listed: listed.ids.length,
    already: known.size,
    read,
    filed,
    errors,
    cursor_from: start,
    cursor_to: cursor,
    saved,
    persisted: at.column && at.rowId !== null,
    more: listed.more || oldest.length > take.length || stopped,
    stopped_at_unrecorded: stopped,
  };
}
