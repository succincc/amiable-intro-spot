// Conversion: from a catalogue record to an eligible opportunity, stage by
// stage, with every loss put in one of four classes and the discovery effort
// shared by everybody it serves.
//
//   catalogue record -> verified identity -> official website -> careers page
//   -> hiring system -> vacancies -> monitored -> eligible opportunity
//
// What each stage means here, and who does the work (nothing new does it:
// this module only reads what the existing parts already record and says
// where each employer stands, what stopped it, and how the next run's effort
// is split):
//   catalogue  a public business record in the cold tier (natcold.py)
//   identity   evidence it is a genuine employer of people (emp_signal >= 0.6:
//              a regulated institution, a filer reporting employees, a
//              licensed facility, a government, PPP jobs, two sources), or
//              its own website (an own domain identifies the business)
//   website    its own registrable domain (the record, Form 990, NCES, or a
//              front page that names it and its place: njenrich.py)
//   careers    a careers page answered (careersprobe/monitor verdicts B b S A
//              O J C; rootcause classes that read a page)
//   system     a hiring system recognised (B b S A O J): with a reader or an
//              adapter, or not (unsupported)
//   vacancies  its own list or JobPosting markup shows openings (B, J, or a
//              reader that read postings)
//   monitored  on a re-look schedule (a companies board the quick reader
//              counts, or a cache entry with a next look)
//   eligible   at least one posting that passed every person's own filters
//              (title, place, eligibility; the existing measure/score path)
//
// Losses, four classes and nothing else (plus three states that are not
// losses: not looked at yet, no openings right now, a transient failure that
// is retried):
//   missing_website       no own website, or the one on record is gone,
//                         parked, or another company's
//   unsupported_platform  a hiring system, or the employer's own form, that
//                         the engine has no reader or adapter for
//   parsing_defect        something is there and our reading missed it (a
//                         script-drawn page, a careers link missed, a board
//                         seen but its list unconfirmed, a supported system
//                         misread, a reader that read nothing from a board
//                         that says it has openings)
//   genuine_restriction   the site or system said no: robots.txt, 401/403, a
//                         bot wall, 429, a sign-in wall, a human check. These
//                         are honoured, never got round.
//
// Effort: the owner's 60/20/15/5 split (NJ, NY+PA, rest of the East Coast,
// remote) is the floor of NJ's share and the starting point; it moves toward
// where the active people are (their own home regions and remote choice,
// counted, never changed), and any share a region cannot use goes to the
// others (monitor.allocateLooks). Monitoring is per employer domain, shared:
// one look serves every person; per-person work starts only at matching, so
// the looks a run needs do not grow with the number of people.
//
// Pure: unit.mjs tests it. `node convert.mjs plan` prints the production
// activation steps (for the coordinator; nothing is dispatched from here).
import { regionOf, SHARES, allocateLooks } from "./monitor.mjs";

export const STAGES = ["catalogue", "identity", "website", "careers", "system", "vacancies", "monitored", "eligible"];
export const LOSSES = ["missing_website", "unsupported_platform", "parsing_defect", "genuine_restriction"];
export const NOT_LOSSES = ["not_yet", "no_openings_now", "transient", "no_evidence"];

// Systems the engine reads AND applies on with its own adapter (tier 3 in
// COVERAGE.md); the rest of the recognised systems are read only, or not.
export const ADAPTERS = new Set(["workday", "greenhouse", "lever", "ashby", "smartrecruiters", "oracle", "successfactors", "eightfold", "paylocity", "icims", "bamboohr", "jazzhr", "recruitee", "workable", "jobvite", "teamtailor", "pinpoint"]);
export const READERS = new Set([...ADAPTERS, "ukg", "adp", "adpmyjobs", "jibe", "breezy", "personio", "rippling"]);

