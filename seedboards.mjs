/**
 * Seed boards: employers' job boards on hiring systems the readers here
 * already read, from a published, MIT-licensed list (data/seedboards.json,
 * notices in data/seedboards-NOTICE.txt: nturl/openapply's data/boards.json,
 * itself checked from Feashliaa/job-board-aggregator's slugs against each
 * system's public API on 2026-10-12). The owner adopted it on 3 Dec 2026
 * (docs/PLATFORMS-2026-12-03.md).
 *
 * Each run (feeds.mjs, the owner's round only):
 *   1. counts, by system, the list's boards already in the owner's
 *      `companies` (switched on or off) and the ones that are new, and
 *      prints it (report only: nothing written);
 *   2. where the run saves and the switch is on (SEED_BOARDS, default on;
 *      "false" off), adds at most SEED_BOARDS_CAP (200) new boards, those
 *      with the most openings when checked first, as `companies` rows. The
 *      owner's boards are copied to every member's list by
 *      catalogue_sync, and quick.mjs (Workday, Greenhouse, Lever, Ashby),
 *      smartrecruiters.mjs and the sweep (Workable) read them as any other
 *      board: every filter (title, exclusions, place, radius, age, type,
 *      pay at application) and samejob apply unchanged.
 *
 * Only systems a reader here takes from `companies`; Recruitee (read from
 * the shared list's notes, not from boards) is left out. A board the owner
 * switched off is never added again. Nothing printed names an employer.
 *
 * Every row it adds carries the mark MARK at the end of its careers_url
 * (an address fragment: never sent to a site), and catalogue_sync copies
 * it with the row to every member. To undo: SEED_BOARDS=false, then delete
 * the `companies` rows whose careers_url ends with MARK, in every list
 * (docs/PLATFORMS-2026-12-03.md). A seeded board the owner deletes is
 * added again by the next saving run: switch it off instead.
 */
import fs from "node:fs";
import { memberActAs } from "./enginecreds.mjs";

export const SUPPORTED = ["workday", "greenhouse", "lever", "ashby", "smartrecruiters", "workable"];
export const CORE_COMPANIES_ATS = new Set(SUPPORTED);
export const ALL_SUPPORTED = [
  ...SUPPORTED,
  "bamboohr", "paylocity", "icims", "adp", "ukg", "dayforce", "taleo",
  "avature", "brassring", "cornerstone", "rippling", "breezy", "personio",
  "jazzhr", "jobvite", "recruitee", "pinpoint", "teamtailor", "eightfold",
];
export const CAP = 200;
/** quick.mjs reads new boards back over the freshness window only up to this many at once (BACKFILL_MAX). */
export const MAX_CAP = 400;
export const MARK = "#seed:openapply";

/** The seed list: [{ ats, token, pod, site, name, jobs }]. */
export function loadSeed(file = new URL("./data/seedboards.json", import.meta.url)) {
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  return (raw.boards ?? []).map(([ats, token, pod, site, name, jobs]) => ({ ats, token, pod: pod ?? null, site: site ?? null, name, jobs: Number(jobs) || 0 }));
}

/** One board's identity, as companies' unique rule has it (system, board, Workday site), letter case aside. */
export const boardId = (b) => `${String(b.ats ?? "").toLowerCase()}|${String(b.token ?? "").toLowerCase()}|${String(b.site ?? "").toLowerCase()}`;

