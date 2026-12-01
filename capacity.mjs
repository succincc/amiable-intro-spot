// Automatic capacity: how many people a configuration can serve on free
// resources, which free limit binds first, and at what size each free limit
// is crossed. Pure; no network. The numbers it starts from are each marked
// with where they come from: PRODUCTION (measured on the live engine's own
// runs, at two people), DOCUMENTED (a provider's published free limit) or
// SYNTHETIC (loadtest/e2e/scale.mjs and bench.mjs, made-up people on a
// local Postgres).
//
//   node capacity.mjs                 the projection for 30, 100, 500, 1,000 people
//   node capacity.mjs 250             one size
//   node capacity.mjs servable        the people today's configuration can serve, and why
//   node capacity.mjs check <n>       exit 1 when n people are past what the configuration serves
//
// forusers.mjs reads servable() when FORUSERS_CAPACITY=auto: people past
// the number are counted and not started. Nothing here buys, enables or
// configures anything: every paid item is printed as "owner decision; not
// activated".

import { simulate as growthSimulate } from "./growth.mjs";

import "./quiet.mjs";

const MiB = 1024 * 1024;
const GiB = 1024 * MiB;

/** Free limits, each from its provider's own page (DOCUMENTED). */
export const FREE = {
  github: {
    concurrentJobs: 20, // docs.github.com/actions/reference/limits: Free plan, standard runners
    jobMaxMin: 360, // the same page: 6 hours a job on GitHub-hosted runners
    matrixMax: 256, // the same page: jobs a matrix may make
    minutesPublic: Infinity, // standard runners on a public repository are free (docs.github.com billing)
    runner: { vcpu: 4, ramGB: 16 }, // ubuntu-latest on a public repository
    tokenRequestsPerHour: 1000, // GITHUB_TOKEN, per repository (REST rate limits)
  },
  supabase: {
    dbBytes: 500 * MiB, // usage.mjs ALLOWANCES (supabase.com/pricing, read 29 Nov 2026)
    egressBytesMonth: 5 * GiB,
    authMau: 50_000,
    directConnections: 60, // Nano compute on Free (supabase.com/docs/guides/platform/compute-and-disk)
    poolerClients: 200,
    pro: { usdMonth: 25, dbBytes: 8 * GiB, egressBytesMonth: 250 * GiB, authMau: 100_000 }, // supabase.com/pricing; billing not enabled
  },
  models: {
    // provision.mjs DOCUMENTED_FREE: requests a day for one account each.
    gemini: 250 * 2,
    groq: 1000,
    openrouter: 50,
    reserve: 0.1, // provision.mjs fairShare: kept for the panel's own writing
  },
  gmail: {
    // developers.google.com/gmail/api/reference/quota and
    // support.google.com/cloud/answer/13464321 (unverified apps).
    unverifiedUserCap: 100, // an app asking for gmail.readonly before Google's verification
    perUserUnitsPerMin: 15_000,
    perProjectUnitsPerMin: 1_200_000,
    unitsPerMessage: 5 + 5, // messages.list share + messages.get
    sendPerDayConsumer: 500, // a consumer Gmail account's sending limit
  },
};

