// The employers on the shared list that failed, reclassified from what is
// already stored (failclass.mjs), counts only. fc/cov, the owner's
// requirement of 1 Dec ("Failed 3,763": a dead name is not a refusal).
//
//   node failaudit.mjs                 report only: reads company_candidates
//                                      (status failed), no network call to any
//                                      employer, nothing written
//   node failaudit.mjs recheck         optional, budgeted: re-checks ONLY the
//                                      dns_failure (a DNS lookup, no visit) and
//                                      temporary classes (one GET of the host's
//                                      own robots.txt, the file a site publishes
//                                      for programs: 2 at once, one per host);
//                                      written; FAILAUDIT_BUDGET (default 300)
//   FAILAUDIT_WRITE=1 node failaudit.mjs
//                                      stores the class and its evidence beside
//                                      discovery.fail (migration 20261202160000,
//                                      feature-detected; nothing without it);
//                                      statuses and notes untouched; paced
//
// The log is public: counts only; never an employer's name, domain or note.

import { guardLogs } from "./quiet.mjs";
import { failureClass, failureCounts, storedFailure, CLASSES } from "./failclass.mjs";
guardLogs();

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;

/** Paces of the optional modes: the recheck's budget and the writer's rows a second. Pure. */
export function plan(env = process.env) {
  const budget = Math.max(0, Math.min(2000, Number(env.FAILAUDIT_BUDGET ?? 300) || 0));
  const perSecond = Math.max(1, Math.min(10, Number(env.FAILAUDIT_RATE ?? 5) || 5));
  return { budget, perSecond, write: env.FAILAUDIT_WRITE === "1" };
}

/** Which rows the recheck may look at: dns or temporary only, one per host, at most `budget`. Pure. */
export function recheckPick(rows, budget) {
  const hosts = new Set();
  const out = [];
  for (const r of rows) {
    if (out.length >= budget) break;
    const c = failureClass(r);
    if (!c || !(c.cls === "dns_failure" || c.group === "temporary")) continue;
    let host;
    try { host = new URL(String(r.resolved_url || r.careers_url || "")).hostname.toLowerCase(); } catch { continue; }
    if (!host || hosts.has(host)) continue;
    hosts.add(host);
    out.push({ id: r.id, host, url: String(r.resolved_url || r.careers_url), cls: c.cls });
  }
  return out;
}

async function main() {
  if (!SUPABASE_URL || !ANON_KEY || !process.env.APPLYPILOT_EMAIL) { console.error("failaudit: SUPABASE_URL, SUPABASE_ANON_KEY and the owner's sign-in are needed"); process.exit(2); }
  const mode = process.argv[2] ?? "report";
  const cfg = plan();
  const started = Date.now();
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }) });
  if (!sign.ok) throw new Error(`sign-in ${sign.status}`);
  const ACCESS = (await sign.json()).access_token;
  const db = async (path, init = {}) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { apikey: ANON_KEY, Authorization: `Bearer ${ACCESS}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
    if (!res.ok) throw new Error(`DB ${res.status}`);
    const t = await res.text();
    return t ? JSON.parse(t) : [];
  };
  const has = async (col) => Array.isArray(await db(`company_candidates?select=${col}&limit=1`).catch(() => null));
  const [hasDiscovery, hasRootcause] = [await has("discovery"), await has("rootcause")];
  const cols = ["id", "status", "ats", "note", "careers_url", "resolved_url", ...(hasDiscovery ? ["discovery"] : []), ...(hasRootcause ? ["rootcause"] : [])].join(",");
  const rows = [];
  for (let from = 0; from < 60_000; from += 1000) {
    const page = await db(`company_candidates?status=eq.failed&select=${cols}&order=id.asc&offset=${from}&limit=1000`);
    rows.push(...page);
    if (page.length < 1000) break;
  }
  const counts = failureCounts(rows);
  console.log(`failaudit: ${rows.length} failed employer(s) read (columns: discovery ${hasDiscovery ? "present" : "absent"}, rootcause ${hasRootcause ? "present" : "absent"}); no employer contacted`);
  console.log(`by class: ${JSON.stringify(Object.fromEntries(Object.entries(counts.by_class).sort((a, b) => b[1] - a[1])))}`);
  console.log(`by group: ${JSON.stringify(counts.by_group)}`);
  console.log(`the resolver's old word against the class: ${JSON.stringify(counts.old_vs_new)}`);
  console.log(`defect items (ours): parsing_defect ${counts.by_class.parsing_defect ?? 0}, unclassified ${counts.by_class.unclassified ?? 0}`);
  const unsupported = {};
  for (const r of rows) { const c = failureClass(r); if (c?.cls === "unsupported_system") unsupported[c.evidence.system ?? "unnamed"] = (unsupported[c.evidence.system ?? "unnamed"] ?? 0) + 1; }
  console.log(`unsupported recruitment systems, named: ${JSON.stringify(Object.fromEntries(Object.entries(unsupported).sort((a, b) => b[1] - a[1]).slice(0, 25)))}`);
  console.log(`classes known: ${Object.keys(CLASSES).length}`);

  if (cfg.write) {
    if (!hasDiscovery) console.log("write: company_candidates.discovery is not in this database (migration 20261202160000); nothing written");
    else {
      let wrote = 0;
      let same = 0;
      for (const r of rows) {
        const sf = storedFailure(r);
        if (!sf) continue;
        const d = r.discovery && typeof r.discovery === "object" ? r.discovery : { v: 1 };
        if (d.fail?.cls === sf.cls && JSON.stringify(d.fail?.ev ?? {}) === JSON.stringify(sf.ev)) { same++; continue; }
        const next = { ...d, fail: { ...(d.fail ?? {}), cls: sf.cls, group: sf.group, ev: sf.ev } };
        await db(`company_candidates?id=eq.${encodeURIComponent(r.id)}&status=eq.failed`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ discovery: next }) }).then(() => wrote++).catch(() => {});
        await new Promise((ok) => setTimeout(ok, Math.ceil(1000 / cfg.perSecond)));
      }
      console.log(`write: ${wrote} employer(s) given their failure class beside discovery.fail; ${same} already had it; statuses and notes untouched`);
    }
  }

  if (mode === "recheck") {
    const pick = recheckPick(rows, cfg.budget);
    const dns = await import("node:dns");
    const out = { asked: pick.length, dns_now_resolves: 0, dns_still_gone: 0, temporary_now_answers: 0, temporary_still_failing: 0, refused_now: 0 };
    let i = 0;
    const work = async () => {
      while (i < pick.length) {
        const p = pick[i++];
        if (p.cls === "dns_failure") {
          const ok = await dns.promises.lookup(p.host).then(() => true).catch(() => false);
          out[ok ? "dns_now_resolves" : "dns_still_gone"]++;
        } else {
          const res = await fetch(`https://${p.host}/robots.txt`, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(15_000), headers: { "User-Agent": "ApplyNowBot/1.0 (reachability check)" } }).catch(() => null);
          if (!res) out.temporary_still_failing++;
          else if (res.status === 401 || res.status === 403 || res.status === 429) out.refused_now++;
          else if (res.status < 500) out.temporary_now_answers++;
          else out.temporary_still_failing++;
          await res?.body?.cancel?.().catch(() => {});
        }
        await new Promise((ok) => setTimeout(ok, 500));
      }
    };
    await Promise.all([work(), work()]);
    console.log(`recheck (budget ${cfg.budget}; DNS lookups and one robots.txt GET per host, 2 at once; nothing written): ${JSON.stringify(out)}`);
  }
  console.log(`failaudit: done in ${Math.round((Date.now() - started) / 1000)} s`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
