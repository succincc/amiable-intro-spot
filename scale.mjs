/**
 * How the engine's fixed capacity divides as approved people are added: a
 * synthetic test for 2, 5, 10, 20 and 30 people, with no account, database
 * or network. Nothing here runs anything; it applies the engine's own rules
 * to timings measured on its own runs.
 *
 * The rules, each from where it lives:
 *   applying   one round an hour (watch.yml), a round that is still
 *              running holds the next (concurrency, no cancelling); in each
 *              lane people take turns, each given forusers.mjs shareOfTime
 *              of RUN_BUDGET_MIN 300, at most MAX_JOBS 60 tries a turn, and
 *              at most their own daily cap a day (search_config.daily_cap:
 *              the owner's is 300; 50 for a person who never set one).
 *   fresh      wdfresh.mjs, every person in one 25-min job, BUDGET_MINUTES
 *              each (forusers.mjs freshShare).
 *   discovery  one sweep job per person, four at a time, every 120 min; a
 *              sweep still running holds the next.
 *   mail       the watch job every 30 min, 5 min long, asking the panel to
 *              carry on until every mailbox is read; each is due every 25.
 *
 * What this cannot tell: how a portal, the panel's one server or the free
 * database behave under thirty people's load. That needs synthetic accounts,
 * which are the owner's to approve.
 *
 *   node scale.mjs            the table for 1, 2, 5, 10, 20 and 30 people
 *   node scale.mjs 12         one size
 */
import "./quiet.mjs";
process.env.FORUSERS_IMPORT_ONLY = "1";
const { shareOfTime, freshShare } = await import("./forusers.mjs");

/** Inputs, each with where it was measured (runs of 28 Nov 2026). */
export const MEASURED = {
  roundEveryMin: 60, // watch.yml starts a timed round an hour after the last (cron 26 */3 is the backstop)
  laneBudgetMin: 300, // apply.yml RUN_BUDGET_MIN; lane job timeout 330
  laneTimeoutMin: 330,
  maxJobsPerTurn: 60, // apply.yml MAX_JOBS
  dailyCap: 300, // the owner's own search_config.daily_cap (14:55 lane log); 50 is the default for a new person
  lanesByKind: { workday: 3, greenhouse: 2, oracle: 1, other: 1 }, // lanes with work, 14:00 and 14:55 rounds
  secPerTry: { workday: 100, greenhouse: 45, oracle: 131, other: 25 }, // 51-160 s Workday; ~40 s; 131 s; ~20 s
  turnOverheadSec: 12, // a person with nothing to do in a lane: "9s in all", plus signing in
  todayTriesPerTurn: 3, // 14:55 round: 22 tries over 7 lanes, one person with a queue
  freshJobMin: 25, // sweep.yml fresh job timeout
  freshSecPerPerson: 481, // 14:27 sweep: the owner's pass, 262 employers, 481 s
  freshDefaultMin: 8, // wdfresh.mjs BUDGET_MINUTES default
  sweepMinPerPerson: 18, // 14:36 sweep: 16 and 18 min per person job
  sweepParallel: 4, // sweep.yml max-parallel
  sweepEveryMin: 120, // sweep.yml: every odd hour
  watchEveryMin: 30, // watch runs at :00 and :30
  watchUsableSec: 240, // 5-min job less its checks (12 s) and setup
  mailSecQuiet: 2, // 15:30 tick: a mailbox with nothing new, 2 s
  mailSecBusy: 47, // 15:30 tick: 20 messages read, 17 filed, 47 s
  mailDueMin: 25, // tick.ts MAIL_EVERY_MIN
  jobRowsNow: 8626, // tenancy run 13:35: jobs table, two people, never pruned
  // What was changed on 28 Nov, afternoon, and can be set back:
  freshShared: true, // sweep.yml FRESH_SHARED=1: each employer fetched once for everyone
  freshSharedBudgetMin: 18, // sweep.yml BUDGET_MINUTES for the shared pass
  freshSecPerPersonShared: 3, // one person's setup in the shared pass: profile, boards, held vacancies
  mailGroups: 6, // watch.yml MAIL_GROUPS: mailboxes read by six callers at once
  applyParallel: 3, // apply.yml FORUSERS_PARALLEL: three people side by side (fixtures: 3 at once took the 260 s of one)
};

