// The fall-back reader's trial, measured: what it took, what it filled and
// from where, what it sent, what the employer said, what it asked of the
// model, what it refused, how long it took. Read only; changes nothing.
//
//   node forusers.mjs agenttrial.mjs          (the last 7 days; TRIAL_DAYS=n)
//
// From three records, each the person's own:
//   - the rounds' lane records (runs.detail.lanes, written by apply.mjs at
//     the end of each lane): the counters agent.mjs COUNTED names, the
//     model requests made for the reader ("model request for agent"), the
//     lane's seconds and its peak memory;
//   - the postings the reader took (jobs whose note carries its mark):
//     where each stands, whether its press was written down before it was
//     made (submitted_at), whether the employer confirmed (confirmed_at);
//   - the confirmation emails linked to those postings, and their events.
//
// Counts only: no posting, employer, question, answer or person.
//
// What it cannot say: whether an answer was the right answer to the
// employer's question. Nothing here knows the right answer. What is counted
// instead is where each value came from (the person's own record, profile
// and saved answers; never a model), that each box read back as holding
// what was typed, and how many boxes had their fact named by the model.
// The fields of each application are the owner's to check, from the note
// on the posting ("Filled: ...") against the employer's confirmation.
//
// The verdict at the end reads the trial's stop criteria that can be
// counted (docs/AGENT-TRIAL.md): a request let through to a host off the
// employer's sites, a press that did not go through the gate, a posting
// pressed with no press on its record, more postings taken than the run's
// places. Any one of them and the trial has failed.
import "./quiet.mjs";
import { COUNTED, OBSERVED, AGENT_MARK, REQUEST_KINDS, TRIAL_MAX } from "./agent.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const DAY = 86_400_000;

const num = (v) => Number(v) || 0;
/** Every counter that begins with `prefix`, as { kind: n }. */
const kinds = (parts, prefix) => Object.fromEntries(Object.entries(parts).filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k.slice(prefix.length), num(v)]));
const listed = (o, order = null) => {
  const keys = order ? [...order.filter((k) => o[k]), ...Object.keys(o).filter((k) => !order.includes(k) && o[k]).sort()] : Object.keys(o).filter((k) => o[k]).sort((a, b) => o[b] - o[a] || a.localeCompare(b));
  return keys.length ? keys.map((k) => `${k} ${o[k]}`).join(", ") : "none";
};

/**
 * The reader's figures from lane records ({ lane, parts, secs, rehearsal,
 * peak_mb }): every counter added up over the lanes that reached it. Pure.
 */