/** What one person costs a day, and the fixed cost of the engine, from its own runs. */
export const MEASURED = {
  people: 2, // PRODUCTION, 1 Dec 2026: the owner and one approved person
  // Job-minutes (one runner held for a minute), runs of 1 Dec 2026, 00:20 UTC round:
  sweepMinPerPerson: (1804 + 2838) / 2 / 60, // sweep.yml, one job a person: 30.1 and 47.3 min (run 46525168185)
  sweepEveryMin: 240, // watch.yml: sweep.yml|4
  sweepParallel: 4, // sweep.yml max-parallel
  // measure.yml 237 s for 2 people (run 46537582648): setup and hand-on 14 s, the
  // rest in forusers.mjs steps (blocks 10, places 31, measure 98, type 4, score 52,
  // fit 24 s). Whether it grows with each person or with the owner's large queue
  // was not measured: an estimate, said as one.
  measureSecFixed: 14,
  measureSecPerPerson: (237 - 14) / 2,
  measureEveryMin: 120, // watch.yml: measure.yml|2 (the sweep's hand-on also starts it)
  measureTimeoutMin: 30,
  // tailor.yml 203 s for 2 people (run 46544442006): setup and unit checks 33 s,
  // "Write resumes" (forusers.mjs pretailor.mjs) 166 s. The same caveat.
  tailorSecFixed: 33,
  tailorSecPerPerson: 166 / 2,
  tailorEveryMin: 60,
  tailorTimeoutMin: 20,
  discoverTotalMin: 70, // forusers.mjs: discover.mjs shares about seventy minutes, at least one each
  discoverEveryMin: 120,
  discoverTimeoutMin: 90,
  quickMin: 396 / 60, // quick.yml, shared: the same for 2 or 2,000 people (each employer once)
  quickEveryMin: 60,
  watchMin: 14 / 60, // watch.yml, every ~10 min
  watchPerHour: 6,
  roundFixedMin: 55 / 60 + 14 * 1.0, // apply.yml gate 55 s, and a lane's setup about a minute (lane "none": 63 s) for 14 lanes
  readersFixedMinPerDay: 12 * 6 * 6, // the other employer readers (oracle, sf, icims, adp, ukg, boards, ...), ~6 min, about 12 of them, every 4 h (assumed)
  // Applying (scale.mjs MEASURED, production 28 Nov; growth.mjs RATES, production):
  appsPerPersonDay: 14, // measured average a person a day (growth.mjs RATES.measured)
  secPerApplication: (100 * 3 + 45 * 2 + 131 + 25) / 7, // Workday 100, Greenhouse 45, Oracle 131, other 25 s, by lanes with work
  turnOverheadSec: 12, // a person with nothing to do in a lane
  lanesWithWork: 7,
  roundsPerDay: 24,
  parallelPerRunner: 6, // apply.yml FORUSERS_PARALLEL_MAX; e2e on a runner: 30 people at 6 in 278 s, 1.47 GB
  mbPerBrowser: 600, // forusers.mjs FORUSERS_MB_EACH (one person's browser measured ~320 MB)
  laneTimeoutMin: 330,
  minTurnMin: 8, // forusers.mjs shareOfTime floor
  // Database: growth.mjs simulate (row sizes measured on databases built the
  // production way, rates measured live), a year on, archival policy on.
  dbYears: 1,
  connectionsPerWorker: 1, // PostgREST pools; each applier is one client at a time
  // Models: shared free-model requests per application tried, by consumer
  // (MODEL_USE below; agent A1's measurement of 1 Dec). The figure before it
  // was 16.5 (src/lib/provision.ts, 29 Nov lane records).
  requestsPerApplication: null,
  // Mail (tick.ts, watch.yml): every mailbox read every 25 min.
  mailReadsPerDay: (24 * 60) / 25,
  messagesPerRead: 3,
};

/**
 * Shared free-model requests per application tried, by consumer (fc/answers,
 * 1 Dec 2026). PRODUCTION: the applier's own tally ("parts of the engine
 * reached this run") in the public logs of 24 apply rounds on main, 30 Nov
 * 23:07 to 1 Dec 01:11 UTC: 59 lanes, 102 applications tried, 250 model
 * requests (108 of them refused at a free limit): resume 141, letter 60,
 * answer 32, pick 17. tailor.yml (pretailor.mjs), 8 runs: 56 resumes tried,
 * about 1.0 to 2.6 requests each with the fallbacks (1.0 taken here, per
 * application tried). ESTIMATE: scoring (src/lib/score.server.ts, one
 * request per 20 postings scored), not measurable during the 1 Dec
 * production hold; 0.5 assumes ten postings scored per application tried.
 *
 * `after`: each consumer once in-house first, with a model only to enhance
 * and nothing waiting on it: factual answers (resolveall.mjs, standing.mjs,
 * knowledge.mjs: 0 model calls on the benchmark), open-ended answers and
 * cover letters (agent A2's prose.mjs, in-house draft first), resume
 * tailoring (resumecraft.mjs: in-house first is the owner's stated design,
 * but the lanes still ask the model first and fall back on RATE_LIMIT; 0
 * here only once that order is turned round). Scoring is then the one
 * consumer left.
 */
