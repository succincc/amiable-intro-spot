// Eligible Roles benchmark (docs/genesis/roles.md), on fictional people only
// (fixtures.mjs). Per person: catalog size, the level read, the floor used,
// credential violations (a recommended role needing a credential the resume
// does not show: must be 0), floor violations (a recommended role typically
// paying below their minimum, or an entry role offered to a lead without a
// minimum: must be 0), the fixture's must-include titles missed and its
// must-exclude titles offered (both must be 0).
//
//   node loadtest/roles/bench.mjs [out.json]     (Node 22: reads the .ts as it is)
import fs from "node:fs";

const { buildCatalog } = await import("../../src/lib/eligible.ts");
const { checkCredentials, heldCredentials } = await import("../../src/lib/credgate.ts");
const { FIXTURES } = await import("./fixtures.mjs");

const NOW = new Date("2026-12-01T00:00:00Z");
const rows = [];
for (const f of FIXTURES) {
  const c = buildCatalog(f, NOW);
  const held = heldCredentials(f.resume, f.profile?.education_level);
  const titles = c.roles.map((r) => r.title);
  const credential = c.roles.filter((r) => !checkCredentials(r.title, held).meets).map((r) => r.title);
  const floor = c.roles
    .filter((r) => (c.minPay !== null && r.pay && r.pay.hi < c.minPay) || (c.minPay === null && c.level === "lead" && r.level === "entry"))
    .map((r) => r.title);
  rows.push({
    person: f.key,
    level: c.level,
    years: c.years,
    floor: c.floor,
    minPay: c.minPay,
    catalog: titles.length,
    withheld: c.withheld.length,
    credentialViolations: credential,
    floorViolations: floor,
    missed: f.mustInclude.filter((t) => !titles.includes(t)),
    wrongly: f.mustExclude.filter((t) => titles.includes(t)),
    evidenceless: c.roles.filter((r) => !r.evidence.length || !r.reason).map((r) => r.title),
  });
}
const sum = (k) => rows.reduce((n, r) => n + (Array.isArray(r[k]) ? r[k].length : r[k]), 0);
const totals = {
  people: rows.length,
  catalogMin: Math.min(...rows.map((r) => r.catalog)),
  catalogMax: Math.max(...rows.map((r) => r.catalog)),
  credentialViolations: sum("credentialViolations"),
  floorViolations: sum("floorViolations"),
  missed: sum("missed"),
  wrongly: sum("wrongly"),
  evidenceless: sum("evidenceless"),
};
for (const r of rows) {
  console.log(`${r.person.padEnd(28)} level ${r.level.padEnd(6)} floor ${r.floor.padEnd(9)} catalog ${String(r.catalog).padStart(2)}  withheld ${String(r.withheld).padStart(3)}  credential ${r.credentialViolations.length}  floor ${r.floorViolations.length}  missed ${r.missed.length}  wrongly ${r.wrongly.length}`);
}
console.log(`roles bench: ${totals.people} people, catalog ${totals.catalogMin}-${totals.catalogMax}, credential violations ${totals.credentialViolations}, floor violations ${totals.floorViolations}, missed ${totals.missed}, wrongly offered ${totals.wrongly}, without evidence ${totals.evidenceless}`);
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify({ rows, totals }, null, 2));
process.exit(totals.credentialViolations || totals.floorViolations || totals.missed || totals.wrongly || totals.evidenceless ? 1 : 0);
