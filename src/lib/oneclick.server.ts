// ============================================================================
// oneclick.server.ts: one click on a structured answer, saved (oneclick.ts),
// with the signed-in person's own session only: nobody saves another person's
// answer, the owner included (own_rows; owner-least-privilege).
//
// Two kinds of key:
//   - an item waiting on the person (the review's key; section A of the
//     Questions page): saved through the review's own save (review.server.ts
//     saveReviewItem), which writes where the applier reads it and counts what
//     the database sent back. An item no longer waiting is "settled": nothing
//     is written (a second tab, or a retried click after its save went through).
//   - one of the person's confirmed facts, statements or answers (section B):
//     changed with a compare-and-set on the value it replaces (the row is
//     written only where it still holds the value the person saw), so two
//     tabs never silently overwrite each other.
// ============================================================================

import { decide, explicitReason, parseKey, versionOf, type OneClickResult } from "@/lib/oneclick";
import {
  cleanAnswer,
  kindOf,
  PROFILE_FIELDS,
  STATEMENT_LABELS,
  type Kind,
} from "@/lib/questionnaire";
import { reconsiderAfterSave } from "@/lib/answersaved.server";

type Err = { message: string; code?: string } | null;
export type OneClickDb = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (t: string) => any;
};

export type OneClickInput = {
  key: string;
  answer: string;
  seen?: string | null;
  confirm?: boolean;
};

const text = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s : null;
};
const failed = (e: Err | string): OneClickResult => ({
  state: "failed",
  message: typeof e === "string" ? e : String(e?.message ?? "The save did not go through."),
});
const conflict = (current: string | null, version: string): OneClickResult => ({
  state: "conflict",
  current,
  version,
  message:
    "This was changed elsewhere since the page was loaded. The current answer is shown; press again to replace it.",
});

type Mark = { item: string; state: string; value: string | null; at: string | null };

async function markOf(db: OneClickDb, item: string): Promise<{ mark: Mark | null; error: Err }> {
  const { data, error } = await db
    .from("review_marks")
    .select("item,state,value,at")
    .eq("item", item)
    .maybeSingle();
  return { mark: (data as Mark | null) ?? null, error };
}

/** What is on file for a confirmed item now, the person's own value (or null), and its version. */
export async function confirmedState(
  db: OneClickDb,
  key: string,
): Promise<
  | {
      value: string | null;
      version: string;
      kind: Kind;
      options: string[];
      question: string;
      profileField: string | null;
      ok: true;
    }
  | { ok: false; message: string }
> {
  const k = parseKey(key);
  if (!k || k.kind === "waiting")
    return { ok: false, message: "Not one of the confirmed answers." };
  if (k.kind === "fact") {
    const spec = PROFILE_FIELDS[k.field];
    if (!spec) return { ok: false, message: "That field is not one the Questions page saves." };
    const { data: p, error } = await db.from("profile").select(k.field).eq("id", 1).maybeSingle();
    if (error) return { ok: false, message: error.message };
    const { mark, error: me } = await markOf(db, `fact:${k.field}`);
    if (me) return { ok: false, message: me.message };
    const onFile = text((p as Record<string, unknown> | null)?.[k.field]);
    // The person's own only where they confirmed it (a column default is not theirs).
    const value = mark?.state === "confirmed" ? (onFile ?? text(mark.value)) : null;
    return {
      ok: true,
      value,
      version: versionOf([onFile, mark?.state ?? null, mark?.value ?? null, mark?.at ?? null]),
      kind: spec.kind,
      options: spec.options,
      question: spec.label,
      profileField: k.field,
    };
  }
  if (k.kind === "statement") {
    const label = STATEMENT_LABELS[k.statement];
    if (!label)
      return { ok: false, message: "That statement is not one the Questions page saves." };
    const { mark, error } = await markOf(db, `statement:${k.statement}`);
    if (error) return { ok: false, message: error.message };
    const value = mark?.state === "confirmed" ? text(mark.value) : null;
    return {
      ok: true,
      value,
      version: versionOf([mark?.state ?? null, mark?.value ?? null, mark?.at ?? null]),
      kind: "yesno",
      options: ["Yes", "No"],
      question: label,
      profileField: null,
    };
  }
  const { data, error } = await db
    .from("answers")
    .select("id,question,answer,field_type,options,provenance,provenance_at")
    .eq("q_key", k.qKey)
    .maybeSingle();
  if (error) return { ok: false, message: error.message };
  const row = data as {
    question: string | null;
    answer: string | null;
    field_type: string | null;
    options: unknown;
    provenance: string | null;
    provenance_at: string | null;
  } | null;
  if (!row) return { ok: false, message: "That answer is not on file." };
  const options = Array.isArray(row.options)
    ? row.options
        .map((o) => String(o ?? "").trim())
        .filter(Boolean)
        .slice(0, 40)
    : [];
  const value = row.provenance === "person" ? text(row.answer) : null;
  return {
    ok: true,
    value,
    version: versionOf([text(row.answer), row.provenance, row.provenance_at]),
    kind: kindOf(k.qKey, options, row.field_type),
    options,
    question: row.question ?? k.qKey,
    profileField: null,
  };
}