// rootcause.mjs classes -> loss class (or a state that is not a loss).
const ROOT = {
  resolved_now: null, system_with_reader: null, own_site_jobposting: null, no_vacancies_board: "no_openings_now", no_vacancies_stated: "no_openings_now",
  dns_unresolved: "missing_website", parked_or_for_sale: "missing_website", redirects_to_another_company: "missing_website", site_mismatch: "missing_website", no_careers_page: "missing_website",
  unsupported_ats: "unsupported_platform", own_site_no_system: "unsupported_platform", job_feed: "unsupported_platform",
  js_rendered_careers: "parsing_defect", careers_link_missed: "parsing_defect", board_unconfirmed: "parsing_defect", supported_ats_misclassified: "parsing_defect",
  access_denied: "genuine_restriction", auth_required: "genuine_restriction", robots_disallow: "genuine_restriction", rate_limited: "genuine_restriction",
  tls_failure: "transient", timeout: "transient", connection_failed: "transient", network_other: "transient", inconclusive: "not_yet",
};
// monitor.mjs verdict letters -> (furthest stage, loss or state).
const VERDICT = {
  B: ["vacancies", null], b: ["system", "no_openings_now"], S: ["system", null], A: ["system", "unsupported_platform"], O: ["system", "unsupported_platform"],
  J: ["vacancies", null], C: ["careers", "unsupported_platform"], N: ["website", "missing_website"], R: ["website", "genuine_restriction"], X: ["website", "genuine_restriction"], D: ["website", "transient"],
};
// discoknow.mjs failure categories -> loss class.
const FAIL = {
  "domain-gone": "missing_website", "no-careers-page": "missing_website", "policy-refusal": "genuine_restriction", "robots-no": "genuine_restriction", "bot-wall": "genuine_restriction",
  "rate-limited": "genuine_restriction", timeout: "transient", unreachable: "transient", "no-system": "unsupported_platform", "board-empty": "no_openings_now",
  "board-mismatch": "parsing_defect", "unsupported-system": "unsupported_platform", "adapter-pending": "unsupported_platform",
};

/** The loss class (or not-a-loss state) for a rootcause class, a verdict letter or a discoknow failure category; null when it is no loss. */
export function lossOf({ rootcause, verdict, fail } = {}) {
  if (rootcause && rootcause.startsWith("bot_wall")) return "genuine_restriction";
  if (rootcause && rootcause in ROOT) return ROOT[rootcause];
  if (fail && fail in FAIL) return FAIL[fail];
  if (verdict && verdict in VERDICT) return VERDICT[verdict][1];
  return rootcause || fail || verdict ? "not_yet" : null;
}

const at = (s) => STAGES.indexOf(s);
const further = (a, b) => (at(a) >= at(b) ? a : b);

/**
 * Where one employer stands. Fields (all optional; whatever the existing parts recorded):
 *   signal (emp_signal), domain, website_how ("none found <date>" when the website search tried and failed),
 *   verdict (monitor letter), system (ats name), openings (count from its own list), postings (read, 30 d),
 *   monitored (bool: a board counted on a schedule or a cache entry with a next look), eligible (postings that passed
 *   a person's filters), rootcause (class), fail (discoknow category), readerError (a reader read nothing from a board with openings).
 * Returns { stage, loss } with loss one of LOSSES, NOT_LOSSES, or null (reached eligible).
 */
export function stageOf(e = {}) {
  let stage = "catalogue";
  if ((e.signal ?? 0) < 0.6 && !e.domain) return { stage, loss: "no_evidence" };
  stage = (e.signal ?? 0) >= 0.6 ? "identity" : "catalogue";
  if (!e.domain) return { stage, loss: "missing_website" };
  stage = further(stage, "website");
  const sys = String(e.system ?? "").toLowerCase();
  if (e.verdict && e.verdict in VERDICT) stage = further(stage, VERDICT[e.verdict][0]);
  if (sys) stage = further(stage, "system");
  if ((e.openings ?? 0) > 0 || (e.postings ?? 0) > 0) stage = further(stage, "vacancies");
  if (e.monitored && at(stage) >= at("system")) stage = further(stage, "monitored");
  if ((e.eligible ?? 0) > 0 && at(stage) >= at("vacancies")) return { stage: "eligible", loss: null };
  // Why it stopped where it did: the most specific evidence first.
  if (e.readerError || ((e.openings ?? 0) > 0 && (e.postings ?? 0) === 0 && READERS.has(sys))) return { stage, loss: "parsing_defect" };
  if (sys && !READERS.has(sys)) return { stage, loss: "unsupported_platform" };
  const l = lossOf(e);
  if (l) return { stage, loss: l };
  if (at(stage) >= at("vacancies")) return { stage, loss: e.monitored ? "no_openings_now" : "not_yet" };
  if (at(stage) === at("system")) return { stage, loss: (e.openings ?? null) === 0 ? "no_openings_now" : "not_yet" };
  return { stage, loss: "not_yet" };
}

/**
 * The funnel: per region, how many employers reached each stage (cumulative: an
 * employer at "vacancies" counts at every stage before it too), and the losses at
 * each stage. rows: [{ state, ...stageOf fields }]. Counts only.
 */
