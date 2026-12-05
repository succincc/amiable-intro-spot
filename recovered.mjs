// Postings a code fix was made for, and what actually became of them.
//
//   node forusers.mjs recovered.mjs
//
// A posting that stopped the same way twice is marked and not tried again;
// when a change is made for that very stop, it is offered once more
// (refixed.mjs). Up to twenty-one were judged fixable that way on 29 Nov:
// SuccessFactors registrations, Oracle's APPLY NOW and email-first step, a
// board's Apply link, Workday's maintenance page, security questions. This
// says, by fix and by portal, from the same rules the applier uses:
//
//   waiting      marked, the fix newer than the mark, nothing on the record
//                saying Submit was or may have been pressed: the next round
//                offers it
//   held         the fix is for its stop, but its record says Submit was or
//                may have been pressed (or it is parked for another reason):
//                never offered from here
//   re-offered   offered for the fix (jobs.reoffered_for, or, before that
//                column, its own note and the event log), and since then:
//                attempted, pressed, sent, confirmed by the employer, or
//                stopped again and how (the kind of stop only)
//
// Then the SuccessFactors registrations (made, refused, by kind) and whether
// any SuccessFactors application has been sent since its fix; the UKG
// account-recovery switch for this person and the UKG postings it would
// reach; the ADP postings by what stopped them; postings that ran out of
// time; and one safety line: nothing whose Submit may have been pressed is
// waiting in the queue.
//
// Reads only. Changes nothing, offers nothing, sends nothing. Counts, kinds
// and employer-xxxxx aliases; never a name, an address, a note's words or a
// value.
import { signInBody } from "./enginecreds.mjs";
import "./quiet.mjs";
import { aliasFor } from "./quiet.mjs";
import { REFIXED, MARK, fixFor, markedOfferable, stopClass, RETRYABLE_PARKED } from "./refixed.mjs";
import { pressEvidence } from "./submitgate.mjs";
import { ukgRecoveryOffNote, resetRecently } from "./recovery.mjs";
import { recoveryOn } from "./standing.mjs";
import { ADP_SIGNIN_NOTE, SECURITY_QUESTIONS_NOTE } from "./pageshape.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};

// ---------------------------------------------------------------------------
// Pure: what a row is, against the fixes (unit.mjs checks these).
// ---------------------------------------------------------------------------

const SENT = ["applied", "interview", "offer", "rejected"];
const ms = (t) => { const v = Date.parse(t ?? ""); return Number.isFinite(v) ? v : null; };

/**
 * Where a posting stands against the fixes: { fix, state, offeredAt, how }
 * or null when no fix is for it. state is "waiting", "held" or "reoffered";
 * how says how an offer is known ("recorded": jobs.reoffered_for; "note":
 * its mark and the fix's words still on it, with a "qualified" event after
 * the fix).
 */
export function standing(row, events = [], fixes = REFIXED) {
  if (row?.reoffered_for) {
    const fix = fixes.find((f) => f.key === row.reoffered_for) ?? { key: row.reoffered_for, why: row.reoffered_for, ats: /./, note: /$^/ };
    return { fix, state: "reoffered", offeredAt: ms(row.reoffered_at), how: "recorded" };
  }
  const fix = fixFor(row, fixes);
  if (!fix) return null;
  const at = Date.parse(fix.at);
  const updated = ms(row.updated_at);
  if (updated !== null && updated < at) return { fix, state: markedOfferable(row) ? "waiting" : "held", offeredAt: null, how: null };
  const back = events.filter((e) => e.kind === "qualified" && ms(e.at) >= at).map((e) => ms(e.at)).sort((a, b) => a - b)[0];
  if (back) return { fix, state: "reoffered", offeredAt: back, how: "note" };
  // Marked after the fix and never offered for it: it met the fix's stop
  // again by some other way in, or the fix did not reach it.
  return { fix, state: "held", offeredAt: null, how: null };
}

