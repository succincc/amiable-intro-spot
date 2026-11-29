// The published panel, as anyone can fetch it: whether the build live at
// ApplyNow.lol carries what was last published, and which zod is in it.
//
//   node panelcheck.mjs [https://applynow.lol]
//
// Reads the public page and the scripts it loads (and the scripts those
// import, one level), nothing signed in. Prints counts and yes/no only.
//
// zod 3 and zod 4 leave different names in a bundle even when minified:
// zod 3's schema kinds are strings ("ZodEffects", "ZodFirstPartyTypeKind"),
// zod 4's core carries "_zod" and "$ZodType". A bundle with no zod at all
// shows neither, which is also an answer (it then lives only on the server,
// or nowhere).
import "./quiet.mjs";

const BASE = (process.argv[2] ?? "https://applynow.lol").replace(/\/$/, "");
// One wording from each recent publish, oldest first: which of them the live
// build carries says how far the published site has come.
const MARKS = {
  "account recovery setting (28 Nov 19:59 UTC)": "Could not save account recovery permission.",
  "employment types (28 Nov 23:21 UTC)": "Contract-to-hire",
  "questionnaire card (29 Nov 05:46 UTC)": "Questions holding up applications",
  "questionnaire card, sensitive note": "Only you can answer this. Leaving it blank is fine.",
};
const ZOD3 = [/ZodFirstPartyTypeKind/, /"ZodEffects"/, /ZodEffects/];
const ZOD4 = [/\$ZodType/, /\b_zod\b/, /zod_globalConfig|__zod_globalRegistry/];

async function get(url) {
  const res = await fetch(url, { redirect: "follow", headers: { "User-Agent": "panelcheck" } });
  return { status: res.status, text: res.ok ? await res.text() : "" };
}

const page = await get(`${BASE}/`);
console.log(`panel: page ${page.status}, ${page.text.length} bytes`);
const seen = new Set();
const scripts = [];
const add = (src, from) => {
  try {
    const u = new URL(src, from).href;
    if (u.startsWith(BASE) && u.endsWith(".js") && !seen.has(u)) { seen.add(u); scripts.push(u); }
  } catch { /* not a URL */ }
};
for (const m of page.text.matchAll(/(?:src|href)="([^"]+\.js)"/g)) add(m[1], `${BASE}/`);
const bodies = [];
for (let i = 0; i < scripts.length && i < 400; i++) {
  const s = await get(scripts[i]);
  bodies.push(s.text);
  // One level of the scripts a script imports (the router's chunks).
  for (const m of s.text.matchAll(/["'`](\.{0,2}\/?(?:assets\/)?[\w./-]+\.js)["'`]/g)) add(m[1], scripts[i]);
}
const all = bodies.join("\n");
console.log(`panel: ${scripts.length} script(s), ${all.length} bytes; main script ${scripts.some((u) => /\/index-[\w-]+\.js$/.test(u)) ? "reached" : "not reached"}`);
for (const [k, v] of Object.entries(MARKS)) console.log(`panel: ${k} ${all.includes(v) ? "present" : "absent"}`);
const z3 = ZOD3.filter((r) => r.test(all)).length;
const z4 = ZOD4.filter((r) => r.test(all)).length;
console.log(`panel: zod 3 markers ${z3} of ${ZOD3.length}; zod 4 markers ${z4} of ${ZOD4.length}; ${z3 ? "zod 3 is in the published bundle" : z4 ? "zod 4 only" : "no zod in the published client bundle"}`);