export function funnel(rows = []) {
  const out = {};
  for (const r of rows) {
    const g = regionOf(r.state);
    const f = (out[g] ??= { reached: Object.fromEntries(STAGES.map((s) => [s, 0])), losses: {}, lossAt: {} });
    const { stage, loss } = stageOf(r);
    for (const s of STAGES.slice(0, at(stage) + 1)) f.reached[s] += 1;
    if (loss) {
      f.losses[loss] = (f.losses[loss] ?? 0) + 1;
      (f.lossAt[stage] ??= {})[loss] = (f.lossAt[stage]?.[loss] ?? 0) + 1;
    }
  }
  return out;
}

/**
 * Rows for the funnel from what the database already holds (natcat's own reads):
 * one row per shared-list employer. candidates [{ name, status, ats, note,
 * careers_url, resolved_url }], companies [{ name, ats, token, enabled }],
 * jobs (30 d) [{ company, score, skip_reason, applied_at, location }].
 * Helpers are handed in (natcat's employerKey, originState, eligible and
 * discoknow's knowledgeFromNote) so this module stays pure. Cold-tier
 * employers not on the shared list are counted by natcold's manifest, not here.
 */
export function rowsFromRecords({ candidates = [], companies = [], jobs = [], bar = null } = {}, { employerKey, originState, eligible, knowledgeFromNote }) {
  const boards = new Map();
  for (const c of companies) if (c.enabled !== false && c.ats && c.token) boards.set(employerKey(c.name), c.ats);
  const posts = new Map();
  const elig = new Map();
  const placed = new Map();
  for (const j of jobs) {
    const k = employerKey(j.company);
    if (!k) continue;
    posts.set(k, (posts.get(k) ?? 0) + 1);
    if (eligible(j, bar)) elig.set(k, (elig.get(k) ?? 0) + 1);
    const st = String(j.location ?? "").match(/,\s*([A-Z]{2})\b/)?.[1];
    if (st && !placed.has(k)) placed.set(k, st);
  }
  const rows = [];
  const seen = new Set();
  for (const c of candidates) {
    const k = employerKey(c.name);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    const kn = knowledgeFromNote(c);
    const system = boards.get(k) ?? c.ats ?? kn.system ?? null;
    rows.push({
      state: originState(c.note) ?? placed.get(k) ?? null, signal: 0.6, domain: c.careers_url || c.resolved_url ? "on-record" : null,
      verdict: c.status === "ok" ? (boards.has(k) ? "B" : "S") : kn.page ? "C" : null, system, fail: kn.fail?.cat ?? null,
      openings: kn.cadence?.openings ?? null, postings: posts.get(k) ?? 0, monitored: boards.has(k), eligible: elig.get(k) ?? 0,
    });
  }
  return rows;
}

/**
 * asr/disc: the unsupported-platform loss by what it is, per region: the
 * hiring system's name where one was recognised and nothing here reads it,
 * else what the record says ("no system recognised" on the employer's own
 * page, "queued for its adapter", ...). Counts only; a system's name is a
 * product's, never an employer's.
 */
export function unsupportedBy(rows = []) {
  const out = {};
  for (const r of rows) {
    if (stageOf(r).loss !== "unsupported_platform") continue;
    const sys = String(r.system ?? "").toLowerCase();
    const why = sys && !READERS.has(sys) ? sys
      : r.fail === "no-system" ? "own page, no system recognised"
        : r.fail === "adapter-pending" ? `${sys || "a system"}: queued for its adapter`
          : r.fail === "unsupported-system" ? `${sys || "a system"}: no adapter`
            : r.verdict === "C" ? "own careers page, no system recognised" : r.fail ? `other: ${r.fail}` : "other";
    const g = regionOf(r.state);
    (out[g] ??= {})[why] = (out[g][why] ?? 0) + 1;
  }
  return out;
}

/**
 * How each system named in the loss is handled elsewhere, in a word:
 * "own site" (read as the employer's own site by discover.mjs: its map, its
 * JobPosting data, a Phenom page's own openings), "sysread" (a published
 * list read by sysread.mjs in discover's turn), or why it is not read
 * (sysread.mjs NOT_READ, shortened). `notRead` and `sysReaders` are handed
 * in so this module stays pure.
 */