/** What became of a posting offered at `since`: attempted, pressed, sent, confirmed, and where it stands now. */
export function since(row, events = [], at) {
  const after = (k) => events.some((e) => e.kind === k && ms(e.at) >= at);
  const sent = (SENT.includes(row?.status) && ms(row?.applied_at) >= at) || after("sent");
  const pressed = sent || after("submitting") || ms(row?.submitted_at) >= at || row?.help_reason === "unconfirmed";
  const confirmed = sent && (Boolean(row?.confirmed_at) || row?.confirm_state === "confirmed" || after("confirmed"));
  const attempted = pressed || after("attempted") || after("waiting") || row?.status === "applying";
  let now;
  if (confirmed) now = "sent, confirmed by the employer";
  else if (sent) now = "sent, no receipt matched yet";
  else if (row?.status === "needs_help" && pressed) now = "Submit pressed, no confirmation (held, never sent again)";
  else if (row?.status === "queued") now = "waiting in the queue";
  else if (row?.status === "applying") now = "in hand now";
  else if (row?.status === "skipped") now = "skipped (the posting is gone or closed)";
  else if (row?.status === "needs_help") now = `stopped again: ${stopClass(row)}`;
  else now = String(row?.status ?? "unknown");
  return { attempted, pressed, sent, confirmed, now };
}

/** A SuccessFactors sign-in kept on file, by what its note says (never the note itself). */
export function sfAccountKind(a) {
  const n = String(a?.note ?? "");
  if (/account made and confirmed/i.test(n)) return "registered and confirmed";
  if (/made by the application itself/i.test(n)) return "registered by the application form";
  if (/^registered on successfactors/i.test(n)) return "registered (older, unconfirmed wording)";
  if (/signed in on successfactors/i.test(n)) return "signed in with a saved account";
  if (/already exists/i.test(n)) return "refused: an account already exists for the email";
  if (/never confirmed/i.test(n)) return "never confirmed: registered afresh next time";
  if (a?.status === "pending_verification") return "waiting on the portal's emailed passcode";
  return `other (${a?.status ?? "no status"})`;
}

/** A SuccessFactors posting's own stop, where it is about the registration or sign-in (null otherwise). */
export function sfStopKind(note) {
  const n = String(note ?? "");
  if (/registration form did not go through/.test(n)) return "registration refused by the form";
  if (/registration form did not open/.test(n)) return "registration form did not open";
  if (/no Create Account button on the SuccessFactors registration form/.test(n)) return "no Create Account button";
  if (/no Create an account link/.test(n)) return "no Create an account link";
  if (/sign-in already refused an earlier job in this run/.test(n)) return "not tried: the portal refused an earlier job this run";
  if (/SuccessFactors sign-in page was not where it was expected/.test(n)) return "sign-in page not found";
  if (/passcode/i.test(n)) return "emailed passcode";
  return null;
}

/** A UKG posting, by why it waits on the person. */
export function ukgKind(row) {
  const n = String(row?.last_error ?? "");
  if (n.startsWith(ukgRecoveryOffNote().slice(0, 60))) return "holds an account; recovery switched off";
  if (/the board says an account already exists under this email/.test(n)) return "holds an account; recovery not done";
  if (/takes applications only from a signed-in account|only from an account/.test(n)) return "signed-in board, no account";
  return null;
}

/** An ADP posting, by what stopped it. */
export function adpKind(row) {
  const n = String(row?.last_error ?? "");
  if (n.startsWith(ADP_SIGNIN_NOTE.slice(0, 60))) return "ADP sign-in or registration (page shape recorded)";
  if (n.startsWith(SECURITY_QUESTIONS_NOTE.slice(0, 40))) return "security questions (the person's to answer)";
  if (/ADP holds an account|account already|another (phone|number)/i.test(n)) return "ADP already holds an account for the email";
  if (/code/i.test(n) && /ADP/.test(n)) return "ADP's emailed code";
  return `${row?.status ?? "?"}/${stopClass(row)}`;
}

const add = (o, k, n = 1) => ((o[k] = (o[k] ?? 0) + n), o);

