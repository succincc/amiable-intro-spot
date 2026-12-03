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
import { answerVersion, factVersion, statementVersion, waitingVersion } from "@/lib/questionspage";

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
type Raw =
  | { kind: "fact"; old: unknown; mark: Mark | null }
  | { kind: "statement"; mark: Mark | null }
  | { kind: "answer"; id: string; answer: string | null; provenanceAt: string | null };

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
      /** What was read, which a write compares against (compare-and-set on the very state whose version was checked). */
      raw: Raw;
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
      version: factVersion(onFile, mark),
      kind: spec.kind,
      options: spec.options,
      question: spec.label,
      profileField: k.field,
      raw: { kind: "fact", old: (p as Record<string, unknown> | null)?.[k.field] ?? null, mark },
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
      version: statementVersion(mark),
      kind: "yesno",
      options: ["Yes", "No"],
      question: label,
      profileField: null,
      raw: { kind: "statement", mark },
    };
  }
  const { data, error } = await db
    .from("answers")
    .select("id,question,answer,field_type,options,provenance,provenance_at")
    .eq("q_key", k.qKey)
    .maybeSingle();
  if (error) return { ok: false, message: error.message };
  const row = data as {
    id: string;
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
    version: answerVersion(text(row.answer), row.provenance, row.provenance_at),
    kind: kindOf(k.qKey, options, row.field_type),
    options,
    question: row.question ?? k.qKey,
    profileField: null,
    raw: { kind: "answer", id: row.id, answer: row.answer, provenanceAt: row.provenance_at },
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
    const version = waitingVersion(entry);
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
  const raw = st.raw;
  const lost = async () => {
    const now = await confirmedState(db, input.key);
    return conflict(now.ok ? now.value : null, now.ok ? now.version : st.version);
  };
  if (k.kind === "fact" && raw.kind === "fact") {
    name = k.field;
    const value = k.field === "salary_expectation" ? Math.round(Number(clean.value)) : clean.value;
    // Compare-and-set on the value read with the version checked above.
    let q = db
      .from("profile")
      .update({ [k.field]: value })
      .eq("id", 1);
    q = raw.old === null ? q.is(k.field, null) : q.eq(k.field, raw.old);
    const { data: rows, error } = await q.select("id");
    if (error) return failed(error);
    if (!Array.isArray(rows) || rows.length !== 1) return lost();
    // The confirmation beside it; where that cannot be written, the column goes back to what it was, so a
    // "failed" is never a half-saved fact (a value on file without the person's confirmation).
    // The column is the person's now (the compare-and-set above serialised it). For some facts the database
    // itself confirms the value it was saved at (questionnaire_profile_saved); otherwise it is confirmed here.
    const { mark: now, error: ne } = await markOf(db, `fact:${k.field}`);
    const already = !ne && now?.state === "confirmed" && text(now.value) === String(value);
    const mq = already
      ? Promise.resolve({ data: [{ item: `fact:${k.field}` }], error: null })
      : db
          .from("review_marks")
          .upsert(
            { item: `fact:${k.field}`, state: "confirmed", value: String(value), at },
            { onConflict: "user_id,item" },
          )
          .select("item");
    const { data: marked, error: me } = await mq;
    if (me || !Array.isArray(marked) || marked.length !== 1) {
      const { data: back, error: be } = await db
        .from("profile")
        .update({ [k.field]: raw.old })
        .eq("id", 1)
        .eq(k.field, value)
        .select("id");
      const undone = !be && Array.isArray(back) && back.length === 1;
      return failed(
        undone
          ? `Not saved: ${me?.message ?? "the confirmation could not be written"}. Nothing was changed.`
          : "Saved the value but not its confirmation: confirm it again.",
      );
    }
  } else if (k.kind === "statement" && raw.kind === "statement") {
    name = k.statement;
    const item = `statement:${k.statement}`;
    if (raw.mark) {
      let q = db
        .from("review_marks")
        .update({ state: "confirmed", value: clean.value, at })
        .eq("item", item);
      q = raw.mark.at === null ? q.is("at", null) : q.eq("at", raw.mark.at);
      const { data: rows, error } = await q.select("item");
      if (error) return failed(error);
      if (!Array.isArray(rows) || rows.length !== 1) return lost();
    } else {
      const { error } = await db
        .from("review_marks")
        .insert({ item, state: "confirmed", value: clean.value, at });
      if (error) return error.code === "23505" ? lost() : failed(error);
    }
  } else if (k.kind === "answer" && raw.kind === "answer") {
    name = k.qKey;
    // Compare-and-set on the row read with the version checked above: when it was last said (a short value),
    // and the answer itself where it is short enough to compare in a request.
    let q = db
      .from("answers")
      .update({ answer: clean.value, confirmed: true, generated: false, provenance: "person" })
      .eq("id", raw.id);
    q =
      raw.provenanceAt === null
        ? q.is("provenance_at", null)
        : q.eq("provenance_at", raw.provenanceAt);
    if (raw.answer === null) q = q.is("answer", null);
    else if (raw.answer.length <= 400) q = q.eq("answer", raw.answer);
    const { data: rows, error } = await q.select("id");
    if (error) return failed(error);
    if (!Array.isArray(rows) || rows.length !== 1) return lost();
  } else return failed("Nothing to save.");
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
