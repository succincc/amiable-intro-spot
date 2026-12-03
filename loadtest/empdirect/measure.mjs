// Employer-direct discovery measured on recorded inputs (world.mjs): the
// same twenty "own page, no system recognised" employers read by
// discover.mjs's own round (discoverRound: robots gate, identifying
// User-Agent, every filter, samejob), once as before (empdirect off) and
// once with empdirect.mjs on. Counts per site and by method.
//
//   node loadtest/empdirect/measure.mjs
//
// Synthetic: says what each method can read, not how often production
// pages are of each shape (that is the production slot's to show).
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export async function measure() {
  const W = await import("./world.mjs");
  const { fakeFetch } = await import("../discover/world.mjs");
  const D = await import("../../discover.mjs");
  const P = await import("../../prefilter.mjs");
  const cd = await import("../../cadence.mjs");
  const AD = await import("../../additional.mjs");
  const person = P.personFrom({ home_lat: 39.74, home_lon: -104.99, home_state: "CO" }, { titles: ["store manager", "cashier", "receptionist"], exclude_titles: ["intern"], radius_miles: 40, employment_types: ["full_time", "part_time"] });
  const one = async (on) => {
    const log = [];
    const state = {};
    const client = cd.politeClient({ perHost: 2, gapMs: 0, total: 6, fetchImpl: fakeFetch(log, W.PAGES), userAgent: D.USER_AGENT, groups: [], sleep: async () => {} });
    const gate = D.robotsGate(client, state, { now: () => W.NOW, sleep: async () => {} });
    const r = await D.discoverRound({ sites: W.SITES, feeds: [], person, gate, state, now: W.NOW, heldIndex: AD.emptyHeld(), boards: new Set(), limits: { ...D.LIMITS, empdirect: on } });
    const t = r.by.employer_site ?? {};
    const perSite = {};
    for (const s of W.SITES) {
      const ps = r.postings.filter((p) => String(p.url).includes(new URL(s.url).hostname));
      const h = r.handons.find((x) => x.id === null && x.row?.token ? false : false);
      perSite[s.key] = { qualified: ps.length, handed: null, h };
    }
    for (const h of r.handons) {
      const host = h.row ? `${h.row.ats}|${h.row.token}` : (h.note ?? "").match(/ at ([a-z0-9.-]+)/)?.[1] ?? h.how;
      perSite[`handon:${h.system}`] = { how: h.how, to: host };
    }
    return {
      sites: t.sites, direct: t.direct ?? {}, via_read: t.via_read ?? {}, via_eligible: t.via_eligible ?? {}, via_qualified: t.via_qualified ?? {},
      via_additional_eligible: t.via_additional_eligible ?? {}, apply_route: t.apply_route ?? {},
      postings_read: t.postings, eligible: t.eligible, qualified: t.qualified, additional_eligible: t.additional_eligible,
      handons: r.handons.map((h) => [h.system, h.how]).sort(), qualifiedTitles: r.postings.map((p) => [new URL(p.url).hostname.split(".")[1], p.title, p.apply_url !== p.url]).sort(),
      violations: r.run.violations, ua: log.every((a) => a.ua === D.USER_AGENT), asked: log.length,
      tansyAsked: log.filter((a) => a.url.includes("tansy-farms")).map((a) => new URL(a.url).pathname),
    };
  };
  return { before: await one(false), after: await one(true) };
}

const startedHere = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href === import.meta.url : false;
if (startedHere) {
  const m = await measure();
  console.log(JSON.stringify(m, null, 1));
}
