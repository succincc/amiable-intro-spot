// Every posting of a person's that is otherwise qualified and still not
// sent — in the queue, set out for the person, or held — by why, and by who
// can move it on: the person's own answer, this program, nobody (a human
// check, an employer's sign-in), or never again from here (it may already
// be with the employer). For the questions a parked posting waits on, the
// kinds of question (answerpath.mjs leftKind) and which kinds alone hold
// each posting. Counts and kinds only: no employer, no title, no answer.
//
//   node forusers.mjs unsent.mjs
//
// Read only. Built for the throughput review of 30 Nov (no application was
// sent by a timed round after 20:30 UTC): where the unsent ones stand.
import { hideNames } from "./quiet.mjs";
import { pathToFileURL } from "node:url";
import path from "node:path";
process.env.STUCK_IMPORT_ONLY = "1";
const { waitingClass } = await import("./stuck.mjs");
const { stopsOf, leftKind, machineStop } = await import("./answerpath.mjs");
const { readLocation, townAt, STATE_CODE } = await import("./geo.mjs");
const { vague } = await import("./placing.mjs");

const { statementFor, factOfQuestion, PERSON_TOPIC } = await import("./factgate.mjs");
const { questionKey } = await import("./normalize.mjs");

process.env.WATCHDOG_IMPORT_ONLY = "1";
process.env.CLAIMTRACE_IMPORT_ONLY = "1";
const { claimVerdict } = await import("./claimtrace.mjs");

const STATES = [...new Set(Object.values(STATE_CODE))];

/**
 * apx/ats: what a queued posting the claim's rules pass over is held by,
 * and who can move it on. "queued: claimable" counted every queued posting
 * with a distance and attempts left, whatever the claim's own rules said:
 * 204 for the owner on 1 Dec (verify 46692452587) of which 29 lay beyond the
 * radius, 54 were at three employers resting after human checks seen on
 * their opened postings, and 5 on own sites held until outbound protection.
 * With the claim's context (watchdog.mjs contextFor), a posting is
 * "claimable" only where claimtrace.mjs claimVerdict says so.
 */
export function queuedHeldBy(v) {
  if (v === "beyond the radius") return { cls: "queued: beyond the person's radius", recover: "the person's settings (never changed here)" };
  if (v === "outside the freshness rule") return { cls: "queued: outside the freshness rule", recover: "nobody here (the posting aged out)" };
  if (v.startsWith("employer resting")) return { cls: `queued: ${v}`, recover: "the next round once the rest ends" };
  if (v === "held: own site or unknown system") return { cls: "queued: held, own site or unknown system", recover: "this program (outbound protection, OWN_SITE_HOLD)" };
  if (v === "held: hiring system held by name") return { cls: "queued: held, hiring system held by name", recover: "the owner (HOLD_SYSTEMS)" };
  if (v === "employer at its day's limit") return { cls: "queued: employer at its day's limit", recover: "the next round" };
  if (v === "Submit pressed on record") return { cls: "held: Submit was or may have been pressed", recover: "never resent" };
  return { cls: `queued: ${v}`, recover: "this program" };
}

/**
 * A saved answer an apply round leaves unused because the person did not
 * say it (apply.mjs notTheirsNow), by why only: whose it is on record
 * (answers.provenance) and what makes it the person's alone (a statement's
 * wording, a person-only topic, or the fact it asks, named). Null where the
 * round uses it. As apply.mjs reads it, but every fact named (the round
 * withholds only the facts held that day). Pure.
 */
export function withheldWhy(a) {
  const q = String(a?.question || a?.q_key || "");
  if (!q) return null;
  if (a?.provenance === "person" || (a?.provenance == null && /^about you:/i.test(q.trim()))) return null;
  const who = a?.provenance ?? "not recorded";
  const st = statementFor(q);
  if (st) return `${who} | statement ${st}`;
  if (PERSON_TOPIC.test(questionKey(q))) return `${who} | a person-only topic`;
  const f = factOfQuestion(q);
  return f ? `${who} | fact ${f}` : null;
}
/**
 * Why a queued posting's location gives no distance, by kind only (never
 * the words): what geo.mjs reads of it, and for a piece it cannot read,
 * whether the town list holds its words in one state, several or none. Pure
 * but for the town list.
 */
