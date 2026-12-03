/**
 * The words of the daily summary: what was sent, who wrote back, what is
 * stuck and why. Kept apart from the route that sends it so it can be tested
 * without a database or a mailbox.
 */
import { BY_HAND, FOUND_APPLIED } from "@/lib/journey";

const short = (s: unknown, n: number) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

/** "Workday 24, Greenhouse 23" */
function tally(rows: any[], key: (r: any) => string): string {
  const counts = new Map<string, number>();
  for (const r of rows) {
    const k = key(r) || "other";
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k} ${n}`)
    .join(", ");
}

/**
 * Why a job is waiting, in a few words a person can act on. The stored reason
 * is the applier's own sentence and can run to a paragraph.
 */
export function whyStuck(reason: unknown): string {
  const r = String(reason ?? "").toLowerCase();
  if (!r) return "no reason recorded";
  if (/social security|\bssn\b|date of birth|birth ?date/.test(r)) return "asks for SSN digits or a birth date, which are never filled in";
  if (/captcha|confirm you are human|robot/.test(r)) return "a human check the applier does not pass";
  if (/sign-?in|log-?in|registration|password|account/.test(r)) return "could not get past the portal's sign-in";
  if (/verification|verify|code/.test(r)) return "waiting on an emailed code or link";
  if (/file|resume|upload/.test(r)) return "the resume could not be attached";
  if (/required item|still empty|no answer/.test(r)) return "a required question had no answer on file";
  if (/no submit|no form|button/.test(r)) return "the form's next step could not be found";
  if (/closed|no longer|expired|not accepting/.test(r)) return "the posting has closed";
  return short(reason, 70);
}

export function composeSummary(d: {
  sent: any[];
  replies: any[];
  stuck: any[];
  ready: number;
  review: number;
  followUps: number;
  /** Questions employers asked that nothing on file answers yet. */
  questions?: number;
  /** Interviews booked for the week ahead, already worded: when, and what for. */
  coming?: Array<{ when: string; what: string }>;
  /** Every assessment still to take, wherever it was asked for: by email or on a portal. */
  assessments?: Array<{ what: string; due?: string | null; link?: string | null }>;
  /** gen/assess: the six categories, already worded (assesscat.ts categoryLines); replaces "to take" when given. */
  assessmentGroups?: string[];
  /** cert/assess: applications set aside in the last 30 days at a personal assessment ("Never show me assessments"). */
  setAside30?: number;
  /** How the last thirty days of ApplyNow's own applications have been answered; `byYou` is the person's own, apart. */
  month?: { sent: number; interviews: number; offers: number; rejected: number; byYou?: number };
  /** What cannot wait and is still open (urgent_notices, once notices are live): who, what is asked, by when, the one thing to do. */
  waiting?: Array<{ who: string; asked: string; action: string; due?: string | null; link?: string | null }>;
}): { subject: string; body: string } {
  const lines: string[] = [];
  const say = (s = "") => lines.push(s);

  // First, because it loses value by the hour: what an employer is waiting on the person for.
  if (d.waiting?.length) {
    say(`WAITING ON YOU NOW: ${d.waiting.length}`);
    for (const w of d.waiting.slice(0, 10)) say(`  ${short(w.who, 40)} ${short(w.asked, 80)}${w.due ? ` - by ${short(w.due, 40)}` : ""}\n    ${short(w.action, 120)}${w.link ? `: ${w.link}` : ""}`);
    say();
  }

  if (d.coming?.length) {
    say(`COMING UP: ${d.coming.length} interview${d.coming.length === 1 ? "" : "s"} this week`);
    for (const c of d.coming.slice(0, 10)) say(`  ${c.when} - ${short(c.what, 70)}`);
    say();
  }
  if (d.assessmentGroups?.length) {
    say("ASSESSMENTS");
    for (const l of d.assessmentGroups.slice(0, 60)) say(l);
    say();
  } else if (d.assessments?.length) {
    say(`ASSESSMENTS TO TAKE: ${d.assessments.length}`);
    for (const x of d.assessments.slice(0, 12)) say(`  ${short(x.what, 60)}${x.due ? ` - due ${x.due}` : ""}${x.link ? `\n    ${x.link}` : ""}`);
    say();
  }
  // Who sent each (jobs.apply_mode, journey.ts): SENT is ApplyNow's own. An
  // application the person made themselves, and one an employer's page said
  // was already there, are said as that and never counted as sent.
  const byYou = d.sent.filter((r) => r.apply_mode === BY_HAND);
  const already = d.sent.filter((r) => r.apply_mode === FOUND_APPLIED);
  const sent = d.sent.filter((r) => r.apply_mode !== BY_HAND && r.apply_mode !== FOUND_APPLIED);
  say("The last 24 hours.");
  say();
  say(`SENT: ${sent.length}${sent.length ? `  (${tally(sent, (r) => String(r.ats ?? "employer's own site"))})` : ""}`);
  for (const r of sent.slice(0, 40)) say(`  ${short(r.company, 28)} - ${short(r.title, 52)}`);
  if (sent.length > 40) say(`  ...and ${sent.length - 40} more, all in the panel.`);
  if (!sent.length) say("  Nothing went out. If that is a surprise, the reasons are below.");
  say();
  if (byYou.length) {
    say(`APPLIED BY YOU: ${byYou.length}  (your own applications, as you recorded them; not counted above)`);
    for (const r of byYou.slice(0, 20)) say(`  ${short(r.company, 28)} - ${short(r.title, 52)}`);
    say();
  }
  if (already.length) {
    say(`ALREADY WITH THE EMPLOYER: ${already.length}  (the employer's page said an application was there; nothing was sent again)`);
    say();
  }

  // A one-time code or a password notice is the engine's to deal with, not
  // something to read: on one real day they were most of this list.
  const forTheEngine = (r: any) =>
    r.category === "action_needed" &&
    /(?:verification code|one[- ]time (?:pass)?(?:code|word)|security code|passcode|(?:verify|confirm|validate|activate) your (?:candidate |new )?(?:e-?mail|identity|account|address)|reset your password|password reset)/i.test(String(r.subject ?? ""));
  const worth = d.replies.filter((r) => ["interview", "offer", "action_needed"].includes(String(r.category)) && !forTheEngine(r));
  const no = d.replies.filter((r) => r.category === "rejection").length;
  say(`REPLIES: ${worth.length} to read${no ? `, ${no} turned down` : ""}`);
  for (const r of worth.slice(0, 15)) {
    const kind = r.category === "interview" ? "interview" : r.category === "offer" ? "OFFER" : "needs you";
    // Whether it has been answered already, so nobody answers it twice or
    // assumes it was handled when it was not.
    const answered =
      r.reply_state === "sent" ? "replied" : r.reply_state === "approved" ? "reply going out" : r.reply_state === "draft" ? "a draft is waiting for you" : r.reply_state === "failed" ? "the reply FAILED to send" : "not replied to";
    say(`  [${kind}] ${short(r.from_addr, 34)} - ${short(r.subject, 60)} (${answered})`);
  }
  say();

  say(`STUCK: ${d.stuck.length}`);
  const byWhy = new Map<string, string[]>();
  for (const r of d.stuck) {
    const w = whyStuck(r.help_reason);
    byWhy.set(w, [...(byWhy.get(w) ?? []), short(r.company, 24)]);
  }
  for (const [w, who] of [...byWhy.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 8)) {
    const names = [...new Set(who)];
    say(`  ${who.length} - ${w}: ${names.slice(0, 5).join(", ")}${names.length > 5 ? "..." : ""}`);
  }
  say();

  say(`WAITING: ${d.ready} ready to apply, ${d.review} held for review.`);
  if (d.questions) say(`QUESTIONS: ${d.questions} that employers asked and nothing on file answers. Answer each once on the Answers page and it is never asked again.`);
  if (d.followUps) say(`FOLLOW-UP EMAILS SENT: ${d.followUps}`);
  if (d.month && d.month.sent >= 10) {
    const m = d.month;
    const heard = m.interviews + m.offers + m.rejected;
    const pct = (n: number) => `${Math.round((n / m.sent) * 1000) / 10}%`;
    say();
    say(`LAST 30 DAYS: ${m.sent} sent. ${m.interviews} asked to interview (${pct(m.interviews)}), ${m.offers} offer${m.offers === 1 ? "" : "s"}, ${m.rejected} turned down, ${m.sent - heard} no word yet.${m.byYou ? ` (${m.byYou} more applied by you, not counted here.)` : ""}`);
  }
  // cert/assess: the month's set-aside count, counts only, when the member asked never to see assessments.
  if (d.setAside30 && d.setAside30 > 0) {
    say(`LAST 30 DAYS: ${d.setAside30} application${d.setAside30 === 1 ? "" : "s"} set aside: personal assessment required.`);
  }
  say();
  say("This is sent because the daily summary is switched on in settings. Switch it off there to stop it.");

  const subject = `ApplyNow: ${sent.length} sent, ${worth.length} to read, ${d.stuck.length} stuck`;
  return { subject, body: lines.join("\n") };
}
