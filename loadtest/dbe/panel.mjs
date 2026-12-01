// The Companies panel read the old way and the new way, through the bench's
// counting gate (fc/dbeff, Workstream 22). The old way is the live panel's own
// queries (settings-controls.tsx, large-employer-import.tsx): a list's length,
// cut at 1,000 by the database (db-max-rows, as Supabase). The new way is
// companies.functions.ts's: one summary row, then 50 a page by name with a
// keyset cursor and an exact total on the first page. Synthetic data only.
import { afterFilter, pageOf, showingLine } from "../../src/lib/companylist.ts";

const GATE = process.env.GATE;
const sign = await (await fetch(`${GATE}/auth/v1/token?grant_type=password`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }) })).json();
const H = { apikey: "dbe-bench", Authorization: `Bearer ${sign.access_token}` };
const get = async (p, extra = {}) => {
  const r = await fetch(`${GATE}/rest/v1/${p}`, { headers: { ...H, ...extra } });
  const body = await r.json();
  return { body, range: r.headers.get("content-range") };
};
const total = (range) => Number(String(range ?? "").split("/")[1]) || null;

const old = {
  companies: (await get("companies?select=*&order=name")).body.length,
  failed: (await get("company_candidates?select=id,name,note&status=eq.failed&order=name")).body.length,
};
const [summary] = (await get("panel_summary?select=body,as_of")).body;
const cols = "id,name,ats,token,enabled,last_pulled,job_count,careers_url,last_error,site,pod";
const p1 = await get(`companies?select=${cols}&order=name.asc,id.asc&limit=51`, { Prefer: "count=exact" });
const page1 = pageOf(p1.body);
const p2 = await get(`companies?select=${cols}&or=(${encodeURIComponent(afterFilter(page1.next))})&order=name.asc,id.asc&limit=51`);
const page2 = pageOf(p2.body);
const f1 = await get("company_candidates?select=id,name,status,note,ats,checked_at&status=eq.failed&order=name.asc,id.asc&limit=51", { Prefer: "count=exact" });
const fpage = pageOf(f1.body);
// Walk the whole failed list by cursor: every row once, none twice, in name order.
const seen = new Set();
let cur = null, pages = 0, order = true, prev = "";
for (;;) {
  const r = await get(`company_candidates?select=id,name&status=eq.failed${cur ? `&or=(${encodeURIComponent(afterFilter(cur))})` : ""}&order=name.asc,id.asc&limit=51`);
  const pg = pageOf(r.body);
  for (const x of pg.rows) { if (seen.has(x.id)) order = false; seen.add(x.id); if (`${x.name}\u0000${x.id}` < prev) order = false; prev = `${x.name}\u0000${x.id}`; }
  pages++;
  if (!pg.next) break;
  cur = pg.next;
}
console.log(JSON.stringify({
  old: { title: `companies (${old.companies})`, failedHeader: `Failed employers (${old.failed})` },
  new: {
    title: `companies (${summary?.body?.mine?.employer_records})`,
    mine: summary?.body?.mine,
    candidates: summary?.body?.catalogue?.candidates,
    failedByClass: { stored: summary?.body?.catalogue?.failed_by_class?.stored, estimated: summary?.body?.catalogue?.failed_by_class?.estimated, unclassified: summary?.body?.catalogue?.failed_by_class?.unclassified },
    companiesPage1: showingLine(1, page1.rows.length, total(p1.range)),
    companiesPage2: showingLine(51, page2.rows.length, total(p1.range)),
    page2StartsAfterPage1: page2.rows[0] && page1.rows.every((r) => r.id !== page2.rows[0].id),
    failedPage1: showingLine(1, fpage.rows.length, total(f1.range)),
    failedWalk: { rows: seen.size, pages, inOrderNoRepeats: order },
  },
}, null, 1));