export function placeWhy(location, title = "") {
  const loc = String(location ?? "").trim();
  if (!loc) return "no location on record";
  if (vague(loc)) return "a count of places, the posting's record not read yet";
  const r = readLocation(loc, { title });
  if (r.places.length) return "readable now (a town the list holds): measuring's next turn";
  if (r.onlyAbroad) return "abroad only";
  if (r.mode === "remote" && !r.unread.length) return "remote words only";
  if (r.towns.length) return "a town with its state the list does not hold (the geocoder's to find)";
  if (r.states.length && !r.unread.length) return "a state alone";
  const piece = String(r.unread[0] ?? loc);
  const words = piece.replace(/\([^)]*\)/g, " ").split(/\s*(?:,|-|:|\s[-–—]\s)\s*/).map((w) => w.trim()).filter((w) => w.length >= 3 && !/^(us|usa|united states)$/i.test(w));
  let inStates = 0;
  for (const w of words) { const n = STATES.filter((st) => townAt(w, st)).length; inStates = Math.max(inStates, n); }
  const named = r.states.length ? " (a state named too)" : "";
  if (inStates > 1) return `a town's name the list holds in ${inStates > 4 ? "5 or more" : inStates} states, no state written${named}`;
  if (inStates === 1) return `a town's name the list holds in one state, not read as it is written${named}`;
  return `no town the list holds${named}`;
}

/** Where one unsent posting stands: { cls, recover, kinds } (kinds: the person's question kinds, for a parked one). Pure. */
export function unsentClass(j, ctx = null) {
  const r = String(j?.help_reason ?? "");
  if (j?.send_hold || j?.submitted_at || r === "unconfirmed" || r === "interrupted") return { cls: "held: Submit was or may have been pressed", recover: "never resent", kinds: [] };
  if (j?.status === "queued") {
    if (j.remote !== true && j.distance_miles == null) return { cls: "queued: no distance measured yet", recover: "this program (measuring)", kinds: [] };
    if (Number(j.attempts ?? 0) >= 3) return { cls: "queued: out of attempts (3 tried)", recover: "this program", kinds: [] };
    // apx/ats: with the claim's context, "claimable" only where the claim's own rules take it.
    if (ctx) {
      const v = claimVerdict(j, ctx);
      if (v !== "claimable") return { ...queuedHeldBy(v), kinds: [] };
    }
    return { cls: "queued: claimable", recover: "the next round", kinds: [] };
  }
  const c = waitingClass(j);
  let kinds = [];
  if (r === "incomplete") {
    const company = String(j.company ?? "");
    // By its words even where the note kept only its start (the kind, not the answer, is what is counted).
    kinds = [...new Set(stopsOf(j.last_error).map((s) => leftKind(machineStop(s.item), company, false)))];
  }
  // Set out unopened by an employer- or system-wide human-check rule: the check is the portal's, never passed here.
  if (c.group === "set out by a rule, nothing seen on the posting") return { cls: c.group, recover: "a human check: set out by rule, unopened (external)", kinds };
  const recover = c.recover === "the person's answer" ? "the person's answer" : c.recover === "never" ? "nobody here (a person must)" : c.recover === "not to be resent" ? "never resent" : "this program";
  return { cls: `${c.group}`, recover, kinds };
}

/** The kinds a person-only stop is about: none of them this program's to answer. */
export const PERSON_ONLY_KINDS = new Set(["prior employment", "relative at the employer", "citizenship of listed countries", "topic prior", "topic sponsorship", "topic workauth", "topic citizenship", "topic clearance", "topic selfid", "topic criminal", "topic termination", "topic conflict", "topic restrictive", "topic age", "agreements", "people the person knows at the employer"]);

/**
 * The finest kind of one unsent posting's hold, under its class: for one set
 * out by a rule, which rule; for one parked on questions, the kinds of
 * question together; otherwise the class's own detail with its system. Pure.
 */