export const MODEL_USE = {
  before: { tailoring: 141 / 102 + 1.0, coverLetters: 60 / 102, openEndedAnswers: 32 / 102, factualAnswers: 17 / 102, scoring: 0.5, other: 0 },
  after: { tailoring: 0, coverLetters: 0, openEndedAnswers: 0, factualAnswers: 0, scoring: 0.5, other: 0 },
  afterIfTailoringStays: { tailoring: 141 / 102 + 1.0, coverLetters: 0, openEndedAnswers: 0, factualAnswers: 0, scoring: 0.5, other: 0 },
  previousEstimate: 16.5,
};
export const perApplication = (use) => Object.values(use).reduce((t, v) => t + v, 0);
const USE = String(process.env.MODEL_USE ?? "before");
MEASURED.requestsPerApplication = USE === "previous" ? MODEL_USE.previousEstimate : perApplication(MODEL_USE[USE] ?? MODEL_USE.before);

/** Where the free model pool is crossed, and how many people it serves at zero cost, for each case. */
export function modelPoolPoints(cfg = configFromEnv({}), m = MEASURED) {
  const out = {};
  for (const [name, per] of [["previous estimate", MODEL_USE.previousEstimate], ["measured before", perApplication(MODEL_USE.before)], ["after, tailoring still model first", perApplication(MODEL_USE.afterIfTailoringStays)], ["after, every consumer in-house first", perApplication(MODEL_USE.after)]]) {
    const usable = cfg.modelPoolPerDay * (1 - FREE.models.reserve);
    const each = m.appsPerPersonDay * per;
    const people = each > 0 ? Math.floor(usable / each) : Infinity;
    out[name] = { requestsPerApplication: Number(per.toFixed(2)), servedAtZeroCost: people, crossedAt: people === Infinity ? null : people + 1 };
  }
  return out;
}

/** A configuration: what the owner has switched on. Every field optional. */
export function configFromEnv(env = process.env) {
  const n = (v, d) => (v === undefined || v === "" || !Number.isFinite(Number(v)) ? d : Number(v));
  return {
    concurrentJobs: n(env.SCALE_CONCURRENT_JOBS, FREE.github.concurrentJobs),
    applyShards: Math.max(1, n(env.SCALE_SHARDS, 1)),
    parallelPerRunner: Math.max(1, Math.min(16, n(env.FORUSERS_PARALLEL_MAX, MEASURED.parallelPerRunner))),
    dbLimitBytes: n(env.SCALE_DB_BYTES, FREE.supabase.dbBytes),
    modelPoolPerDay: n(env.MODEL_POOL_PER_DAY, FREE.models.gemini + FREE.models.groq + FREE.models.openrouter),
    gmailVerified: env.SCALE_GMAIL_VERIFIED === "1",
    sweepShared: env.SCALE_SWEEP_SHARED === "1",
  };
}

