// An answer saved is an answer used (Operation Assurance, agent REC3; owner's P0 of 3 Dec 2026, items 5 and 6).
// Synthetic and isolated: a fresh database with the production structure (every migration since the baseline),
// the real database API (PostgREST) behind the stand-in sign-in, one synthetic person. Nothing real anywhere.
//
//   1. a posting is parked on a question nothing on the record answers (the applier's note and its waiting row);
//      the one answer engine (resolveall.mjs resolveQuestion) leaves it to the person: the baseline;
//   2. the person saves an answer the way the panel saves one (review.server.ts saveAnswerRows: the waiting row
//      updated with their answer, provenance "person", confirmed) through the database API with their own session;
//   3. the session ends; a new one reads the row back: it is there, theirs, confirmed;
//   4. the engine reads the person's record as every pathway reads it (resolveall.mjs readRecord: the pass and the
//      button; the round's own read, answers?confirmed=eq.true, for the applier's applierAnswer) and answers the
//      question with the saved answer, not as the person's;
//   5. the held posting is reconsidered with no Resolve All press: by the database on the save itself
//      (questionnaire_reconsider) and, where that did not, by the round's own step (answerback.mjs answerableBack),
//      which every round that leads runs; both put it back in the queue under the same guards.
// Exits 1 on any failed check. Counts and checks only in the output; no answer or label is printed.
//   PGHOST=... PGPORT=... POSTGREST_BIN=... E2E_DB=rec3_persist E2E_PGRST_PORT=3420 E2E_GATEWAY_PORT=3421 \
//   E2E_PORTAL_PORT=3422 node loadtest/e2e/answerpersist.mjs
// Every migration since the baseline, whatever the workflow's own input says: the save's reconsider step is one of them.
process.env.E2E_MIGRATIONS = "1";
process.env.RESOLVEALL_IMPORT_ONLY = "1";
const { stack, stopAll, psql, REST } = await import("./stack.mjs");

const QUESTION = "Are you comfortable working in a refrigerated warehouse environment?";
const NOTE = `Stopped before clicking: ${QUESTION}`;
let failed = 0;
const check = (name, ok) => { console.log(`  ${ok ? "ok" : "FAILED"}: ${name}`); if (!ok) failed++; };

