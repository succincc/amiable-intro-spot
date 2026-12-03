// Sponsorship rows on the Answers page, end to end (asr/rec5; production pass 47046133730): the person confirmed both
// U.S. facts in the review; rows waiting with the form's two-line lists must be answered by the Answers page's own
// pass (apply.mjs refreshAnswers, ANSWERS_ONLY) and the held postings released by the Resolve All pass.
// SYNTHETIC, isolated (local Postgres, PostgREST, every migration). Prints counts and checks only.
process.env.E2E_MIGRATIONS = "1";
process.env.RESOLVEALL_IMPORT_ONLY = "1";
const { stack, stopAll, psql, round } = await import("./stack.mjs");
const UID = "00000000-0000-4000-8000-000000000001";
const ROWS = [
  // As production stores them (passes 47046133730, 47050250840, 47054551193: lower case, the masked prefixes printed
  // there, the line shapes the diagnosis printed), with what forms put round them: examples, an answering instruction.
  ["will you now or in the future require the company to file, transfer, and/or sponsor an employment-based visa petition on your behalf? (e.g., h-1b, tn, e-3, o-1, and permanent residency)", ["Yes - I will need sponsorship", "No - I will not need sponsorship"]],
  ["will you now or in the future require sponsorship for employment visa status (e.g., h-1b visa status)? answer yes if you are on opt, cpt or stem opt and will need sponsorship later.", ["Yes, I will need the company to sponsor my work visa", "No, I will not need the company to sponsor my work visa"]],
  ["will you now or in the future require the company to file, transfer, and/or sponsor an immigration case for employment visa status (e.g., h-1b visa status) to continue working in the u.s.?", ["Yes", "No"]],
  ["will you now or in the future require the company to file, transfer, and sponsor an employment-based visa petition (e.g. h-1b) on your behalf?", ["Yes", "No"]],
  ["will you now or in the future require the company to file, transfer, and/or sponsor an immigration case for employment visa status? will you now or in the future require the company to file, transfer, and/or for visa status (e.g., h-1b visa status)?", ["Yes", "No"]],
  ["are you legally authorized to work in the united states?", ["Yes, I am authorized to work in the U.S. for any employer", "Yes, I am authorized to work in the U.S. but will require sponsorship now or in the future", "I am not authorized to work in the U.S.", "I am on a student visa (F-1/OPT) or other status"]],
];
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
let failed = 0;
const check = (name, ok) => { console.log(`  ${ok ? "ok" : "FAILED"}: ${name}`); if (!ok) failed++; };
try {
  const notes = ROWS.map(([t]) => t);
  await stack(1, 3, {
    extraSql: `
      update public.profile set work_authorized = 'Yes', needs_sponsorship = 'No' where user_id = ${q(UID)};
      insert into public.review_marks (user_id, item, state, value, at) values
        (${q(UID)}, 'fact:work_authorized', 'confirmed', 'Yes', now()), (${q(UID)}, 'fact:needs_sponsorship', 'confirmed', 'No', now())
        on conflict do nothing;
      update public.jobs set status = 'needs_help', help_reason = 'incomplete', attempts = 1,
        last_error = ${q(`Filled 12 fields, but 2 required items are still empty. Each item is named whole. Stopped before clicking: ${notes.join("; ")}`)}
        where id in (select id from public.jobs order by company limit 3);
      ${ROWS.map(([t, o]) => `insert into public.answers (user_id, q_key, question, answer, confirmed, field_type, options) values (${q(UID)}, ${q(t.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim())}, ${q(t)}, '', false, 'radio', ${q(JSON.stringify(o))}::jsonb);`).join("\n")}`,
  });
  const r = await round({ ANSWERS_ONLY: "true", DRY_RUN: "true", MAX_JOBS: "0", CANDIDATE_INTEL: "1" });
  const lines = r.log.split("\n").filter((l) => /Answers page|still waiting|facts on file/.test(l));
  for (const l of lines) console.log(`  log: ${l.slice(0, 200)}`);
  const left = Number(psql(`select count(*) from public.answers where confirmed = false and (question ilike 'will you now or in the future require%' or question ilike 'are you legally authorized%')`));
  check("the Answers page's pass answers the sponsorship and authorization rows from the confirmed facts", left === 0);
  // The Resolve All pass, as the panel's save starts it: the two postings held only on those questions go back.
  const ra = await import("../../resolveall.mjs");
  const tokenR = await fetch(`${(await import("./stack.mjs")).REST}/auth/v1/token?grant_type=password`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "person1@example.test", password: "synthetic-1" }) });
  const token = (await tokenR.json()).access_token;
  const REST = (await import("./stack.mjs")).REST;
  const db = async (path, init = {}) => { const res = await fetch(`${REST}/rest/v1/${path}`, { ...init, headers: { apikey: "e2e", Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) } }); if (!res.ok) throw new Error(`DB ${res.status}`); const t = await res.text(); return t ? JSON.parse(t) : null; };
  const parked = () => Number(psql("select count(*) from public.jobs where status = 'needs_help' and help_reason = 'incomplete'"));
  if (parked() > 0) { const r2 = await ra.resolvePass({ db, keep: true, source: "button" }); console.log(`  pass: released ${r2.released} of ${r2.releasable}; work questions left ${JSON.stringify(r2.workLeft)}`); }
  check("no posting stays held on those questions", parked() === 0);
} catch (e) {
  console.log(`FAILED to run (${String(e?.message ?? e).slice(0, 300)})`);
  failed++;
} finally { await stopAll(); }
process.exit(failed ? 1 : 0);
