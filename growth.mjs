// How big the database and the file store grow, month by month, for a
// number of people over years, with the adaptive archival policy or
// without it. Pure: the sizes are measured (loadtest/storage-measure.mjs,
// on databases built the production way), the rates are assumptions said
// below, and storage.mjs prints this with the live rates in their place.
//
// Without the policy is lean storage as it was before migration
// 20261129100000: far and scored-out postings removed (remembered 45 days),
// an application's text cut to 600 characters after 30 days, alert bodies
// let go after 30 days, every history row kept, and the shared description
// of every posting ever found kept (nothing let go of the catalogue).
const MiB = 1024 * 1024;
const MB = MiB;
/** The database's target and the free plan's limit (migration: archive_policy_for). */
export const TARGET_BYTES = 350 * MiB;
export const LIMIT_BYTES = 500 * MiB;
/** The levels, lowest first: from what size each applies, and its ages in days (queue_days null: never). */
export const LEVELS = [
  { level: "calm", from: 0, slim_days: 365, evidence_days: 1095, low_days: 365, queue_days: null },
  { level: "warm", from: 210 * MiB, slim_days: 180, evidence_days: 365, low_days: 180, queue_days: 180 },
  { level: "high", from: 297 * MiB, slim_days: 90, evidence_days: 180, low_days: 90, queue_days: 90 },
  { level: "over", from: 350 * MiB, slim_days: 30, evidence_days: 90, low_days: 30, queue_days: 45 },
  { level: "critical", from: 425 * MiB, slim_days: 7, evidence_days: 30, low_days: 14, queue_days: 21 },
];

/** As archive_policy_for(): the level and ages for a database of this size. */
export function policyFor(dbBytes) {
  const b = Math.max(0, Number(dbBytes) || 0);
  const l = [...LEVELS].reverse().find((x) => b >= x.from);
  return { level: l.level, slim_days: l.slim_days, evidence_days: l.evidence_days, low_days: l.low_days, queue_days: l.queue_days, target_bytes: TARGET_BYTES, limit_bytes: LIMIT_BYTES };
}


/**
 * Bytes a row of each kind takes in each tier, indexes included, tables
 * rewritten (loadtest/storage-measure.mjs, 1,500 rows a kind, 29 Nov 2026),
 * and the text a file holds a row (before gzip). "text" is the shared
 * description as measured live (18.9 MB for 4,349 entries, 29 Nov): the
 * made-up text measured 3,654.
 */
export const MEASURED = {
  measured_on: "2026-11-29",
  empty_database: 10_640_407,
  // With a tailored resume on every application (live: 96 bytes of resume a posting row, about one per application).
  application: { hot: 12_714, lean: 10_331, slim: 1_759, archived: 366, raw_slim: 12_524, raw_rows: 2_401, file_slim: 1_277, file_rows: 170 },
  alert: { hot: 1_851, slim: 623, archived: 16, raw_slim: 1_332, raw_rows: 816, file_slim: 162, file_rows: 67 },
  skipped: { hot: 4_233, archived: 137, raw_rows: 1_031, file_rows: 50 },
  text: 4_350,
  row_without_text: 4_233 - 3_610,
  memory: 109,
};

/** Rates a person a day: applications, alerts and unlinked mail, postings found by ongoing discovery (backfill excluded). */
export const RATES = {
  light: { apps: 3, alerts: 10, finds: 30 },
  measured: { apps: 14, alerts: 18, finds: 62 },
  heavy: { apps: 33, alerts: 25, finds: 120 },
};

/** How much of what people keep is the same posting (docs/STORAGE.md, measured; three metros, the lower). */
export function sharedShare(people) {
  if (people >= 30) return 0.32;
  if (people >= 20) return 0.24;
  if (people >= 10) return 0.14;
  if (people >= 5) return 0.19;
  return 0;
}

