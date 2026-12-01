// What the read-only reporters share (latency.mjs, conversations.mjs,
// effectiveness.mjs, scorecard.mjs, platforms.mjs, attempts.mjs,
// outcomes.mjs): signing in as verify.mjs does, reading every page of a
// query, saying a spread of numbers with how many there were, and telling an
// application ApplyNow sent from one the person sent themselves.
//
// Reads only. Nothing here writes, and nothing it prints names anyone.

const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

/** The value at a fraction of the way along, nearest rank; null for none. */
export function quantile(xs, q) {
  const s = (xs ?? []).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const i = Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1));
  return s[i];
}

/** Median the usual way (the middle, or the mean of the two middles); null for none. */
export function median(xs) {
  const s = (xs ?? []).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** The fewest in a sample before its spread is more than an anecdote. */
export const SMALL = 10;

/** Hours, said briefly: minutes under one hour, hours to one place, days past two. */
export function hours(h) {
  if (!Number.isFinite(h)) return "-";
  if (h < 1) return `${Math.round(h * 60)} min`;
  if (h < 48) return `${h.toFixed(1)} h`;
  return `${(h / 24).toFixed(1)} d`;
}

/** "median 1.2 h, p90 5.0 h, n=34", or "none" — with the sample said small when it is. */
export function spread(xs) {
  const s = (xs ?? []).filter((x) => Number.isFinite(x));
  if (!s.length) return "none (n=0)";
  return `median ${hours(median(s))}, p90 ${hours(quantile(s, 0.9))}, n=${s.length}${s.length < SMALL ? " (small sample)" : ""}`;
}

/** A share as "12% (3 of 25)", or the count alone under `enough`. */
export function share(a, b, enough = 1) {
  if (!b) return "none yet (0 of 0)";
  return b >= enough ? `${Math.round((100 * a) / b)}% (${a} of ${b})` : `${a} of ${b}`;
}

// ---------------------------------------------------------------------------
// Who sent an application. jobs.apply_mode says it, and the database copies
// it into the posting's "sent" event (job_events.detail, 20261129150000), so
// a report can ask either. The panel reads the same words (src/lib/journey.ts).
//
//   by_hand        the person applied themselves and said so ("I applied" on
//                  a human check, a sign-in or the Apply-yourself list), or a
//                  job board's own receipt said they applied there
//   found_applied  the employer's page said an application was already
//                  there: nothing was sent in that round
//   assisted       the optional extension's by-hand list: the person passed
//                  the human check, the extension filled and pressed
//   (empty)        the engine, with nobody at the keyboard
//
// A report that says "sent", "sent without the person" or "automation"
// counts the last kind only; "sent by ApplyNow" may add the assisted ones,
// and says so. The other two are never counted as sent by ApplyNow.
// ---------------------------------------------------------------------------
export const BY_HAND = "by_hand";
export const FOUND_APPLIED = "found_applied"; // written by the applier (submitgate.mjs foundAlreadyApplied)
export const ASSISTED = "assisted"; // written by the extension's by-hand list (extension/background.js)

/** "applynow", "assisted", "person" or "found": from a posting's row, or its "sent" event's detail. */
export function sentBy(job, detail) {
  const m = String(detail?.apply_mode ?? job?.apply_mode ?? "");
  return m === BY_HAND ? "person" : m === FOUND_APPLIED ? "found" : m === ASSISTED ? "assisted" : "applynow";
}
/** Sent by the engine with nobody at the keyboard. */
export const autonomous = (job, detail) => sentBy(job, detail) === "applynow";
/** Sent by ApplyNow's own software: the engine, or the extension's by-hand list with the person at the check. */
export const ours = (job, detail) => { const b = sentBy(job, detail); return b === "applynow" || b === "assisted"; };

/** How many of a list of sent applications each kind is, as one phrase; empty when all are the engine's. */
export function whoSent(list, detailOf = () => null) {
  const n = { applynow: 0, assisted: 0, person: 0, found: 0 };
  for (const j of list ?? []) n[sentBy(j, detailOf(j))]++;
  const parts = [
    n.assisted ? `with the person at a human check (extension) ${n.assisted}` : "",
    n.person ? `applied by the person themselves ${n.person}` : "",
    n.found ? `found already with the employer ${n.found}` : "",
  ].filter(Boolean);
  return { ...n, line: `sent by ApplyNow with nobody at the keyboard ${n.applynow}${parts.length ? `; ${parts.join("; ")}` : ""}` };
}

/**
 * The event log without the "sent" events that were not ApplyNow's (the
 * person's own, or found already there), so a stage or a funnel computed
 * from it is the engine's. `jobs` (rows with id and apply_mode) covers events
 * written before the detail was kept.
 */
export function engineEvents(events, jobs = []) {
  if (!Array.isArray(events)) return events;
  const mode = new Map((jobs ?? []).filter((j) => j?.id).map((j) => [j.id, j]));
  return events.filter((e) => e?.kind !== "sent" || ours(mode.get(e.job_id), e.detail));
}

/** Hours between two times given as ISO text or milliseconds, or NaN. */
export function gapH(from, to) {
  const a = typeof from === "number" ? from : Date.parse(from ?? "");
  const b = typeof to === "number" ? to : Date.parse(to ?? "");
  return Number.isFinite(a) && Number.isFinite(b) ? (b - a) / HOUR : NaN;
}

// The words the notices' lines print (kinds, states, how each ended, whose
// scheduling page, what kind of page), written here so the public log prints
// them whole: quiet.mjs keeps only this program's own words.
export const NOTICE_WORDS = {
  kinds: "interview_request scheduling_link deadline assessment offer",
  states: "open acted superseded expired dismissed recorded live",
  how: "replied booked completed done_by_person newer_message rejected deadline_passed too_old dismissed nothing_to_do not recorded",
  told: "email moment_email feed",
  providers: "calendly cal_com ms_bookings google_appointments savvycal youcanbookme hubspot_meetings acuity oncehub chilipiper zcal tidycal zoho_bookings doodle setmore koalendar goodtime modernloop hirevue_scheduling greenhouse lever ashby smartrecruiters icims workable jobvite bamboohr workday paradox",
  pages: "public form candidate token account conversation notice only now designed booking flow off known provider",
  bookings: "requested holding confirming booked stopped uncertain expired cancelled",
};

/**
 * The immediate notices (urgent_notices), measured: time to notice (the
 * message arriving to the person being told) and time to action (arriving to
 * their answering, booking or marking it done), in hours. A notice only
 * recorded (notices not live) has no notice time; when it was recorded is
 * when it WOULD have been told, and is kept apart. Pure.
 */
export function noticeMeasures(rows, now = Date.now()) {
  const inc = (o, k) => { o[k] = (o[k] ?? 0) + 1; };
  const out = { total: 0, byKind: {}, byState: {}, live: 0, toNotice: [], wouldNotice: [], toAction: [], noticeToAction: [], actedBy: {}, toldBy: {}, reminders: 0, openPastDue: 0, thirdReminders: 0, sendNotKnown: 0, oldestOpenH: null };
  for (const r of rows ?? []) {
    if (!r) continue;
    out.total++;
    inc(out.byKind, String(r.kind));
    inc(out.byState, String(r.state));
    if (r.mode === "live") out.live++;
    const noticed = gapH(r.received_at, r.noticed_at);
    if (Number.isFinite(noticed) && noticed >= 0) {
      out.toNotice.push(noticed);
      inc(out.toldBy, String(r.noticed_by ?? "not recorded"));
    } else {
      const would = gapH(r.received_at, r.recorded_at);
      if (Number.isFinite(would) && would >= 0) out.wouldNotice.push(would);
    }
    if (r.state === "acted") {
      const acted = gapH(r.received_at, r.acted_at);
      if (Number.isFinite(acted) && acted >= 0) out.toAction.push(acted);
      const after = gapH(r.noticed_at, r.acted_at);
      if (Number.isFinite(after) && after >= 0) out.noticeToAction.push(after);
      inc(out.actedBy, String(r.acted_how ?? "not recorded"));
    }
    const n = Math.max(0, Number(r.reminders) || 0);
    out.reminders += n;
    if (n > 2) out.thirdReminders++;
    if (r.email_state === "failed" || r.email_state === "sending") out.sendNotKnown++;
    if (r.state === "open") {
      const due = Date.parse(r.due_at ?? "");
      if (Number.isFinite(due) && due < now) out.openPastDue++;
      const age = gapH(r.received_at, now);
      if (Number.isFinite(age)) out.oldestOpenH = Math.max(out.oldestOpenH ?? 0, age);
    }
  }
  return out;
}

/** The lines every reporter prints of those measures, the same words in each. */
export function noticeLines(notices, live, days, now = Date.now()) {
  if (notices === null || notices === undefined) return ["  immediate notices: the database has none yet (migration 20261130220000 not applied)"];
  const m = noticeMeasures(notices, now);
  const lines = [`  immediate notices, ${days} days: ${m.total} on record (told or shown ${m.live}, recorded only ${m.total - m.live}); notices are ${live === true ? "live" : live === false ? "not live: recorded and measured only, nothing sent" : "in a state that could not be read"}`];
  lines.push(`    by kind ${JSON.stringify(m.byKind)}; by state ${JSON.stringify(m.byState)}`);
  lines.push(`    time to notice (the message arriving to the person being told): ${spread(m.toNotice)}; told by ${JSON.stringify(m.toldBy)}; would have been told, had notices been live (arriving to recorded): ${spread(m.wouldNotice)}`);
  lines.push(`    time to action (arriving to answered, booked or marked done): ${spread(m.toAction)}; from told to action ${spread(m.noticeToAction)}; how ${JSON.stringify(m.actedBy)}`);
  lines.push(`    reminders sent ${m.reminders}; still open ${m.byState.open ?? 0}${m.oldestOpenH !== null ? ` (the oldest ${hours(m.oldestOpenH)})` : ""}, of those past a stated time ${m.openPastDue}; sends whose end is not known (never made again) ${m.sendNotKnown}; more than two reminders for one message (must be 0) ${m.thirdReminders}`);
  return lines;
}

/** Each posting's events, by kind, as lists of times in order. */
export function eventTimes(events) {
  const by = new Map();
  for (const e of events ?? []) {
    const t = Date.parse(e?.at ?? "");
    if (!e?.job_id || !Number.isFinite(t)) continue;
    const one = by.get(e.job_id) ?? {};
    (one[e.kind] ??= []).push(t);
    by.set(e.job_id, one);
  }
  for (const one of by.values()) for (const k of Object.keys(one)) one[k].sort((a, b) => a - b);
  return by;
}

/**
 * Signed in as the runner is (verify.mjs, uncertain.mjs): the owner's login,
 * with AP_ACT_AS naming whose round it is. Returns readers that never throw:
 * a table or column that is not there reads as null, so a reporter says
 * "not there yet" rather than stopping.
 */
export async function signedIn(env = process.env, fetchImpl = fetch) {
  const url = env.SUPABASE_URL;
  const anon = env.SUPABASE_ANON_KEY;
  const actAs = env.AP_ACT_AS ? { "x-act-as": env.AP_ACT_AS } : {};
  const sign = await fetchImpl(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: anon, "Content-Type": "application/json" },
    body: JSON.stringify({ email: env.APPLYPILOT_EMAIL, password: env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: anon, ...actAs, Authorization: `Bearer ${(await sign.json()).access_token}` };
  /** One query's rows, or null when it cannot be read. */
  const rows = async (path) => {
    const res = await fetchImpl(`${url}/rest/v1/${path}`, { headers });
    return res.ok ? res.json() : null;
  };
  /** Every page of a query (it must carry an order), or null when the first cannot be read. */
  const all = async (path, max = 50000) => {
    const out = [];
    for (let from = 0; from < max; from += 1000) {
      const res = await fetchImpl(`${url}/rest/v1/${path}&offset=${from}&limit=1000`, { headers });
      if (!res.ok) return from === 0 ? null : out;
      const page = await res.json();
      out.push(...page);
      if (page.length < 1000) break;
    }
    return out;
  };
  /** The first of several selects that the database answers (newer columns first). */
  const first = async (...paths) => {
    for (const p of paths) {
      const got = await all(p);
      if (got) return got;
    }
    return null;
  };
  return { rows, all, first, headers };
}

/** An ISO time a number of days back, as a query writes it. */
export const since = (days, now = Date.now()) => encodeURIComponent(new Date(now - days * DAY).toISOString());