/** What `people` cost a day, and the limits each meets. */
export function demand(people, cfg = configFromEnv({}), m = MEASURED) {
  const N = Math.max(1, Math.floor(people));
  const P = cfg.parallelPerRunner;
  // Applying: browser minutes, held P to a runner, plus each person's turn in each lane.
  const applyJobMin = (N * (m.appsPerPersonDay * m.secPerApplication + m.lanesWithWork * m.roundsPerDay * m.turnOverheadSec)) / 60 / P
    + m.roundsPerDay * (m.roundFixedMin + (cfg.applyShards - 1) * 14 * 1.0);
  // The busiest lane in one round, minutes (Workday's three lanes share about 3/7 of the applications).
  const laneRoundMin = ((N / cfg.applyShards) * (m.turnOverheadSec + ((m.appsPerPersonDay / m.roundsPerDay) / m.lanesWithWork) * 100)) / 60 / P;
  const sweepRuns = (24 * 60) / m.sweepEveryMin;
  const sweepJobMin = cfg.sweepShared ? sweepRuns * m.quickMin : N * m.sweepMinPerPerson * sweepRuns;
  const sweepCycleMin = cfg.sweepShared ? m.quickMin : Math.ceil(N / m.sweepParallel) * m.sweepMinPerPerson;
  const measureRunMin = (m.measureSecFixed + N * m.measureSecPerPerson) / 60;
  const tailorRunMin = (m.tailorSecFixed + N * m.tailorSecPerPerson) / 60;
  const discoverEachMin = Math.max(1, Math.min(6, Math.floor((m.discoverTotalMin * 0.9) / N)));
  const discoverRunMin = 1 + N * discoverEachMin;
  const shardsFor = (runMin, timeout) => Math.ceil(runMin / (timeout - 2));
  const jobMinDay = applyJobMin + sweepJobMin
    + measureRunMin * ((24 * 60) / m.measureEveryMin)
    + tailorRunMin * ((24 * 60) / m.tailorEveryMin)
    + discoverRunMin * ((24 * 60) / m.discoverEveryMin)
    + m.quickMin * 24 + m.watchMin * m.watchPerHour * 24 + m.readersFixedMinPerDay;
  const avgConcurrent = jobMinDay / (24 * 60);
  // The database after a year at the measured rates, with the adaptive
  // archival policy (growth.mjs simulate: the project's own model).
  const dbBytes = growthSimulate({ people: N, years: m.dbYears }).db;
  const modelUsable = cfg.modelPoolPerDay * (1 - FREE.models.reserve);
  const modelNeed = N * m.appsPerPersonDay * m.requestsPerApplication;
  const mailUnitsPerMinPeak = ((N * m.messagesPerRead * FREE.gmail.unitsPerMessage) / 25);
  return {
    people: N,
    jobMinDay: Math.round(jobMinDay),
    avgConcurrentJobs: Number(avgConcurrent.toFixed(1)),
    applyJobMinDay: Math.round(applyJobMin),
    laneRoundMin: Math.round(laneRoundMin),
    sweepCycleMin: Math.round(sweepCycleMin),
    measureRunMin: Math.round(measureRunMin),
    measureShardsNeeded: shardsFor(measureRunMin, m.measureTimeoutMin),
    tailorRunMin: Math.round(tailorRunMin),
    tailorShardsNeeded: shardsFor(tailorRunMin, m.tailorTimeoutMin),
    discoverRunMin: Math.round(discoverRunMin),
    dbBytes: Math.round(dbBytes),
    modelNeedPerDay: Math.round(modelNeed),
    modelUsablePerDay: Math.round(modelUsable),
    modelShare: Number(Math.min(1, modelUsable / Math.max(1, modelNeed)).toFixed(3)),
    mailUnitsPerMinPeak: Math.round(mailUnitsPerMinPeak),
    browsersPerRunnerMB: P * m.mbPerBrowser,
  };
}

/** Each free limit this size crosses, said plainly: [{ limit, at, paid, decision }]. */
export function crossings(d, cfg = configFromEnv({}), m = MEASURED) {
  const out = [];
  if (d.avgConcurrentJobs > cfg.concurrentJobs) out.push({ limit: "github-concurrent-jobs", said: `${d.avgConcurrentJobs} jobs busy on average, over GitHub's ${cfg.concurrentJobs} at once`, paid: "self-hosted runners (own machines; no GitHub charge) or a paid plan's larger concurrency" });
  if (d.sweepCycleMin > m.sweepEveryMin) out.push({ limit: "sweep-cadence", said: `the per-person sweep comes round every ${d.sweepCycleMin} min, not ${m.sweepEveryMin} (4 at a time)`, paid: null });
  if (d.measureShardsNeeded > 1) out.push({ limit: "measure-timeout", said: `measure needs ${d.measureRunMin} min, over its ${m.measureTimeoutMin} min job: ${d.measureShardsNeeded} parts (FORUSERS_SHARD)`, paid: null });
  if (d.tailorShardsNeeded > 1) out.push({ limit: "tailor-timeout", said: `tailor needs ${d.tailorRunMin} min, over its ${m.tailorTimeoutMin} min job: ${d.tailorShardsNeeded} parts (FORUSERS_SHARD)`, paid: null });
  if (d.discoverRunMin > m.discoverTimeoutMin) out.push({ limit: "discover-timeout", said: `discover at its 1-min floor needs ${d.discoverRunMin} min, over its ${m.discoverTimeoutMin} min job`, paid: null });
  if (d.laneRoundMin > 60) out.push({ limit: "apply-hourly", said: `the busiest lane takes ${d.laneRoundMin} min a round, so rounds come less than hourly (SCALE_SHARDS splits it)`, paid: null });
  if (d.dbBytes > cfg.dbLimitBytes) out.push({ limit: "supabase-db", said: `${Math.round(d.dbBytes / MiB)} MB after ${m.dbYears} year(s) with the archival policy (growth.mjs), over the free ${Math.round(cfg.dbLimitBytes / MiB)} MB`, paid: `Supabase Pro, $${FREE.supabase.pro.usdMonth}/month (8 GB database)` });
  if (d.modelShare < 1) out.push({ limit: "model-quota", said: `the free pool pays for ${Math.round(d.modelShare * 100)}% of the model requests; the rest are answered without a model (saved answers, the record) or wait for the person`, paid: "a paid model tier, or each person's own free key (Advanced Settings)" });
  if (d.people > FREE.gmail.unverifiedUserCap && !cfg.gmailVerified) out.push({ limit: "gmail-oauth-100", said: `${d.people} mailboxes, over the ${FREE.gmail.unverifiedUserCap} users a Google app may sign in before verification (gmail.readonly is a restricted scope; whether the panel's app is verified is not known here: SCALE_GMAIL_VERIFIED=1 says it is)`, paid: "Google's app verification with a security assessment for restricted scopes (an assessor's fee); or each person's own Apps Script bridge (gmail-bridge/Code.gs, free)" });
  if (d.mailUnitsPerMinPeak > FREE.gmail.perProjectUnitsPerMin) out.push({ limit: "gmail-project-quota", said: `${d.mailUnitsPerMinPeak} units a minute, over the project's ${FREE.gmail.perProjectUnitsPerMin}`, paid: null });
  return out;
}