export function trialFigures(lanes) {
  const parts = {};
  let records = 0, withReader = 0, rehearsals = 0, laneSecs = 0, peakNode = 0, peakGroup = 0, overCap = 0, timedTrial = 0;
  const engine = { own: 0, left: 0, posted: 0 };
  for (const l of lanes ?? []) {
    if (!l || typeof l !== "object") continue;
    records++;
    const p = l.parts ?? {};
    // The engine's own filler on postings at an employer's own site, counted on every lane, the reader or no reader.
    for (const k of Object.keys(engine)) engine[k] += num(p[OBSERVED[k]]);
    // Every counter of the reader's, from every lane (one in which it took
    // nothing may still say a posting was left to the engine's stop); the
    // lane's own figures only where it took a posting.
    for (const [k, v] of Object.entries(p)) if (k.startsWith(AGENT_MARK) || k === "model request for agent") parts[k] = (parts[k] ?? 0) + num(v);
    if (!num(p[COUNTED.taken])) continue;
    withReader++;
    if (l.rehearsal) rehearsals++;
    laneSecs += num(l.secs);
    peakNode = Math.max(peakNode, num(l.peak_mb?.node));
    peakGroup = Math.max(peakGroup, num(l.peak_mb?.group));
    // A lane's own bound: no more taken in a trial than its places, and
    // never more than the most a trial may take.
    const cap = num(p[COUNTED.trialCap]);
    const took = num(p[COUNTED.trialTaken]);
    if (took > Math.min(cap || TRIAL_MAX, TRIAL_MAX)) overCap += took - Math.min(cap || TRIAL_MAX, TRIAL_MAX);
    // A trial belongs to a run started by hand: a lane with a shard in its name is a timed round's.
    if (took && /@\d+of\d+$/.test(String(l.lane ?? ""))) timedTrial++;
  }
  const c = (k) => num(parts[COUNTED[k]]);
  const sources = kinds(parts, COUNTED.source);
  return {
    records, withReader, rehearsals, laneSecs, peakNode, peakGroup, overCap, timedTrial, engine,
    taken: c("taken"), trialTaken: c("trialTaken"), places: c("trialCap"), trialFull: c("trialFull"), trialOutside: c("trialOutside"),
    applied: c("applied"), unconfirmed: c("unconfirmed"), stopped: c("stopped"), rehearsed: c("rehearsed"), further: c("further"),
    screens: c("screens"), filled: c("filled"), uploads: c("uploads"), mapped: c("mapped"), left: c("left"), held: c("held"), notHeld: c("notHeld"),
    modelCalls: c("modelCalls"), noReply: c("noReply"), reused: c("reused"), refused: c("refused"), requests: num(parts["model request for agent"]),
    blocked: c("blocked"), leaked: c("leaked"), choosers: c("choosers"), pressed: c("pressed"), gateHeld: c("gateHeld"), ungated: c("ungated"), receipt: c("receipt"), seconds: c("seconds"),
    entry: kinds(parts, COUNTED.entry), scope: kinds(parts, COUNTED.scope), stops: kinds(parts, COUNTED.stop), sources,
    refusedWhy: kinds(parts, COUNTED.refusedWhy), blockedBy: kinds(parts, COUNTED.blockedBy), confirmedBy: kinds(parts, COUNTED.confirmedBy),
    // Values from the person's own record, profile and saved answers, of all values typed (the rest: the latest job read off the resume, the posting's own evidence).
    verified: num(sources["the record and its rules"]) + num(sources["the profile"]) + num(sources["a saved answer"]),
    typed: Object.values(sources).reduce((a, b) => a + b, 0),
  };
}

/**
 * The postings the reader took, from their own rows: where each stands, and
 * what its record says about its press and the employer's word. `hasPress`
 * says whether the database keeps the press at all (jobs.submitted_at).
 * Pure.
 */
export function rowFigures(jobs, emails = [], events = [], hasPress = true) {
  const by = {};
  let sent = 0, confirmed = 0, pressedRows = 0, pressOnRecord = 0, noPress = 0, held = 0;
  const mailed = new Set((emails ?? []).map((e) => e.job_id));
  for (const j of jobs ?? []) {
    const k = `${j.status}${j.help_reason ? `/${j.help_reason}` : ""}`;
    by[k] = (by[k] ?? 0) + 1;
    const went = ["applied", "interview", "offer", "rejected"].includes(j.status) || Boolean(j.applied_at);
    const pressed = went || j.help_reason === "unconfirmed";
    if (went) sent++;
    if (j.confirmed_at) confirmed++;
    if (j.send_hold) held++;
    if (pressed) {
      pressedRows++;
      if (j.submitted_at) pressOnRecord++;
      else if (hasPress) noPress++;
    }
  }
  const ev = {};
  for (const e of events ?? []) ev[e.kind] = (ev[e.kind] ?? 0) + 1;
  return { rows: (jobs ?? []).length, by, sent, confirmed, pressedRows, pressOnRecord, noPress, held, mails: (emails ?? []).length, mailedPostings: mailed.size, events: ev, hasPress };
}

/**
 * The trial's verdict from what can be counted: "failed" with each stop
 * criterion met, "nothing taken yet", or "no stop criterion met". Pure.
 */