/**
 * Assumptions, each a parameter:
 *   fixed      the database's part that does not grow with people: the
 *              empty structure, the shared employer and place lists, free
 *              space Postgres reuses (live 29 Nov: 93.5 MB at 2 people, of
 *              which about 30 MB is their postings, texts, mail and events)
 *   bloat      per-person data in live tables over rewritten ones
 *   far        share of finds set aside for distance, title or place
 *              (removed by lean storage at once, remembered 45 days)
 *   scored     share scored out (removed after 21 days, remembered 45)
 *   kept_skip  share set aside for other reasons and kept (closed, the same
 *              job): history of low importance
 *   queue_days how long a never-applied posting waits in the queue before
 *              it is applied to, closed or expired
 *   ratio      gzip's ratio on the files. Made-up text says nothing here
 *              (it gave 7 to 10); real English of different authors with
 *              near-identical tailored resumes gave 3.3 to 3.9 (README files
 *              of the installed packages); 3.5 is assumed. Every file's own
 *              ratio is in archive_ledger (raw_bytes / bytes) once written
 *   resumes    the person's own uploaded files in the store
 *   texted     share of postings set aside that had their description
 *              read into the catalogue first (live 29 Nov: 4,349 texts for
 *              about 8,650 postings found in 30 days)
 */
/**
 * The files' ratio by codec (archivebench.mjs, 29 Nov 2026): gzip as
 * assumed above; brotli (quality 10, 16 MB window, archive.mjs's) was 1.23
 * times gzip on real English with no repeats (package READMEs: 4.60 against
 * 3.74), and 1.91 times on made-up months shaped like the real ones
 * (tailored resumes near copies of each other, an employer's paragraphs on
 * each of its postings, mail from a system's templates: 8.32 against 4.36).
 * Conservative is the first; expected the second, discounted.
 */
export const CODEC_RATIO = { gzip: 3.5, br_conservative: 3.5 * 1.23, br_expected: 3.5 * 1.85 };

export const ASSUME = { fixed: 60 * MB, bloat: 1.2, far: 0.45, scored: 0.15, kept_skip: 0.05, queue_days: 180, ratio: 3.5, resumes: 0.6 * MB, texted: 0.5 };

/**
 * One scenario: people, years, rates, with or without the policy. Weekly
 * steps (the policy runs weekly), each week's applications, alerts,
 * postings set aside and postings left waiting a cohort that moves tier by
 * tier as it ages and never comes back. The database's size is what its
 * files hold, the highest its live data has reached: Postgres reuses the
 * space of rows removed but does not give it back, so the policy, which
 * reads that size, never relaxes once it has tightened (VACUUM FULL would
 * give it back; it locks each table while it runs). Returns the database's
 * and the store's bytes at the end and the level then.
 */
