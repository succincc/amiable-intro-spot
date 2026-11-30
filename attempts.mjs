// What became of the postings each hiring system was tried on, the last
// 7 days (ATTEMPTS_DAYS): sent, or set out and why, by the shape of the
// reason the record gives. For finding a portal that is tried and sends
// nothing (Greenhouse, 29 Nov: 45 tried, 0 sent).
//
//   node forusers.mjs attempts.mjs
//
// Reads only. Prints counts and reason shapes (quoted words, numbers and
// addresses taken out, the employer's name hidden), never a name, title,
// address or answer.
import { hideNames } from "./quiet.mjs";
import { stopItems } from "./formkit.mjs";
import { whoSent } from "./reporting.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const DAYS = Number(process.env.ATTEMPTS_DAYS || 7);

/** A reason without what it says about anyone: its words' shape only. */
export function reasonShape(text) {
  return String(text ?? "")
    // Any capitalised word after the first (a place, an employer, a person).
    .replace(/(?<=\S\s+)\b[A-Z][\w.-]*/g, "<name>")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, "<link>")
    .replace(/"[^"]*"|“[^”]*”|'[^']{3,}'/g, "<…>")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "<address>")
    .replace(/\d+/g, "N")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

/**
 * "N tried, M sent" for one hiring system, M being what ApplyNow sent. A
 * posting the engine tried and the person then applied to themselves, or one
 * found already with the employer, is said apart and is not one of its sends
 * (reporting.mjs sentBy).
 */
export function triedLine(list) {
  const c = whoSent((list ?? []).filter((r) => r.applied_at));
  const apart = [
    c.assisted ? `${c.assisted} of them with the person at a human check` : "",
    c.person ? `${c.person} more applied by the person themselves` : "",
    c.found ? `${c.found} found already with the employer` : "",
  ].filter(Boolean);
  return `${(list ?? []).length} tried, ${c.applynow + c.assisted} sent${apart.length ? ` (${apart.join("; ")})` : ""}`;
}

if (process.env.ATTEMPTS_IMPORT_ONLY !== "1") {
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }),
  });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const since = encodeURIComponent(new Date(Date.now() - DAYS * 86_400_000).toISOString());
  const rows = [];
  for (let from = 0; from < 20000; from += 1000) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/jobs?attempts=gt.0&updated_at=gte.${since}&select=company,ats,status,help_reason,last_error,applied_at,apply_mode&order=id.asc&offset=${from}&limit=1000`, { headers });
    if (!res.ok) break;
    const page = await res.json();
    rows.push(...page);
    if (page.length < 1000) break;
  }
  hideNames(rows.map((r) => r.company).filter(Boolean));
  console.log(`attempts, ${DAYS} days: ${rows.length} posting(s) tried and touched in the window`);
  const byAts = new Map();
  for (const r of rows) {
    const k = r.ats ?? "none";
    if (!byAts.has(k)) byAts.set(k, []);
    byAts.get(k).push(r);
  }
  for (const [ats, list] of [...byAts].sort((a, b) => b[1].length - a[1].length)) {
    const status = {};
    for (const r of list) status[`${r.status}${r.help_reason ? `/${r.help_reason}` : ""}`] = (status[`${r.status}${r.help_reason ? `/${r.help_reason}` : ""}`] ?? 0) + 1;
    console.log(`  ${ats}: ${triedLine(list)}; ${JSON.stringify(status)}`);
    const why = {};
    for (const r of list.filter((x) => !x.applied_at && x.last_error)) {
      const s = reasonShape(r.last_error);
      why[s] = (why[s] ?? 0) + 1;
    }
    for (const [s, n] of Object.entries(why).sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`    ${n} x ${s}`);
    // What the stops name, item by item, by kind only (formkit.mjs): which
    // items a form was left with, which a screen was refused over, and
    // what a page offered to press, without a word of any of them.
    const kinds = { "still empty": {}, "refused over": {}, "no answer on file": {}, "page offered": {} };
    for (const r of list.filter((x) => !x.applied_at && x.last_error)) {
      const e = String(r.last_error);
      const which = /no answer on file/.test(e) ? "no answer on file" : /still empty/.test(e) ? "still empty" : /refused to move past/.test(e) ? "refused over" : /the page offered/i.test(e) ? "page offered" : null;
      if (!which) continue;
      for (const k of which === "page offered" ? [] : stopItems(e)) kinds[which][k] = (kinds[which][k] ?? 0) + 1;
      if (which === "page offered") {
        const m = e.match(/the page offered:\s*(.*?);\s*(\d+) box/i);
        const shape = m ? `${m[1].split("|").length} button(s), ${m[2]} box(es)` : "unread";
        kinds[which][shape] = (kinds[which][shape] ?? 0) + 1;
      }
    }
    // Held as "nothing confirmed it": what the page showed at that moment,
    // from the note's own fixed phrases, so a portal whose confirmations
    // are not being read can be told from one whose submissions were refused.
    {
      const held = {};
      for (const r of list.filter((x) => !x.applied_at && /nothing confirmed it/.test(String(x.last_error ?? "")))) {
        const e = String(r.last_error);
        const k = [
          /form is gone/.test(e) ? "form gone" : /still on screen/.test(e) ? "form still there" : "form ?",
          /page navigated/.test(e) ? "navigated" : /did not navigate/.test(e) ? "stayed" : "?",
          /check passes/.test(e) ? "its check passes" : /check fails/.test(e) ? "its check fails" : "check ?",
          /says something is required/.test(e) ? "says required" : "",
          /shows an error/.test(e) ? "an error" : "",
          /asks for a code/.test(e) ? "asks for a code" : "",
          // What left the browser after the press (apply.mjs, leftafter.mjs).
          /Nothing that could carry it left the browser/.test(e) ? "nothing left the browser" : /request\(s\) left the browser/.test(e) ? "requests left the browser" : "",
        ].filter(Boolean).join(", ");
        held[k] = (held[k] ?? 0) + 1;
      }
      if (Object.keys(held).length) console.log(`    held, nothing confirmed it, as the page stood: ${JSON.stringify(held)}`);
    }
    for (const [which, by] of Object.entries(kinds)) {
      if (Object.keys(by).length) console.log(`    items ${which}, by kind: ${JSON.stringify(Object.fromEntries(Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 12)))}`);
    }
  }
}