/** One click, saved or not, said truthfully. */
export async function saveOneClick(db: OneClickDb, input: OneClickInput): Promise<OneClickResult> {
  const k = parseKey(input.key);
  if (!k) return failed("Nothing to save.");
  // 1. An item waiting on the person (section A)?
  const { loadReview, saveReviewItem } = await import("@/lib/review.server");
  const { review } = await loadReview(db);
  const entry = review.entries.find((e) => e.key === input.key);
  if (entry) {
    const clean = cleanAnswer(entry.kind, entry.options, input.answer);
    if (!clean.ok) return failed(clean.message);
    const version = versionOf([entry.key, entry.onFile, entry.provenance, entry.conflicting]);
    const d = decide({
      current: null, // waiting: no value of the person's is on file for it
      version,
      answer: clean.value,
      seen: input.seen ?? null,
      explicit: explicitReason(entry),
      confirm: input.confirm === true,
    });
    if (d.act === "confirm")
      return { state: "confirm", reason: d.reason, value: clean.value, version };
    if (d.act === "conflict") return conflict(null, version);
    const r = await saveReviewItem(db, { key: entry.key, answer: input.answer, skip: false });
    if (!r.ok) return failed(r.message);
    const hook = await reconsiderAfterSave(db, {
      key: entry.key,
      target: "waiting",
      name: entry.profileField ?? entry.statement ?? null,
      previous: null,
      value: clean.value,
      reconsidered: r.reconsidered,
    });
    const after = entry.profileField
      ? await confirmedState(db, `fact:${entry.profileField}`)
      : entry.statement
        ? await confirmedState(db, `statement:${entry.statement}`)
        : null;
    return {
      state: "saved",
      unchanged: false,
      value: clean.value,
      version: after?.ok ? after.version : versionOf(["saved", entry.key, clean.value]),
      reconsidered: hook.reconsidered,
    };
  }
  if (k.kind === "waiting")
    return { state: "settled", message: "This no longer waits on an answer; nothing was changed." };

  // 2. One of the person's confirmed answers (section B): compare-and-set.
  const st = await confirmedState(db, input.key);
  if (!st.ok) return failed(st.message);
  const clean = cleanAnswer(st.kind, st.options, input.answer);
  if (!clean.ok) return failed(clean.message);
  const d = decide({
    current: st.value,
    version: st.version,
    answer: clean.value,
    seen: input.seen ?? null,
    explicit: explicitReason({
      question: st.question,
      key: input.key,
      profileField: st.profileField,
    }),
    confirm: input.confirm === true,
  });
  if (d.act === "unchanged")
    return {
      state: "saved",
      unchanged: true,
      value: st.value ?? clean.value,
      version: st.version,
      reconsidered: 0,
    };
  if (d.act === "confirm")
    return { state: "confirm", reason: d.reason, value: clean.value, version: st.version };
  if (d.act === "conflict") return conflict(st.value, st.version);

  const at = new Date().toISOString();
  let name: string;
  if (k.kind === "fact") {
    name = k.field;
    const value = k.field === "salary_expectation" ? Math.round(Number(clean.value)) : clean.value;
    const { data: p, error: pe } = await db
      .from("profile")
      .select(k.field)
      .eq("id", 1)
      .maybeSingle();
    if (pe) return failed(pe);
    const old = (p as Record<string, unknown> | null)?.[k.field];
    // Compare-and-set: written only where the column still holds what was read.
    let q = db
      .from("profile")
      .update({ [k.field]: value })
      .eq("id", 1);
    q = old === null || old === undefined ? q.is(k.field, null) : q.eq(k.field, old);
    const { data: rows, error } = await q.select("id");
    if (error) return failed(error);
    if (!Array.isArray(rows) || rows.length !== 1) {
      const now = await confirmedState(db, input.key);
      return conflict(now.ok ? now.value : null, now.ok ? now.version : st.version);
    }
    const { error: me } = await db
      .from("review_marks")
      .upsert(
        { item: `fact:${k.field}`, state: "confirmed", value: String(value), at },
        { onConflict: "user_id,item" },
      );
    if (me) return failed(me);
  } else if (k.kind === "statement") {
    name = k.statement;
    const item = `statement:${k.statement}`;
    const { mark, error: re } = await markOf(db, item);
    if (re) return failed(re);
    if (mark) {
      let q = db
        .from("review_marks")
        .update({ state: "confirmed", value: clean.value, at })
        .eq("item", item);
      q = mark.at === null ? q.is("at", null) : q.eq("at", mark.at);
      const { data: rows, error } = await q.select("item");
      if (error) return failed(error);
      if (!Array.isArray(rows) || rows.length !== 1) {
        const now = await confirmedState(db, input.key);
        return conflict(now.ok ? now.value : null, now.ok ? now.version : st.version);
      }
    } else {
      const { error } = await db
        .from("review_marks")
        .insert({ item, state: "confirmed", value: clean.value, at });
      if (error) {
        if (error.code === "23505") {
          const now = await confirmedState(db, input.key);
          return conflict(now.ok ? now.value : null, now.ok ? now.version : st.version);
        }
        return failed(error);
      }
    }
  } else {
    name = k.qKey;
    const { data: row, error: re } = await db
      .from("answers")
      .select("id,answer")
      .eq("q_key", k.qKey)
      .maybeSingle();
    if (re) return failed(re);
    const r0 = row as { id: string; answer: string | null } | null;
    if (!r0) return failed("That answer is not on file.");
    let q = db
      .from("answers")
      .update({ answer: clean.value, confirmed: true, generated: false, provenance: "person" })
      .eq("id", r0.id);
    q = r0.answer === null ? q.is("answer", null) : q.eq("answer", r0.answer);
    const { data: rows, error } = await q.select("id");
    if (error) return failed(error);
    if (!Array.isArray(rows) || rows.length !== 1) {
      const now = await confirmedState(db, input.key);
      return conflict(now.ok ? now.value : null, now.ok ? now.version : st.version);
    }
  }
  const after = await confirmedState(db, input.key);
  const hook = await reconsiderAfterSave(db, {
    key: input.key,
    target: k.kind,
    name,
    previous: st.value,
    value: clean.value,
    reconsidered: 0,
  });
  return {
    state: "saved",
    unchanged: false,
    value: after.ok ? (after.value ?? clean.value) : clean.value,
    version: after.ok ? after.version : versionOf(["saved", input.key, clean.value]),
    reconsidered: hook.reconsidered,
  };
}