export function simulate({ people, years, rates = RATES.measured, adaptive = true, sizes = MEASURED, assume = ASSUME }) {
  const weeks = Math.round(years * 52);
  const s = sharedShare(people);
  const r = rates;
  const excess = Math.max(0, (1 - assume.far - assume.scored - assume.kept_skip) * r.finds - r.apps);
  // Postings in review or about to be set aside, and the 45-day memories of those set aside.
  const steady = (21 * assume.scored * r.finds + assume.far * r.finds) * (sizes.row_without_text + sizes.text * (1 - s))
    + 45 * (assume.far + assume.scored) * r.finds * sizes.memory;
  const waitingRow = sizes.row_without_text + sizes.text * (1 - s);
  // Without the policy the catalogue keeps the text of every posting found and removed (far, scored out).
  const orphanPerDay = adaptive ? 0 : (assume.far + assume.scored) * r.finds * assume.texted * sizes.text * (1 - s);
  const cohorts = [];
  let store = people * assume.resumes;
  let physical = assume.fixed;
  let level = "calm";
  const file = (n, raw) => people * n * (raw / assume.ratio);
  for (let w = 0; w < weeks; w++) {
    cohorts.push({ week: w, slim: false, archived: false, alertSlim: false, alertArchived: false, skipArchived: false, queueGone: false });
    const pol = adaptive ? policyFor(physical) : null;
    level = pol?.level ?? "none";
    // No new file once the store is nine tenths full (archive_policy may_write): nothing more moves.
    const room = store < 0.9 * 1024 * MB;
    let perPerson = steady + orphanPerDay * 7 * (w + 1);
    for (const c of cohorts) {
      const age = (w - c.week) * 7 + 3.5;
      const apps = r.apps * 7;
      const alerts = r.alerts * 7;
      const skipped = assume.kept_skip * r.finds * 7;
      const waiting = excess * 7;
      if (!adaptive) {
        perPerson += apps * (age > 30 ? sizes.application.lean : sizes.application.hot);
        perPerson += alerts * (age > 30 ? sizes.alert.slim : sizes.alert.hot);
        perPerson += skipped * sizes.skipped.hot;
        if (age < assume.queue_days) perPerson += waiting * waitingRow;
        continue;
      }
      if (room && !c.archived && age >= pol.evidence_days) {
        if (!c.slim) store += file(apps, sizes.application.raw_slim);
        c.slim = c.archived = true;
        store += file(apps, sizes.application.raw_rows);
      } else if (room && !c.slim && age >= pol.slim_days) {
        c.slim = true;
        store += file(apps, sizes.application.raw_slim);
      }
      perPerson += apps * (c.archived ? sizes.application.archived : c.slim ? sizes.application.slim : sizes.application.hot);
      if (room && !c.alertArchived && age >= pol.low_days) {
        if (!c.alertSlim) store += file(alerts, sizes.alert.raw_slim);
        c.alertSlim = c.alertArchived = true;
        store += file(alerts, sizes.alert.raw_rows);
      } else if (room && !c.alertSlim && age >= pol.slim_days) {
        c.alertSlim = true;
        store += file(alerts, sizes.alert.raw_slim);
      }
      perPerson += alerts * (c.alertArchived ? sizes.alert.archived : c.alertSlim ? sizes.alert.slim : sizes.alert.hot);
      if (room && !c.skipArchived && age >= pol.low_days) {
        c.skipArchived = true;
        store += file(skipped, sizes.skipped.raw_rows);
      }
      perPerson += skipped * (c.skipArchived ? sizes.skipped.archived : sizes.skipped.hot);
      // Waiting postings leave by being applied to or closing (queue_days),
      // or, under pressure, to a file with a 45-day memory.
      if (room && !c.queueGone && pol.queue_days != null && age >= pol.queue_days && age < assume.queue_days) {
        c.queueGone = true;
        store += file(waiting, sizes.skipped.raw_rows);
      }
      if (!c.queueGone && age < assume.queue_days) perPerson += waiting * waitingRow;
      else if (c.queueGone && age < pol.queue_days + 45) perPerson += waiting * sizes.memory;
    }
    physical = Math.max(physical, assume.fixed + assume.bloat * people * perPerson);
  }
  return { db: physical, store, level, holds_target: physical < TARGET_BYTES, holds_limit: physical < LIMIT_BYTES, holds_store: store < 1024 * MB };
}

/** The projection grid: people by years, with and without the policy, for each rate. */
export function grid({ people = [5, 10, 20, 30], years = [1, 3, 5], rates = RATES, sizes = MEASURED, assume = ASSUME } = {}) {
  const out = [];
  for (const n of people) for (const y of years) {
    const row = { people: n, years: y };
    for (const [name, r] of Object.entries(rates)) {
      row[name] = { without: simulate({ people: n, years: y, rates: r, adaptive: false, sizes, assume }), with: simulate({ people: n, years: y, rates: r, adaptive: true, sizes, assume }) };
    }
    out.push(row);
  }
  return out;
}

export const mbOf = (b) => Math.round(b / MB);