export function holdDetail(j, u) {
  const n = String(j?.last_error ?? "");
  const ats = String(j?.ats || "none");
  if (u.cls === "set out by a rule, nothing seen on the posting") {
    if (/asked for a human check on \d+ applications/i.test(n)) return `${ats}: the employer's portal asked for a human check on two or more applications in two weeks (employer-wide rule)`;
    if (/^SmartRecruiters/i.test(n)) return `${ats}: a system-wide human check met this week (system-wide rule)`;
    if (/handed to you unopened/i.test(n)) return `${ats}: its system's Submit meets a human check (handed to the person unopened)`;
    if (/held while one posting/i.test(n)) return `${ats}: held while one posting is opened to see whether the check stands`;
    return `${ats}: another rule`;
  }
  if (u.kinds?.length) return [...u.kinds].sort().join(" + ");
  if (u.cls.startsWith("queued") || u.cls.startsWith("held")) return ats;
  try { return `${waitingClass(j).detail}`.replace(/\d+/g, "N").slice(0, 90); } catch { return ats; }
}

/** Counts over many postings. Pure. */
export function summarize(rows, ctx = null) {
  const out = { total: 0, byClass: {}, byRecover: {}, byAts: {}, kindHolds: {}, combos: {}, onlyPersonKinds: 0, withAvailability: 0, availabilityAlone: 0, nested: {} };
  const add = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };
  for (const j of rows ?? []) {
    const u = unsentClass(j, ctx);
    out.total++;
    add(out.byClass, u.cls);
    add(out.byRecover, u.recover);
    add(out.byAts, `${j.ats ?? "none"} / ${u.recover}`);
    out.nested[u.recover] ??= {};
    out.nested[u.recover][u.cls] ??= {};
    add(out.nested[u.recover][u.cls], holdDetail(j, u));
    if (!u.kinds.length) continue;
    for (const k of u.kinds) add(out.kindHolds, k);
    add(out.combos, [...u.kinds].sort().join(" + "));
    if (u.kinds.every((k) => PERSON_ONLY_KINDS.has(k))) out.onlyPersonKinds++;
    if (u.kinds.includes("availability or schedule")) {
      out.withAvailability++;
      if (u.kinds.length === 1) out.availabilityAlone++;
    }
  }
  return out;
}

const sorted = (o, n = 40) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n));