export function handledAs(system, { notRead = {}, sysReaders = {} } = {}) {
  const s = String(system ?? "").toLowerCase();
  if (sysReaders[s] && notRead[`${s} (enterprise)`]) return "sysread: business edition only; enterprise not read: session";
  if (sysReaders[s]) return "sysread";
  const why = notRead[s] ?? notRead[`${s} (enterprise)`];
  if (!why) return null;
  if (/own site/.test(why)) return "own site";
  if (/terms/.test(why)) return "not read: terms";
  if (/session|posted back/.test(why)) return "not read: session";
  if (/token/.test(why)) return "not read: token";
  if (/no date/.test(why)) return "not read: no dates";
  return "not read";
}

/** Counts-only log lines for unsupportedBy: the largest twenty a region, each system with how it is handled. */
export function unsupportedLines(u, how = {}) {
  return Object.entries(u).map(([g, by]) => `conversion ${g} unsupported, by system: ${JSON.stringify(Object.fromEntries(Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, n]) => { const h = handledAs(k, how); return [h ? `${k} (${h})` : k, n]; })))}`);
}

/** Counts-only log lines for a funnel (no name, domain or place). */
export function funnelLines(f) {
  const lines = [];
  for (const [g, x] of Object.entries(f)) {
    lines.push(`conversion ${g}: ${STAGES.map((s) => `${s} ${x.reached[s]}`).join("; ")}`);
    lines.push(`conversion ${g} losses: ${[...LOSSES, ...NOT_LOSSES].filter((l) => x.losses[l]).map((l) => `${l} ${x.losses[l]}`).join("; ") || "none"}`);
  }
  return lines;
}

/**
 * Active demand by region: the people whose autopilot is on, by their own home
 * state and their own remote choice (read, never changed). people: [{ state,
 * remote: "only"|"also"|"no", active }]. A person who takes remote work adds
 * to "remote" as well as their home region; remote-only adds to remote alone.
 */
export function demandOf(people = []) {
  const d = { nj: 0, ny_pa: 0, east: 0, remote: 0 };
  for (const p of people) {
    if (p?.active === false) continue;
    const remote = String(p?.remote ?? "no");
    if (remote !== "only") d[regionOf(p?.state)] += 1;
    if (remote === "only" || remote === "also") d.remote += remote === "only" ? 1 : 0.5;
  }
  return d;
}

/**
 * Shares for this run: the owner's split moved halfway toward where the active
 * people are, NJ never below its 60% while anybody active is in NJ or nobody
 * is active anywhere; then normalised. No demand at all: the owner's split.
 */
export function sharesFor(demand = {}, base = SHARES, { pull = 0.5 } = {}) {
  const total = Object.values(demand).reduce((s, n) => s + (n || 0), 0);
  if (!total) return { ...base };
  const w = {};
  for (const r of Object.keys(base)) w[r] = (1 - pull) * base[r] + pull * ((demand[r] || 0) / total);
  const njFloor = (demand.nj || 0) > 0 ? base.nj : 0;
  if (w.nj < njFloor) {
    const rest = Object.keys(w).filter((r) => r !== "nj");
    const restSum = rest.reduce((s, r) => s + w[r], 0) || 1;
    for (const r of rest) w[r] = (w[r] / restSum) * (1 - njFloor);
    w.nj = njFloor;
  }
  const sum = Object.values(w).reduce((s, n) => s + n, 0);
  for (const r of Object.keys(w)) w[r] = Math.round((w[r] / sum) * 1e4) / 1e4;
  return w;
}

/** The looks of one run by region: the shares for the demand, with unused share passed on (monitor.allocateLooks). */
export function allocate(budget, due, people = [], base = SHARES) {
  const shares = sharesFor(demandOf(people), base);
  return { shares, looks: allocateLooks(budget, due, shares) };
}

/**
 * Shared monitoring: the employer domains a cycle looks at, once each, whoever
 * they serve. employers: [{ domain, state }]; people: as demandOf. A domain is
 * in the set when its region has any active demand or is in the owner's split
 * (all four always are: the split keeps the catalogue fresh); people only
 * decide the order (the shares), never a second look. Returns { domains, looks,
 * perPerson } where looks is the count of distinct domains and perPerson is the
 * fan-out done after a look (matching), which is the only part that grows with people.
 */
export function sharedPlan(employers = [], people = []) {
  const seen = new Set();
  for (const e of employers) if (e?.domain) seen.add(String(e.domain).toLowerCase());
  const active = people.filter((p) => p?.active !== false).length;
  return { domains: seen, looks: seen.size, perPerson: active };
}