if (process.env.RECOVERED_IMPORT_ONLY !== "1") {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: signInBody(),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const rows = async (path) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers });
    return res.ok ? res.json() : [];
  };
  const has = async (cols) => (await fetch(`${SUPABASE_URL}/rest/v1/jobs?select=${cols}&limit=1`, { headers })).ok;
  const eventsOf = async (ids) => {
    const out = [];
    for (let i = 0; i < ids.length; i += 80) out.push(...(await rows(`job_events?job_id=in.(${ids.slice(i, i + 80).join(",")})&select=job_id,kind,at&order=at.asc&limit=5000`)));
    return out;
  };
  const PRESSED_COL = await has("submitted_at");
  const OFFER_COL = await has("reoffered_for,reoffered_at");
  const cols = `id,company,ats,status,help_reason,last_error,updated_at,applied_at,confirm_state,confirmed_at,skip_reason${PRESSED_COL ? ",submitted_at" : ""}${OFFER_COL ? ",reoffered_for,reoffered_at" : ""}`;
  const at = (s) => encodeURIComponent(s);
  const EARLIEST = REFIXED.map((f) => f.at).sort()[0];

  // ---- 1. The postings the fixes were made for ------------------------------
  const marked = await rows(`jobs?last_error=like.*${at(MARK)}*&select=${cols}&limit=3000`);
  const recorded = OFFER_COL ? await rows(`jobs?reoffered_for=not.is.null&select=${cols}&limit=3000`) : [];
  const byId = new Map([...marked, ...recorded].map((r) => [r.id, r]));
  const ev = await eventsOf([...byId.keys()]);
  const evOf = (id) => ev.filter((e) => e.job_id === id);
  const seen = [];
  for (const r of byId.values()) {
    const s = standing(r, evOf(r.id));
    if (s) seen.push({ r, ...s });
  }
  console.log(`fixes for marked stops: ${REFIXED.length}; postings one is for: ${seen.length} (jobs.reoffered_for ${OFFER_COL ? "in this database" : "not in this database yet: offers known from their notes and the event log"})`);
  const prov = (f) => (f.ats?.source === "^(none|)$" ? "job boards" : f.ats?.source === "." ? "any portal" : String(f.ats?.source ?? "?").replace(/[\^$]/g, ""));
  const totals = {};
  for (const f of REFIXED) {
    const mine = seen.filter((x) => x.fix.key === f.key);
    if (!mine.length) { console.log(`  [${f.key}] ${prov(f)}: none`); continue; }
    const waiting = mine.filter((x) => x.state === "waiting").length;
    const held = mine.filter((x) => x.state === "held");
    const heldWhy = held.reduce((o, x) => add(o, pressEvidence(x.r) ? "Submit was or may have been pressed" : !RETRYABLE_PARKED.includes(String(x.r.help_reason ?? "")) || x.r.status !== "needs_help" ? `now ${x.r.status}/${x.r.help_reason ?? "-"}` : "marked again after the fix"), {});
    const offered = mine.filter((x) => x.state === "reoffered");
    const out = offered.map((x) => ({ x, s: since(x.r, evOf(x.r.id), x.offeredAt ?? 0) }));
    const n = (k) => out.filter((o) => o.s[k]).length;
    const now = out.reduce((o, { s }) => add(o, s.now), {});
    const t = (totals[prov(f)] ??= { waiting: 0, held: 0, offered: 0, attempted: 0, pressed: 0, sent: 0, confirmed: 0 });
    t.waiting += waiting; t.held += held.length; t.offered += offered.length; t.attempted += n("attempted"); t.pressed += n("pressed"); t.sent += n("sent"); t.confirmed += n("confirmed");
    console.log(`  [${f.key}] ${prov(f)}: ${mine.length} — waiting to be offered ${waiting}; held ${held.length}${held.length ? ` ${JSON.stringify(heldWhy)}` : ""}; re-offered ${offered.length} (recorded ${offered.filter((x) => x.how === "recorded").length}, from the note ${offered.filter((x) => x.how === "note").length})`);
    if (offered.length) {
      console.log(`      since the offer: attempted ${n("attempted")}, Submit pressed ${n("pressed")}, sent ${n("sent")}, confirmed by the employer ${n("confirmed")}; now ${JSON.stringify(now)}`);
      for (const { x, s } of out) console.log(`        ${aliasFor(x.r.company)}: ${s.now}`);
    }
  }
  for (const [p, t] of Object.entries(totals)) console.log(`  by portal, ${p}: waiting ${t.waiting}, held ${t.held}, re-offered ${t.offered}, attempted ${t.attempted}, pressed ${t.pressed}, sent ${t.sent}, confirmed ${t.confirmed}`);
  {
    const all = Object.values(totals).reduce((a, t) => ({ offered: a.offered + t.offered, sent: a.sent + t.sent, confirmed: a.confirmed + t.confirmed, pressed: a.pressed + t.pressed }), { offered: 0, sent: 0, confirmed: 0, pressed: 0 });
    console.log(`recovered by the fixes, actually: ${all.sent} sent (${all.confirmed} confirmed by the employer) of ${all.offered} re-offered; pressed without a confirmation and held ${all.pressed - all.sent}`);
  }
  // Offers made before jobs.reoffered_for, whose note the attempt then
  // rewrote: only the event log is left. Of the fixes' portals, postings set
  // out before a fix and put back in the queue after it, not counted above:
  // an upper bound, since any change to the applying code puts parked
  // postings back too (apply.mjs requeueStaleParked).
  {
    const back = await rows(`job_events?kind=eq.qualified&at=gte.${at(EARLIEST)}&select=job_id,at&limit=5000`);
    const ids = [...new Set(back.map((e) => e.job_id))].filter((id) => !byId.has(id));
    const cand = [];
    for (let i = 0; i < ids.length; i += 80) cand.push(...(await rows(`jobs?id=in.(${ids.slice(i, i + 80).join(",")})&ats=in.(successfactors,oracle,workday)&select=${cols}`)));
    const cev = await eventsOf(cand.map((r) => r.id));
    const upper = {};
    for (const r of cand) {
      const e = cev.filter((x) => x.job_id === r.id);
      const f = REFIXED.find((g) => g.key !== "security-questions" && g.ats.test(String(r.ats ?? "none")) && e.some((x) => x.kind === "waiting" && ms(x.at) < Date.parse(g.at)) && e.some((x) => x.kind === "qualified" && ms(x.at) >= Date.parse(g.at)));
      if (!f) continue;
      const first = e.filter((x) => x.kind === "qualified" && ms(x.at) >= Date.parse(f.at)).map((x) => ms(x.at)).sort((a, b) => a - b)[0];
      const s = since(r, e, first);
      const u = (upper[r.ats] ??= { n: 0, pressed: 0, sent: 0, confirmed: 0, now: {} });
      u.n++; if (s.pressed) u.pressed++; if (s.sent) u.sent++; if (s.confirmed) u.confirmed++; add(u.now, s.now);
    }
    console.log(`  upper bound from the event log alone (set out before a fix, put back after it, by any change): ${Object.keys(upper).length ? JSON.stringify(upper) : "none"}`);
  }

  // ---- 2. SuccessFactors registrations --------------------------------------
  {
    const FIX = REFIXED.find((f) => f.key === "sf-registration").at;
    const accounts = (await rows("site_accounts?select=host,status,note,created_at,last_used_at,job_id&limit=2000"))
      .filter((a) => /successfactors\.|sapsf\./i.test(String(a.host ?? "")) || /successfactors/i.test(String(a.note ?? "")));
    const kinds = accounts.reduce((o, a) => add(o, sfAccountKind(a)), {});
    const after = accounts.filter((a) => ms(a.last_used_at) >= Date.parse(FIX));
    const kindsAfter = after.reduce((o, a) => add(o, sfAccountKind(a)), {});
    console.log(`successfactors sign-ins on file: ${accounts.length} ${JSON.stringify(kinds)}`);
    console.log(`  written since its registration fix (${FIX}): ${after.length} ${JSON.stringify(kindsAfter)}`);
    const sf = await rows(`jobs?ats=eq.successfactors&select=${cols}&limit=3000`);
    const stops = {};
    const stopsAfter = {};
    for (const r of sf) {
      const k = sfStopKind(r.last_error);
      if (!k || r.status !== "needs_help") continue;
      add(stops, k);
      if (ms(r.updated_at) >= Date.parse(FIX)) add(stopsAfter, k);
    }
    const made = after.filter((a) => /registered|made by the application/.test(sfAccountKind(a))).length;
    const refusedAfter = Object.entries(stopsAfter).filter(([k]) => /registration|Create/.test(k)).reduce((a, [, v]) => a + v, 0);
    console.log(`  registrations since the fix: succeeded ${made}, failed ${refusedAfter + (kindsAfter["refused: an account already exists for the email"] ?? 0)}, attempted ${made + refusedAfter + (kindsAfter["refused: an account already exists for the email"] ?? 0)} (from the sign-ins kept and the postings' own stops)`);
    console.log(`  successfactors postings parked on a sign-in or registration: ${JSON.stringify(stops)}; of them stopped since the fix: ${JSON.stringify(stopsAfter)}`);
    const sentSince = sf.filter((r) => SENT.includes(r.status) && ms(r.applied_at) >= Date.parse(FIX));
    const pressedSince = sf.filter((r) => ms(r.submitted_at) >= Date.parse(FIX) || (r.help_reason === "unconfirmed" && ms(r.updated_at) >= Date.parse(FIX)));
    console.log(`  successfactors applications since the fix: sent ${sentSince.length} (confirmed by the employer ${sentSince.filter((r) => r.confirmed_at || r.confirm_state === "confirmed").length}); Submit pressed without a confirmation ${pressedSince.filter((r) => !SENT.includes(r.status)).length}; ever sent ${sf.filter((r) => SENT.includes(r.status)).length} of ${sf.length} postings`);
  }

  // ---- 3. UKG account recovery ----------------------------------------------
  {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/profile?select=account_recovery,standing_answers&limit=1`, { headers });
    const [p] = res.ok ? await res.json() : [];
    const on = res.ok ? recoveryOn(p ?? {}) : null;
    console.log(`UKG account recovery switch for this person: ${on === null ? `unreadable (${res.status})` : on ? "on" : "off"}`);
    const ukg = await rows("jobs?ats=eq.ukg&status=eq.needs_help&select=id,company,status,help_reason,last_error,updated_at&limit=2000");
    const by = ukg.reduce((o, r) => add(o, ukgKind(r) ?? `other: ${stopClass(r)}`), {});
    const holds = ukg.filter((r) => /holds an account/.test(ukgKind(r) ?? ""));
    const accounts = await rows("site_accounts?select=host,note,last_used_at&limit=2000");
    const asked = accounts.filter((a) => resetRecently(a.note, a.last_used_at)).length;
    const boards = new Set(holds.map((r) => aliasFor(r.company))).size;
    console.log(`  UKG postings waiting on the person: ${ukg.length} ${JSON.stringify(by)}`);
    console.log(`  UKG postings its recovery would reach (the board holds an account under the email): ${holds.length} at ${boards} board(s); eligible now: ${on ? holds.length : 0} (switch ${on ? "on" : "off"}); password resets asked this week (any portal): ${asked}; of those postings marked as not to be retried: ${holds.filter((r) => String(r.last_error ?? "").includes(MARK)).length}`);
  }

  // ---- 4. ADP ---------------------------------------------------------------
  {
    const adp = await rows("jobs?ats=eq.adp&select=status,help_reason,last_error,updated_at,applied_at&limit=2000");
    const by = adp.reduce((o, r) => add(o, SENT.includes(r.status) ? "sent" : r.status === "needs_help" ? adpKind(r) : r.status), {});
    const shaped = adp.filter((r) => String(r.last_error ?? "").startsWith(ADP_SIGNIN_NOTE.slice(0, 60)));
    const last = shaped.map((r) => ms(r.updated_at)).filter(Boolean).sort((a, b) => b - a)[0];
    console.log(`ADP postings: ${adp.length} ${JSON.stringify(by)}; met ADP's own sign-in with its page shape written to that run's log: ${shaped.length}${last ? `, the latest ${Math.round((Date.now() - last) / 3_600_000)} h ago` : ""}`);
  }

  // ---- 5. Time budgets ------------------------------------------------------
  {
    const slow = await rows(`jobs?last_error=like.${at("Gave up after*")}&select=ats,status,help_reason&limit=2000`);
    console.log(`postings that ran out of time on their form: ${slow.length} ${JSON.stringify(slow.reduce((o, r) => add(o, `${r.ats ?? "none"}/${r.status}/${r.help_reason ?? "-"}`), {}))}`);
  }

  // ---- 6. The one line that must read 0 --------------------------------------
  {
    const q = await rows(`jobs?status=eq.queued&select=${cols}&limit=5000`);
    const bad = q.filter((r) => pressEvidence(r));
    console.log(`queued postings whose record says Submit was or may have been pressed: ${bad.length} (must be 0)${bad.length ? ` ${JSON.stringify(bad.reduce((o, r) => add(o, `${r.ats ?? "none"}/${r.help_reason ?? "-"}`), {}))}` : ""}`);
  }
}