/** The board's own address, as a person would paste it. */
export function boardUrl(b) {
  const t = encodeURIComponent(b.token);
  switch (b.ats) {
    case "greenhouse": return `https://boards.greenhouse.io/${t}`;
    case "lever": return `https://jobs.lever.co/${t}`;
    case "ashby": return `https://jobs.ashbyhq.com/${t}`;
    case "smartrecruiters": return `https://jobs.smartrecruiters.com/${t}`;
    case "workable": return `https://apply.workable.com/${t}/`;
    case "workday": return `https://${b.token}.${b.pod}.myworkdayjobs.com/${b.site}`;
    case "bamboohr": return `https://${t}.bamboohr.com/careers`;
    case "paylocity": return `https://recruiting.paylocity.com/Recruiting/Jobs/All/${t}`;
    case "rippling": return `https://ats.rippling.com/${t}/jobs`;
    case "breezy": return `https://${t}.breezy.hr/`;
    case "personio": return `https://${t}.jobs.personio.${b.pod || "com"}/`;
    case "jazzhr": return `https://${t}.applytojob.com/apply`;
    case "jobvite": return `https://jobs.jobvite.com/${t}`;
    case "recruitee": return `https://${t}.recruitee.com/`;
    case "pinpoint": return `https://${t}.pinpointhq.com/`;
    case "teamtailor": return `https://${t}.teamtailor.com/jobs`;
    case "eightfold": return `https://${t}.eightfold.ai/careers`;
    case "icims": return `https://${b.pod || `careers-${b.token}.icims.com`}/jobs/search`;
    case "adp": return `https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=${t}${b.site ? `&ccId=${encodeURIComponent(b.site)}` : ""}`;
    case "ukg": return `https://${b.pod || "recruiting.ultipro.com"}/${t}/JobBoard/${encodeURIComponent(b.site || "")}`;
    case "dayforce": return `https://jobs.dayforcehcm.com/${t}/${encodeURIComponent(b.site || "CANDIDATEPORTAL")}`;
    case "taleo": return `https://${b.pod || "taleo.net"}${b.token.startsWith("/") ? b.token : `/${b.token}`}`;
    case "avature": return `https://${b.pod || `${b.token}.avature.net`}/careers`;
    case "cornerstone": return `https://${b.pod || `${b.token}.csod.com`}/ux/ats/careersite/1/home`;
    case "brassring": return `https://sjobs.brassring.com/TGnewUI/Search/Home/Home?partnerid=${t}&siteid=${encodeURIComponent(b.site || "")}`;
    default: return null;
  }
}

/**
 * What a run would do: per system, listed / already known / new, and the
 * new boards to add (most openings first, at most `cap`).
 *   seed   loadSeed()
 *   known  the owner's companies rows { ats, token, site } (on and off)
 */