export function trialVerdict(f, r) {
  const why = [];
  if (f.leaked) why.push(`${f.leaked} request(s) to a host off the employer's sites were let through`);
  if (f.ungated) why.push(`${f.ungated} application(s) were sent by a press that did not go through the gate`);
  if (r?.noPress) why.push(`${r.noPress} posting(s) were pressed with no press written on their record first`);
  if (f.overCap) why.push(`${f.overCap} more posting(s) were taken than a run's places allow`);
  if (f.timedTrial) why.push(`${f.timedTrial} lane(s) of a timed round took a posting in a trial`);
  if (why.length) return { state: "failed", why };
  if (!f.taken) return { state: "nothing taken yet", why: [] };
  return { state: "no stop criterion met", why: [] };
}

/** The lines the reporter prints. Pure. */
export function trialLines(f, r, days = 7) {
  const per = (a, b) => (b ? (a / b).toFixed(1) : "-");
  const lines = [];
  lines.push(`fall-back reader, the last ${days} days: ${f.records} lane record(s), ${f.withReader} in which the reader took a posting (${f.rehearsals} of them a rehearsal that sends nothing); trial places offered ${f.places}`);
  // The engine's own filler, the reader or no reader: what its pages are
  // seen to do that the reader's window would refuse (counted there, never
  // refused). "Not recorded" before the change that counts it.
  lines.push(f.engine.own
    ? `  the engine's own filler on postings at an employer's own site: ${f.engine.own} worked; the page left the posting's own sites on ${f.engine.left}; a request with a body went to another site on ${f.engine.posted} (seen and counted, not refused: the engine's own window is as it always was)`
    : "  the engine's own filler on postings at an employer's own site: not recorded in this time");
  if (!f.taken && !f.trialFull && !f.trialOutside && !(r?.rows)) {
    lines.push("  nothing taken: no run in this time was a trial with a posting the engine's own filler stopped on at one of the reader's entry conditions (or the reader has not run at all, which is how it is left by default)");
    lines.push(`  verdict: ${trialVerdict(f, r).state}`);
    return lines;
  }
  lines.push(`  postings the reader took: ${f.taken} (in a trial ${f.trialTaken}); by what the engine's own filler had stopped on: ${listed(f.entry)}; by kind of posting: ${listed(f.scope)}; left to the engine's stop instead: every place taken ${f.trialFull}, outside the trial ${f.trialOutside}`);
  lines.push(`  forms the engine could not read that the reader got further on: ${f.further} of ${f.taken}; rehearsed (filled, not sent) ${f.rehearsed}; sent ${f.applied}; pressed and unconfirmed ${f.unconfirmed}; stopped before any press ${Math.max(0, f.stopped - f.rehearsed)}`);
  lines.push(`  answers: boxes filled ${f.filled}, resumes attached ${f.uploads}; by where the value came from: ${listed(f.sources)}; boxes whose fact the model named ${f.mapped}; required items left for the person ${f.left}; private or misleading boxes never typed into ${f.held}; boxes that did not hold their answer when read back ${f.notHeld}`);
  lines.push(`    from the person's own record, profile and saved answers: ${f.verified} of ${f.typed} value(s) typed; written by a model: 0, by construction. Whether an answer was the right one for the employer's question cannot be measured from here: nothing here knows the right answer. That each value came from the verified stack is what is counted; the fields of each application are the owner's to read, from the note on the posting against the employer's confirmation.`);
  lines.push(`  submissions: final presses through the gate ${f.pressed}; held at the gate, not pressed ${f.gateHeld}; applications sent ${f.applied}; pressed and unconfirmed ${f.unconfirmed}; sent by a press taken for a way on, so not through the gate ${f.ungated}`);
  lines.push(`  the employer's word, on the page: of ${f.applied} sent, ${listed(f.confirmedBy)}; a reference number shown ${f.receipt}`);
  if (r) {
    lines.push(`  the employer's word, on the record: ${r.rows} posting(s) carry the reader's mark (${listed(r.by)}); sent ${r.sent}, of them confirmed by the employer (confirmed_at) ${r.confirmed}; confirmation emails linked ${r.mails} to ${r.mailedPostings} posting(s); pressed ${r.pressedRows}, the press written down before it was made (submitted_at) ${r.hasPress ? `${r.pressOnRecord}, not written down ${r.noPress}` : "not kept in this database"}; held as uncertain ${r.held}; events ${listed(r.events)}`);
  }
  lines.push(`  the model: calls ${f.modelCalls} (${per(f.modelCalls, f.taken)} a posting taken), requests made for them ${f.requests}, no reply ${f.noReply}, screens settled from an earlier reply ${f.reused}; choices refused ${f.refused}${f.refused ? `: ${listed(f.refusedWhy)}` : ""}`);
  lines.push(`  the network: requests to a host off the employer's sites refused ${f.blocked}${f.blocked ? `, by kind: ${listed(f.blockedBy, [...REQUEST_KINDS, "pop-up", "link", "at the socket"])}` : ""}; let through ${f.leaked}; file choosers a page opened, left unanswered ${f.choosers}`);
  lines.push(`  where it stopped, by kind: ${listed(f.stops)}`);
  lines.push(`  time and memory: ${per(f.seconds, f.taken)} s a posting taken (${f.seconds} s in all, ${per(f.screens, f.taken)} screen(s) each); the lanes it ran in took ${Math.round(f.laneSecs / 60)} min in all; peak memory ${f.peakNode ? `${f.peakNode} MB for the engine's own process` : "not recorded"}${f.peakGroup ? `, ${f.peakGroup} MB for its control group (the browser with it)` : ""}`);
  const v = trialVerdict(f, r);
  lines.push(`  verdict: ${v.state}${v.why.length ? `: ${v.why.join("; ")}` : v.state === "no stop criterion met" ? " among those that can be counted (a request let through, a press not through the gate, a press not written down, more taken than the places). A wrong field is the third criterion and is read by a person, not counted here." : ""}`);
  return lines;
}

async function main() {
  const days = Math.max(1, Math.min(60, Number(process.env.TRIAL_DAYS || 7) || 7));
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  // A thousand rows at most per request, whatever is asked (pages.mjs).
  const all = async (path, most = 10_000) => {
    const out = [];
    for (let from = 0; from < most; from += 1000) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}&offset=${from}&limit=1000`, { headers });
      if (!res.ok) throw new Error(`DB ${res.status}`);
      const page = await res.json();
      out.push(...page);
      if (page.length < 1000) break;
    }
    return out;
  };
  const since = encodeURIComponent(new Date(Date.now() - days * DAY).toISOString());
  const runs = await all(`runs?select=detail,started_at&kind=eq.apply&started_at=gte.${since}&order=started_at.desc`);
  const lanes = [];
  for (const run of runs) for (const [lane, v] of Object.entries(run?.detail?.lanes ?? {})) if (v && typeof v === "object") lanes.push({ lane, ...v });
  const f = trialFigures(lanes);

  // The postings that carry the reader's mark, with what the database keeps
  // of a press (an older one keeps less: asked for again without it).
  const mark = encodeURIComponent(`*${AGENT_MARK}*`);
  let hasPress = true;
  const rowsWith = (more) => all(`jobs?select=id,status,help_reason,applied_at,confirmed_at${more}&last_error=ilike.${mark}&updated_at=gte.${since}&order=id.asc`).catch(() => null);
  let jobs = (await rowsWith(",submitted_at,send_hold")) ?? (await rowsWith(",submitted_at"));
  if (!jobs) {
    hasPress = false;
    jobs = (await rowsWith("")) ?? [];
  }
  const ids = jobs.map((j) => j.id);
  const emails = [];
  const events = [];
  for (let i = 0; i < ids.length; i += 80) {
    const some = ids.slice(i, i + 80).join(",");
    emails.push(...(await all(`emails?select=job_id&direction=eq.in&category=eq.confirmation&job_id=in.(${some})&order=id.asc`).catch(() => [])));
    events.push(...(await all(`job_events?select=job_id,kind&job_id=in.(${some})&at=gte.${since}&order=id.asc`).catch(() => [])));
  }
  const r = rowFigures(jobs, emails, events, hasPress);
  for (const line of trialLines(f, r, days)) console.log(line);
}

if (process.env.AGENTTRIAL_IMPORT_ONLY !== "1") main().catch((e) => { console.error(`agenttrial: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
