// Which applications lead to interviews and offers, and which employers
// answer: by kind of job, hiring system, employer (as employer-xxxxx),
// score against the person's bar, fresh against backlog, and the resume that
// went. The evidence any change to qualification scoring or resume tailoring
// must stand on, and a plain statement when there is not enough of it.
//
//   node forusers.mjs effectiveness.mjs      (EFFECTIVENESS_DAYS, default 90)
//
// What an application was when it went comes from its "sent" event where
// the event carries it (migration 20261129150000: score and bar at the
// moment, fresh or not, the resume); before that, from the posting's own
// row, which a later rescore or rewrite can have moved, and is said so.
//
// Rates are printed only over ENOUGH applications in a group, and a
// recommendation only where the groups compared both have enough and the
// interviews behind them number at least MIN_INTERVIEWS. Below that, this
// says so and recommends nothing: an order drawn from two interviews is an
// order drawn from chance. Volume alone is never the measure.
//
// Reads only. Counts only: no title, name, address or text.
import { aliasFor } from "./quiet.mjs";
import { ENOUGH, familyOf } from "./outcomes.mjs";
import { FAST_HOURS } from "./fastlane.mjs";
import { DAY, ours, sentBy, share, since, signedIn } from "./reporting.mjs";

/** The fewest interviews behind a comparison before it may recommend anything. */
export const MIN_INTERVIEWS = 10;

const SENT = new Set(["applied", "interview", "offer", "rejected"]);
const t = (iso) => {
  const x = Date.parse(iso ?? "");
  return Number.isFinite(x) ? x : null;
};

/** What an application was when it went: from its "sent" event's detail, else its row. */
export function asSent(job, detail, bar) {
  const d = detail && typeof detail === "object" ? detail : null;
  const score = d?.score ?? job.score ?? null;
  const b = d?.bar ?? bar ?? null;
  const posted = t(job.posted_at);
  const sentAt = t(job.applied_at);
  const fresh = d && "fast_lane" in d ? (d.fast_lane ? "fresh (fast lane)" : "backlog")
    : posted !== null && sentAt !== null ? (sentAt - posted <= FAST_HOURS * 3_600_000 ? "fresh (put up within 48 h)" : "backlog") : "backlog (undated)";
  const band = score === null || score === undefined ? "unscored"
    : b === null || b === undefined ? `score ${score}`
      : score >= b + 2 ? "bar +2 or more" : score >= b + 1 ? "bar +1" : score >= b ? "at the bar" : "below the bar";
  const resume = d?.resume ?? (job.tailored_at ? "written" : "none saved");
  return { score, band, fresh, resume, resumeAt: d?.resume_at ?? null, recorded: Boolean(d) };
}

/** Interview, offer, rejection, any word from the employer, and a receipt, for each sent application. */
export function outcomeOf(job, mail) {
  const mine = (mail ?? []).filter((e) => e.job_id === job.id && e.direction !== "out");
  const interview = job.status === "interview" || job.status === "offer" || mine.some((e) => e.category === "interview" || e.category === "offer");
  const offer = job.status === "offer" || mine.some((e) => e.category === "offer");
  const rejected = job.status === "rejected" || mine.some((e) => e.category === "rejection");
  return {
    interview,
    offer,
    rejected,
    answered: interview || offer || rejected || mine.some((e) => e.category === "action_needed"),
    receipt: Boolean(job.confirmed_at) || mine.some((e) => e.category === "confirmation"),
  };
}

