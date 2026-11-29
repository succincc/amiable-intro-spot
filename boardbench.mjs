// How many job board postings reach the employer's own application, before
// and after the wider reading, measured on made-up postings
// (loadtest/board-coverage.json): each with what a person's record already
// holds beside it, the route it gets today, and the route it should get.
//
//   node boardbench.mjs
//
// A measure of what the code does with each pattern, on a corpus composed
// to hold every pattern and its look-alikes. It is not a measure of how
// often each pattern occurs among real postings: boardpass.mjs counts that,
// per person, on every run ("the wider reading ... more would reach").
// Nothing real is asked: each employer's own list is answered from the
// fixture. Counts only.
import "./quiet.mjs";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { employerKey, employerForms } from "./samejob.mjs";
import { routeFor, boardOfPosting, BOARDS } from "./boardroute.mjs";
import { tenantIndex, tenantsFor, findAtTenants } from "./boardtenant.mjs";

/** A client that answers each employer's own list from the fixture, and nothing else. */
export function fixtureClient(lists) {
  const asked = [];
  return {
    asked,
    async get(url) {
      asked.push(url);
      const json = lists?.[url];
      return json === undefined ? { status: 404 } : { status: 200, json };
    },
  };
}

const tallyOf = (routes) => {
  const t = { direct: 0, pending: 0, handoff: 0, byVia: {} };
  for (const r of routes) {
    t[r.route]++;
    if (r.route === "direct") t.byVia[r.via] = (t.byVia[r.via] ?? 0) + 1;
  }
  return t;
};

/** Whether a route is the one a case says it should get: the route, how, and where to. */
export function asWanted(route, want) {
  if (route.route !== want.route) return false;
  if (want.via && route.via !== want.via) return false;
  if (want.job_id && route.job_id !== want.job_id) return false;
  if (want.url && route.url !== want.url) return false;
  return true;
}

/**
 * The measure: every case's route today (`before`), by the wider reading
 * without asking any list (`wider`), and with each employer's own list
 * asked (`widerAsked`); and every case whose route is not the one it
 * should get.
 */
export async function measure(fx) {
  const now = Date.parse(fx.now);
  const firms = [...fx.companies, ...fx.candidates];
  const known = new Set(firms.map((r) => employerKey(r.name)).filter(Boolean));
  const knownForms = new Set(firms.flatMap((r) => employerForms(r.name)));
  const tenants = [...fx.companies, ...fx.candidates.filter((r) => r.status === "ok")].filter((r) => r.ats && r.token);
  const index = tenantIndex(tenants);
  const jobs = fx.cases.map((c) => c.job);
  const before = jobs.map((j) => routeFor(j, { others: fx.others, known, now }));
  const wider = jobs.map((j) => routeFor(j, { others: fx.others, known, now, wider: true, tenants, knownForms }));
  const client = fixtureClient(fx.lists);
  // Asked only for what nothing already held reaches.
  const ask = jobs.filter((j, i) => wider[i].route !== "direct" && tenantsFor(j.company, index).length);
  const { finds, tally: lookups } = await findAtTenants(ask, index, client, { budget: 30 });
  const widerAsked = jobs.map((j) => routeFor(j, { others: fx.others, known, now, wider: true, tenants, knownForms, finds }));
  const wrongBefore = fx.cases.filter((c, i) => before[i].route !== c.plain).map((c) => c.job.id);
  const wrong = fx.cases.filter((c, i) => !asWanted(widerAsked[i], c.want)).map((c) => c.job.id);
  // A direct route where the case says the person's list: the one mistake that would matter.
  const falseDirect = fx.cases.filter((c, i) => c.want.route !== "direct" && widerAsked[i].route === "direct").map((c) => c.job.id);
  const perBoard = {};
  for (const b of BOARDS) perBoard[b] = { found: 0, before: 0, after: 0 };
  jobs.forEach((j, i) => {
    const b = perBoard[boardOfPosting(j)];
    b.found++;
    if (before[i].route === "direct") b.before++;
    if (widerAsked[i].route === "direct") b.after++;
  });
  return { cases: jobs.length, before: tallyOf(before), wider: tallyOf(wider), widerAsked: tallyOf(widerAsked), lookups, asked: client.asked.length, wrongBefore, wrong, falseDirect, perBoard };
}

const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : "-");

async function main() {
  const fx = JSON.parse(fs.readFileSync(new URL("./loadtest/board-coverage.json", import.meta.url), "utf8"));
  const m = await measure(fx);
  console.log(`board postings on fixtures (made up; every pattern and its look-alikes, not how often each occurs): ${m.cases}`);
  console.log(`  reaching the employer's own application today: ${m.before.direct} (${pct(m.before.direct, m.cases)}) ${JSON.stringify(m.before.byVia)}; waiting ${m.before.pending}; the person's list ${m.before.handoff}`);
  console.log(`  by the wider reading, no list asked: ${m.wider.direct} (${pct(m.wider.direct, m.cases)}) ${JSON.stringify(m.wider.byVia)}; waiting ${m.wider.pending}; the person's list ${m.wider.handoff}`);
  console.log(`  by the wider reading, each employer's own list asked: ${m.widerAsked.direct} (${pct(m.widerAsked.direct, m.cases)}) ${JSON.stringify(m.widerAsked.byVia)}; waiting ${m.widerAsked.pending}; the person's list ${m.widerAsked.handoff}`);
  console.log(`  lists asked: ${m.lookups.requests} request(s) for ${m.lookups.withTenant} posting(s) whose employer's system is on record; the same role found ${m.lookups.found}, not listed ${m.lookups.notListed}, listed but not one job that could be told ${m.lookups.twoJobs}, no answer ${m.lookups.failed}`);
  console.log(`  by board (found, reaching the employer today, by the wider reading): ${JSON.stringify(Object.fromEntries(Object.entries(m.perBoard).map(([b, c]) => [b, [c.found, c.before, c.after]])))}`);
  console.log(`  routes that are not the one the case should get: today ${m.wrongBefore.length}, wider ${m.wrong.length}; sent to an application that is not the employer's own: ${m.falseDirect.length}`);
  process.exit(m.wrong.length || m.wrongBefore.length || m.falseDirect.length ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
