// Of the employer messages that ask for an answer, which still do: each one
// sorted into still actionable or not, and why not, the time-sensitive ones
// (interview scheduling, an offer, a stated deadline) first.
//
//   node forusers.mjs actionable.mjs        (ACTIONABLE_DAYS, default 30)
//
// Not actionable, by the first that holds:
//   automated sender      a no-reply address: nobody reads an answer
//   misfiled              the current rules read it as something that asks
//                         nothing (a receipt, a code, an account notice)
//   assessment            done on the provider's site, not by reply: done,
//                         expired or still open (assessments)
//   answered              a reply went from here, or the conversation shows
//                         mail out since (the person writing from Gmail is
//                         seen only where it was stored; the sender now asks
//                         Gmail itself before anything goes)
//   superseded            a newer message from the same sender, or a reply
//                         that may already have gone; or the application
//                         was turned down since
//   expired               over 14 days old and unanswered
// Still actionable: by what is waiting (a draft for the person, nothing
// written, held back), and by the kind of automatic reply it would be
// (src/lib/replykind.ts, the same code the engine uses) or why it stays a
// draft whatever is switched on.
//
// Then, of what cannot wait (an interview request, a link to pick a time, a
// message with a deadline: src/lib/urgent.ts, the same code the engine uses):
// how many, how soon each was told to the person (time to notice) and how
// soon they acted (time to action), from urgent_notices; the older notices'
// own times from the mail (emails.notified_at); and scheduling links by whose
// page they are and what is done with them.
//
// Reads only. Counts only: employers as employer-xxxxx, never an address,
// subject, name or a word of any message.
//
// Runs the panel's TypeScript as it is, so it needs Node 22.18 or later
// (verify.yml sets it up for this step).
import "./quiet.mjs";
import { aliasFor } from "./quiet.mjs";
import { DAY, gapH, noticeLines, since, signedIn, spread } from "./reporting.mjs";

const ASKING = ["interview", "action_needed", "offer"];
// The words of the reasons the panel's reading code gives (replykind.ts),
// written here so the public log prints them whole: plain words of this
// program's own, none anybody's.
export const REASON_WORDS = "a date that does not exist; a sensitive or legal matter; no routine shape; an offer announced; asks about references; a form or documents; consent or employment paperwork; money or a purchase; asks something besides the time, availability or interest";
const t = (iso) => {
  const x = Date.parse(iso ?? "");
  return Number.isFinite(x) ? x : null;
};
const inc = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };

/**
 * The report's lines. Pure, given the panel's own reading code (`lib`:
 * replykind.ts, classify.server.ts, replyguard.server.ts, moments.ts), so it
 * is tested.
 */