/**
 * The production activation, in order, each step with its own budget. For the
 * coordinator to dispatch, one at a time, after the hold lifts; nothing here
 * runs anything. Budgets: wall minutes, runner minutes, production rows read
 * and written (estimates from the measured runs named in each step).
 */
export const ACTIVATION = [
  { n: 1, what: "Point the catalogue's readers at the certified release", how: "after the owner accepts the website-merge policy: change `catalogue-cold` to the new tag in natcat.yml (7 places) and resolve.yml's plan job (5 places), or publish that tag's files to catalogue-cold with natcold.yml publish=true", prod: false, budget: { minutes: 5, runner_minutes: 0, rows_read: 0, rows_written: 0 }, gate: "restore test PASS on the new tag (natcold publish job)" },
  { n: 2, what: "Migrations for the knowledge the funnel reads", how: "apply 20261202160000_discovery_knowledge.sql and 20261202151500_employer_rootcause.sql (additive: nullable jsonb columns on company_candidates)", prod: true, budget: { minutes: 2, runner_minutes: 0, rows_read: 0, rows_written: 0 }, gate: "schemacheck 0 errors; the code falls back to notes without them" },
  { n: 3, what: "Region and county numbers, report only", how: "natcat.yml cold_in=true apply=false", prod: true, budget: { minutes: 6, runner_minutes: 6, rows_read: 12000, rows_written: 0 }, gate: "database health green (dbhealth) before; the by-region and by-county lines read" },
  { n: 4, what: "Monitor NJ and hand on, report only", how: "resolve.yml apply=false monitor=4 monitor_states=NJ monitor_minutes=40 resolver=on", prod: true, budget: { minutes: 55, runner_minutes: 180, rows_read: 6000, rows_written: 0 }, gate: "the monitor's report: handed on about 3% of looks; refusals honoured" },
  { n: 5, what: "First applying monitor run (NJ)", how: "resolve.yml apply=true monitor=4 monitor_states=NJ monitor_minutes=40 resolver=on", prod: true, budget: { minutes: 75, runner_minutes: 200, rows_read: 6000, rows_written: 1200 }, gate: "step 4 clean; at most 400 resolver writes plus the hand-on (about 600 candidates, about 150 boards)" },
  { n: 6, what: "Read what was found", how: "nothing to dispatch: the watch clock's quick reader counts new boards hourly (cadence.mjs); measure.yml scores", prod: true, budget: { minutes: 60, runner_minutes: 10, rows_read: 2000, rows_written: 800 }, gate: "new postings per board within an hour; no duplicate jobs (dedup by url)" },
  { n: 7, what: "Root-cause records written privately", how: "universal.yml with ROOTCAUSE_WRITE=1 (one batch of failed employers)", prod: true, budget: { minutes: 35, runner_minutes: 32, rows_read: 400, rows_written: 352 }, gate: "migration 20261202151500 applied" },
  { n: 8, what: "The conversion funnel, report only", how: "natcat.yml cold_in=true apply=false (its region report then carries the funnel lines from convert.mjs)", prod: true, budget: { minutes: 6, runner_minutes: 6, rows_read: 12000, rows_written: 0 }, gate: "losses classified: missing_website / unsupported_platform / parsing_defect / genuine_restriction" },
  { n: 9, what: "The monitor's clock writes", how: "MONITOR_SCHEDULE_WRITES: \"true\" at the top of resolve.yml (two runs a day, 02:41 and 14:41 UTC)", prod: true, budget: { minutes: 0, runner_minutes: 360, rows_read: 12000, rows_written: 2400 }, gate: "steps 5-8 healthy on two consecutive measurements" },
  { n: 10, what: "Widen past NJ", how: "monitor_states=NJ,NY,PA then the East Coast, the shares from convert.sharesFor (the active people's regions)", prod: true, budget: { minutes: 0, runner_minutes: 360, rows_read: 12000, rows_written: 2400 }, gate: "NJ first pass complete (about 3.5 days at two runs a day)" },
];

/** The activation steps as plain lines (for the hand-back and the docs). */
export function activationLines(steps = ACTIVATION) {
  return steps.map((s) => `${s.n}. ${s.what}${s.prod ? " [production slot]" : ""}: ${s.how}. Budget: ${s.budget.minutes} min, ${s.budget.runner_minutes} runner-min, reads ~${s.budget.rows_read}, writes ~${s.budget.rows_written}. Gate: ${s.gate}.`);
}

if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === "plan") {
  (await import("./quiet.mjs")).guardLogs();
  for (const l of activationLines()) console.log(l);
}