/** Applying: what one lane round takes and what each person gets from it. */
export function applying(people, triesWanted, m = MEASURED) {
  const slots = Math.ceil(people / Math.max(1, m.applyParallel || 1));
  const shareMin = shareOfTime(slots, m.laneBudgetMin);
  let roundMin = 0;
  let triesPerRound = 0;
  for (const [kind, lanes] of Object.entries(m.lanesByKind)) {
    const sec = m.secPerTry[kind];
    const byTime = Math.max(0, Math.floor((shareMin * 60 - m.turnOverheadSec) / sec));
    const tries = Math.min(byTime, m.maxJobsPerTurn, triesWanted);
    const laneMin = Math.min(m.laneTimeoutMin, (slots * (m.turnOverheadSec + tries * sec)) / 60);
    roundMin = Math.max(roundMin, laneMin);
    triesPerRound += tries * lanes;
  }
  const cycleMin = Math.max(m.roundEveryMin, Math.ceil(roundMin));
  const roundsPerDay = (24 * 60) / cycleMin;
  const triesPerDay = Math.round(triesPerRound * roundsPerDay);
  return {
    shareMin,
    roundMin: Math.round(roundMin),
    cycleMin,
    roundsPerDay: Number(roundsPerDay.toFixed(1)),
    triesPerPersonDay: triesPerDay,
    capBinds: triesPerDay > m.dailyCap,
  };
}

/** The fresh reader: how many people's passes fit in its one job. */
export function fresh(people, m = MEASURED, share = freshShare) {
  if (m.freshShared) {
    // One fetch of every employer for everyone, then each person's setup.
    const room = m.freshSharedBudgetMin * 60 - m.freshSecPerPerson;
    const fit = Math.min(people, Math.max(0, Math.floor(room / m.freshSecPerPersonShared)));
    return { minEach: 0, reached: fit, cutOff: people - fit };
  }
  const each = Math.min(m.freshSecPerPerson, share(people, m.freshDefaultMin) * 60) + 2;
  const fit = Math.min(people, Math.floor((m.freshJobMin * 60 - 30) / each));
  return { minEach: Math.round(each / 6) / 10, reached: fit, cutOff: people - fit };
}

/** Discovery and mail: how long until each person comes round again. */
export function cycles(people, m = MEASURED) {
  const sweepMin = Math.max(m.sweepEveryMin, Math.ceil(people / m.sweepParallel) * m.sweepMinPerPerson);
  const mailEvery = (sec) => {
    const perWatch = Math.max(1, Math.floor(m.watchUsableSec / sec)) * Math.max(1, m.mailGroups || 1);
    return Math.max(m.mailDueMin, Math.ceil(people / perWatch) * m.watchEveryMin);
  };
  return { sweepEveryMin: sweepMin, mailQuietEveryMin: mailEvery(m.mailSecQuiet), mailBusyEveryMin: mailEvery(m.mailSecBusy) };
}

/** Everything for one size. */
export function capacity(n, m = MEASURED) {
  const people = Math.max(1, Math.floor(n));
  return {
    people,
    today: applying(people, m.todayTriesPerTurn, m),
    full: applying(people, Infinity, m),
    fresh: fresh(people, m),
    ...cycles(people, m),
    jobRows: Math.round((m.jobRowsNow / 2) * people),
  };
}

/** The limits a size meets, said plainly. */
export function limits(c, m = MEASURED) {
  const out = [];
  if (c.full.cycleMin > m.roundEveryMin) out.push(`with full queues a round takes ${c.full.roundMin} min, so rounds come every ${c.full.cycleMin} min, not ${m.roundEveryMin}`);
  if (c.today.cycleMin > m.roundEveryMin) out.push(`even with today's queues rounds come every ${c.today.cycleMin} min`);
  if (c.fresh.cutOff > 0) out.push(`the fresh reader reaches ${c.fresh.reached} of ${c.people} in a run`);
  if (c.sweepEveryMin > m.sweepEveryMin) out.push(`discovery comes round every ${c.sweepEveryMin} min, not ${m.sweepEveryMin}`);
  if (c.mailBusyEveryMin > 60) out.push(`busy mailboxes are read every ${c.mailBusyEveryMin} min`);
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const sizes = process.argv[2] ? [Number(process.argv[2])] : [1, 2, 5, 10, 20, 30];
  console.log("people | turn min | round min (today/full) | tries a person a day (today/full, owner's cap 300) | fresh reached | discovery every | mail every (quiet/busy) | job rows");
  for (const n of sizes) {
    const c = capacity(n);
    console.log(
      [
        String(c.people).padStart(6),
        String(c.today.shareMin).padStart(8),
        `${c.today.roundMin}/${c.full.roundMin}`.padStart(22),
        `${c.today.triesPerPersonDay}/${c.full.triesPerPersonDay}`.padStart(41),
        `${c.fresh.reached} of ${c.people}`.padStart(13),
        `${c.sweepEveryMin} min`.padStart(15),
        `${c.mailQuietEveryMin}/${c.mailBusyEveryMin} min`.padStart(23),
        String(c.jobRows).padStart(8),
      ].join(" | "),
    );
  }
  for (const n of sizes) {
    const l = limits(capacity(n));
    if (l.length) console.log(`  ${n}: ${l.join("; ")}`);
  }
}