export function actionable({ emails = [], jobs = [], assessments = [], profile = {}, now = Date.now(), days = 30, lib, alias = aliasFor, notices = undefined, live = null }) {
  const { replyIntent, isReplyable, classifyEmail, emailKind, mayDraft, deadlineIn } = lib;
  const zone = String(profile?.timezone ?? "").trim() || "America/New_York";
  const own = String(profile?.email ?? "").trim().toLowerCase();
  const inWin = (x) => x !== null && x <= now && now - x <= days * DAY;
  const jobOf = new Map((jobs ?? []).map((j) => [j.id, j]));
  const byThread = new Map();
  for (const e of emails ?? []) if (e?.thread_id) (byThread.get(e.thread_id) ?? byThread.set(e.thread_id, []).get(e.thread_id)).push(e);
  const asks = (emails ?? []).filter((e) => e && e.direction !== "out" && ASKING.includes(e.category) && inWin(t(e.received_at)));

  const not = {};
  const still = [];
  const assess = {};
  for (const e of asks) {
    const text = `${e.subject ?? ""}\n${e.body ?? ""}`;
    if (!isReplyable(e.from_addr)) { inc(not, "automated sender"); continue; }
    const now_ = classifyEmail(e.subject, e.body);
    const kind = emailKind(now_.category, e.subject, e.body);
    // A receipt or a rejection asks nothing; "other" may still ask, and is read on.
    if (now_.category === "confirmation" || now_.category === "rejection") { inc(not, `misfiled: the rules now read it as ${now_.category}`); continue; }
    if (["verification_code", "account_notice", "acknowledgement"].includes(kind)) { inc(not, `misfiled: ${kind.replace(/_/g, " ")}, not a question`); continue; }
    if (kind === "assessment") {
      const a = (assessments ?? []).find((x) => x.job_id && x.job_id === e.job_id);
      inc(assess, a ? String(a.status ?? "not recorded") : "not recorded");
      continue;
    }
    if (e.reply_state === "sent") { inc(not, "answered: a reply went from here"); continue; }
    const thread = (byThread.get(e.thread_id) ?? []).map((x) => ({
      ...x,
      // The person's own address writing in the conversation is mail out.
      direction: x.direction === "out" || (own && String(x.from_addr ?? "").toLowerCase().includes(own)) ? "out" : x.direction,
    }));
    const v = mayDraft(e, thread);
    if (!v.ok) {
      inc(not, /newer message/.test(v.why) ? "superseded: a newer message from the same sender" : /answered/.test(v.why) ? "answered: mail out in the conversation since" : "superseded: a reply may already have gone");
      continue;
    }
    const job = jobOf.get(e.job_id);
    if (job?.status === "rejected") { inc(not, "superseded: the application was turned down since"); continue; }
    const age = now - t(e.received_at);
    if (age > 14 * DAY) { inc(not, "expired: over 14 days old, unanswered"); continue; }
    const intent = replyIntent({ category: e.category, mailKind: kind, confidence: e.confidence, subject: e.subject, body: e.body, from_addr: e.from_addr }, zone, new Date(now));
    const urgent = e.category === "interview" || e.category === "offer" || Boolean(deadlineIn(text));
    still.push({
      e,
      urgent,
      what: e.category === "interview" ? (e.kind === "interview_invitation" ? "interview, a time stated or asked" : "interview, other") : e.category === "offer" ? "offer" : deadlineIn(text) ? "a stated deadline" : "a question",
      waiting: e.reply_state === "draft" ? (/^held: /.test(String(e.reply_error ?? "")) ? "held back to a draft" : "a draft waiting for the person") : e.reply_state === "approved" ? "approved, not yet gone" : e.reply_error ? "nothing written (noted why)" : "nothing written",
      as: intent.kind ? `would be automatic as ${intent.kind}${intent.mode ? ` (${intent.mode})` : ""}` : `stays a draft: ${intent.why}`,
      employer: alias(job?.company || String(e.from_addr ?? "").split("@")[1] || ""),
      ageH: Math.round(age / 3_600_000),
    });
  }

  const lines = [];
  lines.push(`messages asking for an answer, ${days} days: ${asks.length}; still actionable ${still.length}; not ${asks.length - still.length}`);
  const urgent = still.filter((s) => s.urgent).sort((a, b) => a.ageH - b.ageH);
  lines.push(`  time-sensitive and still actionable: ${urgent.length}`);
  for (const s of urgent.slice(0, 15))
    lines.push(`    ${s.employer}: ${s.what}; ${s.ageH} h old; ${s.waiting}; ${s.as}`);
  const by = (k) => { const o = {}; for (const s of still) inc(o, s[k]); return o; };
  lines.push(`  still actionable by what it is: ${JSON.stringify(by("what"))}`);
  lines.push(`  still actionable by what is waiting: ${JSON.stringify(by("waiting"))}`);
  lines.push(`  still actionable by the reply it would get: ${JSON.stringify(by("as"))}`);
  const firms = {};
  for (const s of still) inc(firms, s.employer);
  lines.push(`  still actionable by employer (most first): ${Object.entries(firms).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, n]) => `${k} ${n}`).join(", ") || "none"}`);
  lines.push(`  not actionable: ${JSON.stringify(not)}`);
  lines.push(`  assessments (done on the provider's site, not by reply), by their record: ${JSON.stringify(assess)}`);

  // What cannot wait, by the engine's own reading (urgent.ts), and how soon it reached the person.
  if (lib.urgentOf) {
    const urgentKinds = {};
    const links = {};
    const done = {};
    const noticeOf = new Map((notices ?? []).map((n) => [n.message_id, n]));
    let unrecorded = 0;
    for (const e of asks) {
      const u = lib.urgentOf(e, zone, new Date(t(e.received_at) ?? now), own);
      if (!u) continue;
      inc(urgentKinds, u.kind);
      if (u.kind === "scheduling_link") {
        const p = lib.schedProviderOf ? lib.schedProviderOf(u.link) : null;
        inc(links, p?.key ?? "not a known provider");
        inc(done, !p ? "notice only" : lib.designedFor?.(p) ? "notice now; the booking flow is designed for it (off)" : `notice only: ${p.flow.replace(/_/g, " ")}`);
      }
      // Recorded within the hour, once the table is there: an older one with no record was missed.
      if (Array.isArray(notices) && !noticeOf.has(e.message_id) && now - t(e.received_at) > 3_600_000) unrecorded++;
    }
    lines.push(`  what cannot wait, by the rules as they are now (${days} days): ${JSON.stringify(urgentKinds)}`);
    lines.push(`    scheduling links by whose page ${JSON.stringify(links)}; what is done with them ${JSON.stringify(done)}`);
    // The older notices (moments.server.ts) say when they told the person on the mail itself.
    const told = asks.filter((e) => e.notified_at && e.moment && e.moment !== "rejection");
    const toldBy = {};
    for (const e of told) inc(toldBy, e.moment);
    lines.push(`    the older notices (an interview time, a link to pick one, an assessment, an offer), told to the person: ${JSON.stringify(toldBy)}; from arriving to told ${spread(told.map((e) => gapH(e.received_at, e.notified_at)).filter((h) => h >= 0))}`);
    for (const l of noticeLines(notices, live, days, now)) lines.push(l);
    if (Array.isArray(notices)) lines.push(`    urgent by the rules, over an hour old, with no notice on record (must be 0 once the pass has run) ${unrecorded}`);
  }
  return lines;
}