export function seedPlan(seed, known, { cap = CAP, supported = ALL_SUPPORTED, knownCandidateUrls = [] } = {}) {
  const have = new Set(known.map(boardId));
  const haveUrls = new Set(knownCandidateUrls.map((u) => String(u ?? "").replace(/#.*$/, "").replace(/\/+$/, "").toLowerCase()));
  const by = {};
  const fresh = [];
  const once = new Set();
  for (const b of seed) {
    if (!supported.includes(b.ats)) continue;
    if (b.ats === "workday" && !(b.pod && b.site)) continue;
    const url = boardUrl(b);
    if (!url) continue;
    // The list itself names a few boards twice (letter case): once only.
    if (once.has(boardId(b))) continue;
    once.add(boardId(b));
    const s = (by[b.ats] ??= { listed: 0, known: 0, new: 0 });
    s.listed++;
    const normUrl = url.replace(/\/+$/, "").toLowerCase();
    if (have.has(boardId(b)) || haveUrls.has(normUrl)) { s.known++; continue; }
    s.new++;
    fresh.push(b);
  }
  fresh.sort((a, b) => b.jobs - a.jobs);
  const add = fresh.slice(0, Math.max(0, cap));
  const addCompanies = add.filter((b) => CORE_COMPANIES_ATS.has(b.ats));
  const addCandidates = add.filter((b) => !CORE_COMPANIES_ATS.has(b.ats));
  return { by, newTotal: fresh.length, add, addCompanies, addCandidates };
}

/** A companies row for one seed board. */
export const rowOf = (b) => ({ ats: b.ats, token: b.token, pod: b.pod, site: b.site, name: String(b.name ?? b.token).slice(0, 120), enabled: true, careers_url: `${boardUrl(b)}${MARK}`, last_error: null });

/** A company_candidates row for extended ATS platforms in ALL_SUPPORTED beyond the 6 core tables. */
export const candidateRowOf = (b) => ({
  name: String(b.name ?? b.token).slice(0, 120),
  careers_url: `${boardUrl(b)}${MARK}`,
  status: "pending",
  note: `seed:${b.ats}`,
});

/**
 * The run's part: counts always; rows added only when `apply` and the
 * switch is on, in the owner's round. `db(path, init)` is the run's
 * database helper; `allRows(db, path, max)` pages.mjs's.
 * Answers { by, newTotal, added, addedCompanies, addedCandidates, failed, mode }.
 */
export async function seedBoards({ db, allRows, apply, env = process.env, owner = !memberActAs(env), log = console.log, seed = null, now = Date.now() }) {
  const off = String(env.SEED_BOARDS ?? "").toLowerCase() === "false";
  if (!owner) return { mode: "not the owner's round" };
  const list = seed ?? loadSeed();
  const known = await allRows(db, "companies?select=ats,token,site", 50000).catch(() => null);
  if (!known) { log("seed boards: the owner's boards could not be read; nothing compared or added."); return { mode: "unreadable" }; }
  const knownCands = await allRows(db, "company_candidates?select=careers_url", 50000).catch(() => []);
  const knownCandidateUrls = Array.isArray(knownCands) ? knownCands.map((r) => r?.careers_url).filter(Boolean) : [];
  // An unset repository variable arrives as "": the default then.
  const asked = Number(env.SEED_BOARDS_CAP);
  const cap = String(env.SEED_BOARDS_CAP ?? "").trim() !== "" && Number.isFinite(asked) ? Math.max(0, Math.min(MAX_CAP, Math.floor(asked))) : CAP;
  const plan = seedPlan(list, known, { cap, supported: ALL_SUPPORTED, knownCandidateUrls });
  const mode = off ? "off" : !apply ? "report" : "save";
  let added = 0;
  let addedCompanies = 0;
  let addedCandidates = 0;
  let failed = 0;
  let stopped = null;
  if (mode === "save" && plan.add.length) {
    const companyRows = plan.addCompanies.map(rowOf);
    for (let i = 0; i < companyRows.length; i += 50) {
      const part = companyRows.slice(i, i + 50);
      try {
        await db("companies", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(part) });
        added += part.length;
        addedCompanies += part.length;
      } catch (e) {
        // A board added meanwhile refuses the whole batch (409, the unique
        // rule): each is then tried alone, and one refused is only that one.
        // Any other refusal stops the run's additions, said as it is.
        if (!/DB 409/.test(String(e?.message ?? e))) { stopped = String(e?.message ?? e).slice(0, 40); break; }
        for (const r of part) {
          try { await db("companies", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify([r]) }); added++; addedCompanies++; } catch { failed++; }
        }
      }
    }
    if (!stopped && plan.addCandidates.length) {
      const candRows = plan.addCandidates.map(candidateRowOf);
      for (let i = 0; i < candRows.length; i += 50) {
        const part = candRows.slice(i, i + 50);
        try {
          await db("company_candidates?on_conflict=user_id,careers_url", {
            method: "POST",
            headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
            body: JSON.stringify(part),
          });
          added += part.length;
          addedCandidates += part.length;
        } catch (e) {
          if (!/DB 409/.test(String(e?.message ?? e))) { stopped = String(e?.message ?? e).slice(0, 40); break; }
          for (const r of part) {
            try {
              await db("company_candidates?on_conflict=user_id,careers_url", {
                method: "POST",
                headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
                body: JSON.stringify([r]),
              });
              added++;
              addedCandidates++;
            } catch { failed++; }
          }
        }
      }
    }
  }
  log(`seed boards (openapply list, MIT): by system ${JSON.stringify(plan.by)}; new ${plan.newTotal}; ${mode === "save" ? `added ${added} (cap ${cap})${failed ? `, refused ${failed}` : ""}${stopped ? `; stopped: ${stopped}` : ""} at ${new Date(now).toISOString()}` : mode === "off" ? `switched off (SEED_BOARDS=false): would add ${plan.add.length}` : `report only: would add ${plan.add.length} (cap ${cap})`}`);
  return { by: plan.by, newTotal: plan.newTotal, added, addedCompanies, addedCandidates, failed, mode };
}