/** The largest number of people this configuration serves with no free limit crossed that stops work. */
export function servable(cfg = configFromEnv({}), m = MEASURED) {
  // The limits that stop work outright (others degrade: a slower sweep, fewer model answers).
  const hard = new Set(["github-concurrent-jobs", "supabase-db", "gmail-oauth-100"]);
  let lo = 1;
  let hi = 100_000;
  if (crossings(demand(1, cfg, m), cfg, m).some((c) => hard.has(c.limit))) return { people: 0, by: "even one person crosses a hard limit" };
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (crossings(demand(mid, cfg, m), cfg, m).some((c) => hard.has(c.limit))) hi = mid - 1;
    else lo = mid;
  }
  const next = crossings(demand(lo + 1, cfg, m), cfg, m).filter((c) => hard.has(c.limit));
  return { people: lo, by: next.map((c) => c.limit).join(", ") || "none" };
}

/** The first size (people) at which each limit is crossed, searched up to `most`. */
export function firstCrossing(cfg = configFromEnv({}), m = MEASURED, most = 5000) {
  const at = {};
  for (let n = 1; n <= most; n++) for (const c of crossings(demand(n, cfg, m), cfg, m)) if (!(c.limit in at)) at[c.limit] = { people: n, paid: c.paid };
  return at;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const cfg = configFromEnv(process.env);
  const [a, b] = process.argv.slice(2);
  if (a === "models") {
    console.log(JSON.stringify(modelPoolPoints(cfg)));
  } else if (a === "servable") {
    console.log(JSON.stringify({ config: cfg, ...servable(cfg) }));
  } else if (a === "check") {
    const s = servable(cfg);
    const n = Number(b);
    console.log(n > s.people ? `capacity: ${n} people is past the ${s.people} this configuration serves (${s.by}); refuse to enrol more until capacity is raised` : `capacity: ${n} of ${s.people} people`);
    process.exit(n > s.people ? 1 : 0);
  } else {
    const sizes = a ? [Number(a)] : [30, 100, 500, 1000];
    for (const n of sizes) {
      const d = demand(n, cfg);
      console.log(JSON.stringify(d));
      for (const c of crossings(d, cfg)) console.log(`  ${n}: ${c.limit}: ${c.said}${c.paid ? ` [paid way out: ${c.paid}; owner decision; not activated]` : ""}`);
    }
    console.log(`first crossing of each limit: ${JSON.stringify(firstCrossing(cfg))}`);
    console.log(`servable now: ${JSON.stringify(servable(cfg))}`);
  }
}