async function main() {
  process.removeAllListeners("warning");
  const days = Math.max(1, Math.min(90, Number(process.env.ACTIONABLE_DAYS || 30) || 30));
  const { all, rows, first } = await signedIn();
  const from = since(days + 1);
  const cols = "message_id,thread_id,job_id,direction,category,confidence,from_addr,subject,body,received_at,reply_state,reply_error,replied_at";
  const emails = (await first(
    `emails?select=${cols},kind,reply_by,reply_kind,notified_at,moment&received_at=gte.${from}&order=id.asc`,
    `emails?select=${cols},kind,reply_by,reply_kind&received_at=gte.${from}&order=id.asc`,
    `emails?select=${cols},kind&received_at=gte.${from}&order=id.asc`,
    `emails?select=${cols}&received_at=gte.${from}&order=id.asc`,
  )) ?? [];
  const jobs = (await all(`jobs?select=id,status,company&or=(applied_at.gte.${since(days + 60)},status.in.(interview,offer,rejected))&order=id.asc`)) ?? [];
  const assessments = (await all("assessments?select=job_id,status&order=id.asc")) ?? [];
  const [profile] = (await rows("profile?select=email,timezone&limit=1")) ?? [];
  // The panel's own reading code, as TypeScript: Node 22.18 or later reads it.
  const lib = {
    ...(await import("./src/lib/replykind.ts")),
    ...(await import("./src/lib/classify.server.ts")),
    ...(await import("./src/lib/replyguard.server.ts")),
    ...(await import("./src/lib/moments.ts")),
    ...(await import("./src/lib/schedlink.ts")),
    ...(await import("./src/lib/urgent.ts")),
  };
  // The immediate notices; null where the table is not there yet. Whether they are live is the database's own word.
  const notices = await all(`urgent_notices?select=message_id,kind,mode,state,received_at,recorded_at,noticed_at,noticed_by,acted_at,acted_how,reminders,email_state,due_at&received_at=gte.${from}&order=id.asc`);
  const liveSaid = notices === null ? null : await rows("rpc/urgent_notices_live");
  for (const line of actionable({ emails, jobs, assessments, profile: profile ?? {}, days, lib, notices, live: liveSaid === true ? true : liveSaid === false ? false : null })) console.log(line);
}

if (process.argv[1]?.endsWith("actionable.mjs")) main().catch((e) => { console.error(`actionable: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