async function tokenFor() {
  const r = await fetch(`${REST}/auth/v1/token?grant_type=password`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "person1@example.test", password: "synthetic-1" }) });
  return (await r.json()).access_token;
}
/** The person's own session, as the engine's signedIn() hands it to every pathway. */
async function session() {
  const token = await tokenFor();
  return async (path, init = {}) => {
    const res = await fetch(`${REST}/rest/v1/${path}`, { ...init, headers: { apikey: "e2e", Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    const t = await res.text();
    return t ? JSON.parse(t) : null;
  };
}

try {
  await stack(1, 3, {
    extraSql: `
      update public.jobs set status = 'needs_help', help_reason = 'incomplete', last_error = '${NOTE.replace(/'/g, "''")}', attempts = 1
        where id = (select id from public.jobs order by company limit 1);
      insert into public.answers (user_id, q_key, question, answer, confirmed, field_type, options)
        values ('00000000-0000-4000-8000-000000000001', '${QUESTION.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim()}',
                '${QUESTION}', '', false, 'radio', '["Yes","No"]'::jsonb);`,
  });
  const ra = await import("../../resolveall.mjs");
  const { answerableBack } = await import("../../answerback.mjs");
  const parked = () => Number(psql("select count(*) from public.jobs where status = 'needs_help' and help_reason = 'incomplete'"));
  console.log("answer persistence, end to end (synthetic, isolated)");

  // 1. The baseline: the person's question, nothing on the record answers it.
  let db = await session();
  let rec = await ra.readRecord(db);
  const before = ra.resolveQuestion(QUESTION, ["Yes", "No"], rec.ctx);
  check("before the save: the posting is held and the engine leaves the question to the person", parked() === 1 && before.source === "person");
  // asr/qz (foundation.mjs): the pass with its foundational list, read only (dryRun), kept for the panel in the real table's check.
  const dry = await ra.resolvePass({ db, keep: true, source: "round", dryRun: true, foundation: true });
  const fk = String(psql("select coalesce(jsonb_typeof(detail->'foundation'), 'none') from public.resolve_passes where source = 'round'")).trim();
  check("the pass keeps its foundational list for the panel (foundation.mjs: counted only; nothing released)", Array.isArray(dry.foundation) && dry.released === 0 && fk === "array" && parked() === 1);

  // 2. The save, as the panel makes it (saveAnswerRows' update of the waiting row), with the person's own session.
  const [row] = await db(`answers?question=eq.${encodeURIComponent(QUESTION)}&select=id,answer`);
  await db(`answers?id=eq.${row.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ answer: "Yes", provenance: "person", confirmed: true, generated: false }) });
  const byDatabase = parked() === 0;

  // 3. Signed out and in again: a new session reads the row back.
  db = await session();
  const [back] = await db(`answers?id=eq.${row.id}&select=answer,confirmed,provenance`);
  check("after signing out and in: the saved answer is in the database, confirmed and the person's", back?.answer === "Yes" && back?.confirmed === true && back?.provenance === "person");

  // 4. Every pathway reads it: the pass's (and the button's) record, and the round's own read for the applier.
  rec = await ra.readRecord(db);
  const after = ra.resolveQuestion(QUESTION, ["Yes", "No"], rec.ctx);
  check("the pass reads the saved answer and answers with it (resolveQuestion)", after.source !== "person" && after.answer === "Yes");
  const roundAnswers = await db("answers?confirmed=eq.true&select=q_key,question,answer,generated,provenance&order=q_key.asc");
  const typed = ra.applierAnswer(QUESTION, { ...rec.profileRow, posting_company: rec.jobs[0]?.company ?? "" }, null, [], { answers: roundAnswers });
  check("the applier's call answers with it from the round's own read (applierAnswer)", typed === "Yes");

  // 5. Reconsidered with no press: by the database on the save, else by the round's own step.
  console.log(`  the database put the posting back on the save itself: ${byDatabase ? "yes" : "no"}`);
  if (byDatabase) {
    // Parked again as it was, to prove the round's step on its own as well.
    psql("update public.jobs set status = 'needs_help', help_reason = 'incomplete', reoffered_for = null where status = 'queued' and last_error like 'Stopped before clicking: Are you comfortable%'");
  }
  check("held again for the round's own step", parked() === 1);
  // asr/rec3: the round's step reads the one record itself (resolveall.mjs readRecord): nothing of the round's own is handed in.
  const moved = await answerableBack({ db, submitColumn: Boolean(rec.columns?.submitted_at), reofferColumn: Boolean(rec.columns?.reoffered_for), greenhouse: false });
  check("one round's own step (answerableBack, reading the one record itself) puts the held posting back in the queue", moved === 1 && parked() === 0);

  // 6. The resolve pass itself (resolveall.mjs resolvePass: what the panel's save now starts, and the button and the
  //    clock's resolve.yml run), with the person's own session: it re-reads the record, applies the newly confirmed
  //    answer to the held posting, releases it, and keeps its own record for the panel.
  psql("update public.jobs set status = 'needs_help', help_reason = 'incomplete', reoffered_for = null where status = 'queued' and last_error like 'Stopped before clicking: Are you comfortable%'");
  check("held again for the pass", parked() === 1);
  const passed = await ra.resolvePass({ db, keep: true, source: "button" });
  const kept = Number(psql("select count(*) from public.resolve_passes where source = 'button' and released >= 1"));
  check("the resolve pass re-applies the saved answer and releases the held posting (resolvePass)", passed.released === 1 && passed.remaining.length === 0 && parked() === 0);
  check("the pass keeps its record for the panel, with the posting released", kept === 1);
  console.log(`answer persistence: ${failed ? `${failed} FAILED` : "every check passed"}`);
} catch (e) {
  console.log(`answer persistence: FAILED to run (${String(e?.message ?? e).slice(0, 200)})`);
  failed++;
} finally {
  await stopAll();
}
process.exit(failed ? 1 : 0);
