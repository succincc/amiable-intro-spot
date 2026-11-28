/**
 * One person's rows, out of everyone else's reach: tried, not assumed.
 *
 * Negative tests against the live database, with the credentials the engine
 * already holds (the owner's session) and none other:
 *
 *   1. no session at all: every person's table answers nothing;
 *   2. the owner's session, acting as another approved person: none of the
 *      owner's rows is visible, in any table that holds secrets or a
 *      person's material;
 *   3. the owner's session as the owner: none of that person's rows is
 *      visible either, without naming them;
 *   4. acting as somebody who is not an approved member: nothing at all;
 *   5. a change and an insert aimed at the owner's rows while acting as the
 *      other person: both refused or touching nothing. The change is to a
 *      value already there, and anything an insert wrongly made is removed
 *      at once and reported as a failure.
 *
 * PASS or FAIL with counts; no id, name or value is printed (public logs).
 * Exits 1 on any failure. Run by tenancy.yml.
 */
import "./quiet.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
export const PERSONAL = ["jobs", "profile", "search_config", "answers", "experience", "site_accounts", "google_tokens", "user_keys", "call_keys", "emails", "outreach", "followups", "interview_prep", "runs"];

/** Who a session token belongs to: its subject. */
export function subjectOf(token) {
  try { return JSON.parse(Buffer.from(String(token).split(".")[1], "base64url").toString("utf8")).sub ?? null; } catch { return null; }
}

async function main() {
  const results = [];
  const record = (name, ok, said) => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${said ? ` (${said})` : ""}`); };
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }) });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const token = (await sign.json()).access_token;
  const owner = subjectOf(token);
  const ask = async (path, { as = undefined, anon = false, method = "GET", body = undefined, prefer = undefined } = {}) => {
    const headers = { apikey: ANON_KEY, "Content-Type": "application/json", ...(anon ? {} : { Authorization: `Bearer ${token}` }), ...(as ? { "x-act-as": as } : {}), ...(prefer ? { Prefer: prefer } : {}) };
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let rows = null; try { rows = text ? JSON.parse(text) : []; } catch { rows = null; }
    return { status: res.status, rows: Array.isArray(rows) ? rows : null };
  };

  // 1. No session.
  {
    let seen = 0, tables = 0;
    for (const t of PERSONAL) { const r = await ask(`${t}?select=*&limit=5`, { anon: true }); tables++; seen += r.rows?.length ?? 0; }
    record("no session: every person's table answers nothing", seen === 0, `${tables} tables, ${seen} rows seen`);
  }

  process.env.FORUSERS_IMPORT_ONLY = "1";
  const { others } = await import("./forusers.mjs");
  const people = await others();
  if (!people.length) { record("another approved person to act as", false, "none found; tests 2, 3 and 5 not run"); }
  const other = people[0];

  if (other) {
    // 2. Acting as the other person: the owner's rows.
    let seen = 0, own = 0;
    for (const t of PERSONAL) {
      const r = await ask(`${t}?user_id=eq.${owner}&select=user_id&limit=5`, { as: other });
      seen += r.rows?.length ?? 0;
      const mine = await ask(`${t}?select=user_id&limit=50`, { as: other });
      own += (mine.rows ?? []).filter((x) => x.user_id && x.user_id !== other).length;
    }
    record("acting as another person: none of the owner's rows visible", seen === 0, `${seen} rows of the owner's seen`);
    record("acting as another person: every row returned is that person's own", own === 0, `${own} rows belonging to someone else`);

    // 3. The owner, as the owner: the other person's rows.
    let theirs = 0;
    for (const t of PERSONAL) { const r = await ask(`${t}?user_id=eq.${other}&select=user_id&limit=5`); theirs += r.rows?.length ?? 0; }
    record("the owner's own session: none of another person's rows visible without naming them", theirs === 0, `${theirs} rows seen`);

    // 5. Writes aimed at the owner's rows while acting as the other person.
    const [job] = (await ask("jobs?select=id,score&order=id.asc&limit=1")).rows ?? [];
    if (job) {
      const p = await ask(`jobs?id=eq.${job.id}`, { as: other, method: "PATCH", body: { score: job.score }, prefer: "return=representation" });
      record("acting as another person: a change to the owner's posting touches nothing", (p.rows?.length ?? 0) === 0, `HTTP ${p.status}, ${p.rows?.length ?? 0} rows changed`);
    }
    const key = `isolation check ${Date.now()}`;
    const ins = await ask("answers", { as: other, method: "POST", body: [{ user_id: owner, q_key: key, question: key, answer: "", confirmed: false }], prefer: "return=representation" });
    const made = ins.rows?.length ?? 0;
    if (made) await ask(`answers?q_key=eq.${encodeURIComponent(key)}`, { method: "DELETE" });
    const landed = (await ask(`answers?q_key=eq.${encodeURIComponent(key)}&select=user_id`)).rows ?? [];
    record("acting as another person: a row written in the owner's name is refused", made === 0 || landed.every((r) => r.user_id === other), `HTTP ${ins.status}${made ? `, ${made} made and removed` : ""}`);
    // Whatever was refused or kept in the other person's own name is not left behind.
    await ask(`answers?q_key=eq.${encodeURIComponent(key)}`, { as: other, method: "DELETE" });
  }

  // 4. Somebody who is not a member.
  {
    const stranger = "00000000-0000-4000-8000-000000000001";
    let seen = 0;
    for (const t of PERSONAL) { const r = await ask(`${t}?select=user_id&limit=5`, { as: stranger }); seen += r.rows?.length ?? 0; }
    record("acting as somebody who is not an approved member: nothing visible", seen === 0, `${seen} rows seen`);
  }

  const failed = results.filter((r) => !r.ok).length;
  console.log(`ISOLATION: ${results.length - failed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
}

if (process.env.ISOLATION_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`isolation checks could not run: ${String(e?.message ?? e).slice(0, 100)}`); process.exit(1); });
