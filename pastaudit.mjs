// The accuracy safeguards of 29 Nov, per person, in counts.
//
//   node forusers.mjs pastaudit.mjs
//
// For each person, with their own session:
//  - the profile's default facts held for their confirmation (factgate.mjs)
//    and the postings parked on one, and the statements answered;
//  - postings held at the database level because their sending is
//    uncertain (jobs.send_hold, migration 20261129171000), of those with no
//    press on record (the legacy ones), and the decisions to send one again
//    the person has made;
//  - their private audit of applications already sent that may have rested
//    on something they never said (audit_past_applications, migration
//    20261129172000), rebuilt from their rows: how many, how strongly
//    known, and by kind.
//
// The audit's rows stay in the database, for the person alone; this prints
// counts, kinds and the profile's field names only, never a question, an
// answer, an employer or a value. Nothing is sent, resent or moved.
import "./quiet.mjs";
import { allRows } from "./pages.mjs";
import { heldFacts, statementsFrom, FACT_ITEM } from "./factgate.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};

/** The lines printed for one person, from what was read (counts only). */
export function auditLines({ marksThere, held, statements, parkedOnFacts, holds, legacyHolds, reconsidered, audit }) {
  const out = [];
  out.push(marksThere
    ? `default facts held for confirmation: ${held.length}${held.length ? ` (${held.join(", ")})` : ""}; postings parked on one: ${parkedOnFacts}; statements answered: ${Object.keys(statements).length} of 4`
    : "default facts: the review's record is not in this database yet (migration 20261129110000), so nothing is held");
  out.push(holds === null
    ? "sends held by the database: not yet (migration 20261129171000)"
    : `sends held by the database as uncertain: ${holds} (with no press on record: ${legacyHolds}); sent again on purpose by the person: ${reconsidered ?? 0}`);
  if (!audit) out.push("past applications audit: not yet (migration 20261129172000)");
  else {
    const kinds = Object.entries(audit.byBasis ?? {}).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", ");
    out.push(`past applications audit: ${audit.rows ?? 0} of ${audit.sent ?? 0} sent or uncertain may have rested on something unconfirmed (linked ${audit.linked ?? 0}, possible ${audit.possible ?? 0}; looked at by the person ${audit.reviewed ?? 0})`);
    out.push(`  by kind: ${kinds || "none"}`);
  }
  return out;
}

async function main() {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const get = async (path) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    return res.json();
  };
  const count = async (path) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { method: "HEAD", headers: { ...headers, Prefer: "count=exact" } });
    return res.ok ? Number(String(res.headers.get("content-range") ?? "").split("/")[1]) || 0 : null;
  };
  const [profile] = await get("profile?id=eq.1&select=*");
  if (!profile) {
    console.log("no profile yet: nothing to report");
    return;
  }
  const marks = await allRows(get, "review_marks?select=item,state,value&order=item.asc", 5000).catch(() => null);
  const held = marks ? heldFacts(profile, marks) : [];
  const items = held.map((f) => FACT_ITEM[f]);
  const parked = items.length ? await allRows(get, "jobs?status=eq.needs_help&help_reason=eq.incomplete&select=last_error", 20000).catch(() => []) : [];
  const parkedOnFacts = parked.filter((j) => items.some((q) => String(j.last_error ?? "").includes(q))).length;
  const holds = await count("jobs?send_hold=not.is.null&select=id");
  const legacyHolds = holds === null ? null : await count("jobs?send_hold=not.is.null&submitted_at=is.null&select=id");
  const reconsidered = await count("posting_reconsiderations?select=id");
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/audit_past_applications`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: "{}" });
  const audit = res.ok ? await res.json() : null;
  for (const line of auditLines({ marksThere: marks !== null, held, statements: statementsFrom(marks ?? []), parkedOnFacts, holds, legacyHolds, reconsidered, audit })) console.log(line);
}

if (process.env.PASTAUDIT_IMPORT_ONLY !== "1") main().catch((err) => { console.error(`pastaudit: ${String(err?.message ?? err).slice(0, 120)}`); process.exit(1); });