/** The report's lines. Pure, so it is tested. */
export function effectiveness({ jobs = [], events = [], emails = [], bar = null, now = Date.now(), days = 90 }) {
  const lines = [];
  const detail = new Map();
  for (const e of events ?? []) if (e.kind === "sent" && e.detail) detail.set(e.job_id, e.detail);
  const onRecord = (jobs ?? []).filter((j) => SENT.has(j.status) && t(j.applied_at) !== null && now - t(j.applied_at) <= days * DAY);
  // What ApplyNow sent is what its scoring and resumes can be judged on. An
  // application the person made themselves (apply_mode by_hand), or one
  // found already with the employer, is counted apart below and is in no
  // group or rate of this report (reporting.mjs sentBy).
  const sent = onRecord.filter((j) => ours(j, detail.get(j.id)));
  const apart = onRecord.filter((j) => !ours(j, detail.get(j.id)));
  const rows = sent.map((j) => ({ j, s: asSent(j, detail.get(j.id), bar), o: outcomeOf(j, emails) }));
  const perFirm = {};
  for (const { j } of rows) { const k = aliasFor(j.company); perFirm[k] = (perFirm[k] ?? 0) + 1; }
  const tally = (list) => {
    const n = list.length;
    const c = (k) => list.filter((r) => r.o[k]).length;
    const rate = (k) => (n >= ENOUGH ? ` (${Math.round((1000 * c(k)) / n) / 10}%)` : "");
    return { n, iv: c("interview"), line: `${n} sent: interview ${c("interview")}${rate("interview")}, offer ${c("offer")}, rejected ${c("rejected")}, any answer ${c("answered")}${rate("answered")}, receipt ${c("receipt")}` };
  };
  const all = tally(rows);
  const recorded = rows.filter((r) => r.s.recorded).length;
  lines.push(`effectiveness, ${days} days, applications ApplyNow sent: ${all.line}`);
  if (apart.length) {
    const mine = apart.filter((j) => sentBy(j, detail.get(j.id)) === "person");
    const iv = (list) => list.filter((j) => outcomeOf(j, emails).interview).length;
    lines.push(`  not counted here (not sent by ApplyNow): applied by the person themselves ${mine.length} (interview ${iv(mine)}); found already with the employer ${apart.length - mine.length} (interview ${iv(apart.filter((j) => !mine.includes(j)))})`);
  }
  lines.push(`  what each was when it went, recorded at the send (event detail): ${share(recorded, rows.length)}; the rest read from the posting as it is now`);
  if (rows.length < ENOUGH) lines.push(`  fewer than ${ENOUGH} sent: counts only, no rates`);
  const dims = {
    "kind of job": (r) => familyOf(r.j.title),
    "hiring system": (r) => r.j.ats ?? "own site",
    "score against the bar": (r) => r.s.band,
    "fresh or backlog": (r) => r.s.fresh,
    resume: (r) => (r.s.resumeAt ? `${r.s.resume}, ${r.s.resumeAt}` : r.s.resume),
    "where it was found": (r) => String(r.j.source ?? "not recorded").toLowerCase().slice(0, 24),
    "applications to the same employer": (r) => { const n = perFirm[aliasFor(r.j.company)]; return n === 1 ? "the only one" : n <= 3 ? "2-3" : "4 or more"; },
  };
  const groups = {};
  for (const [name, of] of Object.entries(dims)) {
    const g = {};
    for (const r of rows) (g[of(r)] ??= []).push(r);
    groups[name] = g;
    lines.push(`  by ${name}:`);
    for (const [k, list] of Object.entries(g).sort((a, b) => b[1].length - a[1].length)) lines.push(`    ${k}: ${tally(list).line}`);
  }
  // Which employers answer, by alias: the ones that said anything at all.
  {
    const firms = {};
    for (const r of rows) {
      const k = aliasFor(r.j.company);
      const f = (firms[k] ??= { n: 0, answered: 0, iv: 0, receipt: 0 });
      f.n++;
      if (r.o.answered) f.answered++;
      if (r.o.interview) f.iv++;
      if (r.o.receipt) f.receipt++;
    }
    const list = Object.entries(firms);
    const answering = list.filter(([, f]) => f.answered > 0).sort((a, b) => b[1].iv - a[1].iv || b[1].answered - a[1].answered).slice(0, 15);
    lines.push(`  employers: ${list.length} applied to; answered with more than a receipt ${list.filter(([, f]) => f.answered > 0).length}; sent a receipt only ${list.filter(([, f]) => f.receipt > 0 && f.answered === 0).length}; said nothing ${list.filter(([, f]) => f.receipt === 0 && f.answered === 0).length}`);
    for (const [k, f] of answering) lines.push(`    ${k}: ${f.n} sent, answered ${f.answered}, interview ${f.iv}`);
  }
  // What the evidence supports changing, if anything.
  lines.push(...recommend(groups, all));
  return lines;
}