async function main() {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const ANON_KEY = process.env.SUPABASE_ANON_KEY;
  const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, ...ACT_AS, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const get = async (q) => {
    const rows = [];
    for (let from = 0; from < 20000; from += 1000) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${q}&order=id.asc&offset=${from}&limit=1000`, { headers });
      if (!res.ok) throw new Error(`DB ${res.status}`);
      const page = await res.json();
      rows.push(...page);
      if (page.length < 1000) break;
    }
    return rows;
  };
  const base = "select=id,ats,company,title,location,status,help_reason,last_error,distance_miles,remote,attempts,applied_at,posted_at,updated_at";
  // send_hold and submitted_at where the database has them (migrations 20261129171000, 20261129090000); reoffered_for (fc-thru).
  const rows = await get(`jobs?status=in.(queued,needs_help)&applied_at=is.null&${base},send_hold,submitted_at,reoffered_for`)
    .catch(() => get(`jobs?status=in.(queued,needs_help)&applied_at=is.null&${base},send_hold,submitted_at`))
    .catch(() => get(`jobs?status=in.(queued,needs_help)&applied_at=is.null&${base}`));
  hideNames(rows.map((r) => r.company).filter(Boolean));
  // apx/ats: the claim's own context (watchdog.mjs contextFor, as apply.mjs reads it), so "claimable" means what the claim takes.
  // Any read that fails leaves the classes as they were (no context).
  let ctx = null;
  try {
    const { contextFor } = await import("./watchdog.mjs");
    const one = async (q) => { const res = await fetch(`${SUPABASE_URL}/rest/v1/${q}`, { headers }); if (!res.ok) throw new Error(`DB ${res.status}`); return res.json(); };
    const [profile] = await one("profile?id=eq.1&select=autopilot").catch(() => []);
    const [config] = await one("search_config?id=eq.1&select=daily_cap,radius_miles");
    const day = new Date(); day.setUTCHours(0, 0, 0, 0);
    const sent = await one(`jobs?applied_at=gte.${encodeURIComponent(day.toISOString())}&select=company,ats,applied_at&limit=1000`).catch(() => []);
    ctx = contextFor({ rows, sent, profile: profile ?? {}, config: config ?? {}, env: process.env });
  } catch { ctx = null; }
  const s = summarize(rows.filter((r) => r.help_reason !== "apply_yourself"), ctx);
  if (!ctx) console.log("  (the claim's context could not be read: queued postings with a distance and attempts left are counted claimable without the claim's other rules)");
  const unmeasured = rows.filter((r) => r.status === "queued" && r.remote !== true && r.distance_miles == null);
  console.log(`unsent and otherwise qualified (queued or set out, never sent; job-board postings the person applies to themselves left out): ${s.total}`);
  console.log(`  by who can move them on: ${JSON.stringify(sorted(s.byRecover))}`);
  console.log(`  by what holds them: ${JSON.stringify(sorted(s.byClass))}`);
  // Every posting once, so each level adds up to the one above it.
  {
    const sum = (o) => Object.values(o).reduce((a, b) => a + (typeof b === "number" ? b : sum(b)), 0);
    console.log(`  the whole breakdown (each level adds up to the one above; ${sum(s.nested)} in all):`);
    for (const [rec, classes] of Object.entries(s.nested).sort((a, b) => sum(b[1]) - sum(a[1]))) {
      console.log(`    ${rec}: ${sum(classes)}`);
      for (const [cls, details] of Object.entries(classes).sort((a, b) => sum(b[1]) - sum(a[1]))) {
        console.log(`      ${cls}: ${sum(details)}`);
        for (const [d, n] of Object.entries(details).sort((a, b) => b[1] - a[1])) console.log(`        ${String(n).padStart(4)} ${d}`);
      }
    }
  }
  console.log(`  by hiring system and who: ${JSON.stringify(sorted(s.byAts, 30))}`);
  console.log(`  parked on questions, postings each kind holds: ${JSON.stringify(sorted(s.kindHolds, 20))}`);
  console.log(`  parked on questions, by the kinds together (most first): ${JSON.stringify(sorted(s.combos, 12))}`);
  {
    const why = {};
    for (const r of unmeasured) { const w = placeWhy(r.location, r.title); why[w] = (why[w] ?? 0) + 1; }
    console.log(`  queued with no distance measured (${unmeasured.length}), why, by the location's kind: ${JSON.stringify(sorted(why))}`);
  }
  {
    // The saved answers a round leaves unused as not the person's (the "saved answer not used" count of each apply round).
    const answers = await get("answers?confirmed=eq.true&select=id,q_key,question,provenance,generated").catch(() => get("answers?confirmed=eq.true&select=id,q_key,question").catch(() => []));
    const why = {};
    for (const a of answers) { const w = withheldWhy(a); if (w) why[w] = (why[w] ?? 0) + 1; }
    // What the person has said about when they can work: answers about days, shifts, hours, weekends or nights, by whose on record (counts only).
    const avail = {};
    for (const a of answers) if (/\b(days?|shifts?|weekends?|nights?|evenings?|overnight|hours|availab\w*|schedule)\b/i.test(String(a.question || a.q_key || "")) && !/\bstart\b|notice period/i.test(String(a.question || a.q_key || ""))) avail[a.provenance ?? "not recorded"] = (avail[a.provenance ?? "not recorded"] ?? 0) + 1;
    console.log(`  saved answers about when the person can work (days, shifts, hours), by whose on record: ${JSON.stringify(sorted(avail))}`);
    console.log(`  saved answers confirmed on file ${answers.length}; left unused as not said by the person, by whose on record | why (a fact is withheld only while it is held): ${JSON.stringify(sorted(why))}`);
  }
  console.log(`  parked only on kinds that are the person's alone (prior employment, sponsorship, self-identification…; never answered here): ${s.onlyPersonKinds}; with an availability or schedule question ${s.withAvailability}, of those held by it alone ${s.availabilityAlone}`);
}

const isMain = (() => { try { return import.meta.url === pathToFileURL(path.resolve(process.argv[1] ?? "")).href; } catch { return false; } })();
if (isMain && process.env.UNSENT_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`unsent: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