/**
 * Recommendations, only where the evidence holds: a group whose interview
 * rate is at least twice another's (or half), both over ENOUGH sent, and at
 * least MIN_INTERVIEWS interviews in the two together. Otherwise the
 * sentence that says there is not enough, and what is recorded meanwhile.
 */
export function recommend(groups, all) {
  if (all.iv < MIN_INTERVIEWS) {
    return [
      `  recommendation: none. ${all.iv} interview(s) over ${all.n} applications is too few to change qualification scoring or resume tailoring on (at least ${MIN_INTERVIEWS} interviews, and ${ENOUGH} applications in each group compared, before anything is drawn).`,
      "    meanwhile each send records its score and bar, fresh or backlog, and the resume that went (its \"sent\" event), so the outcomes that come later can be put against what was sent.",
    ];
  }
  const out = [];
  for (const name of ["score against the bar", "fresh or backlog", "resume", "kind of job", "hiring system"]) {
    const g = Object.entries(groups[name] ?? {}).filter(([, l]) => l.length >= ENOUGH).map(([k, l]) => [k, l.length, l.filter((r) => r.o.interview).length]);
    for (const [a, na, ia] of g) for (const [b, nb, ib] of g) {
      if (a >= b || ia + ib < MIN_INTERVIEWS) continue;
      const ra = ia / na, rb = ib / nb;
      if (ra >= 2 * rb || rb >= 2 * ra) {
        const [hi, lo] = ra >= rb ? [[a, ia, na], [b, ib, nb]] : [[b, ib, nb], [a, ia, na]];
        out.push(`  evidence (${name}): "${hi[0]}" ${hi[1]}/${hi[2]} to interview against "${lo[0]}" ${lo[1]}/${lo[2]}: worth weighing ${name === "score against the bar" ? "in the bar or the scoring prompt" : name === "resume" ? "in how resumes are written (truthfully, from the person's own record)" : "in what is qualified"}`);
      }
    }
  }
  return out.length ? out : ["  recommendation: none: no group differs from another by twice or more over enough applications and interviews."];
}

async function main() {
  const days = Math.max(7, Math.min(365, Number(process.env.EFFECTIVENESS_DAYS || 90) || 90));
  const { all, rows, first } = await signedIn();
  const from = since(days);
  const jobs = (await all(`jobs?select=id,status,company,title,ats,source,score,posted_at,applied_at,confirmed_at,tailored_at,apply_mode&applied_at=gte.${from}&order=id.asc`)) ?? [];
  // The detail column is newer (20261129150000); without it, the rows say what they can.
  const events = (await first(
    `job_events?select=job_id,kind,detail&kind=eq.sent&at=gte.${from}&order=id.asc`,
    `job_events?select=job_id,kind&kind=eq.sent&at=gte.${from}&order=id.asc`,
  )) ?? [];
  const emails = (await all(`emails?select=job_id,direction,category&job_id=not.is.null&received_at=gte.${from}&order=id.asc`)) ?? [];
  const [cfg] = (await rows("search_config?select=auto_apply_score&limit=1")) ?? [];
  for (const line of effectiveness({ jobs, events, emails, bar: cfg?.auto_apply_score ?? null, days })) console.log(line);
}

if (process.argv[1]?.endsWith("effectiveness.mjs")) main().catch((e) => { console.error(`effectiveness: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
