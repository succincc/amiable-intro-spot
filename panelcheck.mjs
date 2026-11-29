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
  "onboarding review card (29 Nov 14:37 UTC)": "Review what we send for you",
  "review card, assumed facts group": "Assumed on your behalf: please confirm",
  "inbox: reply held back, shown to the person": "Not sent automatically:",
  "inbox: a send that may have gone, no one-click resend": "may already have been sent; check your Gmail Sent folder",
  // ApplyNow 2.0 (29 Nov 21:03 UTC): the journey home, the Advanced page, the Apply-yourself list.
  "2.0: Advanced page": "Technical controls and diagnostics. Autopilot runs without any of these",
  "2.0: the journey home's hand-off": "Pass the check yourself on the employer's site; we never get round it.",
  "2.0: the Apply-yourself list": "Apply yourself (job boards)",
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

// The extension people download from the site: its version, read from the
// zip's manifest (the zip is stored uncompressed or deflated; the manifest
// is small, so the version is found in the inflated entry).
{
  const { inflateRawSync } = await import("node:zlib");
  const res = await fetch(`${BASE}/applypilot-extension.zip`, { headers: { "User-Agent": "panelcheck" } });
  if (!res.ok) console.log(`extension download: ${res.status}`);
  else {
    const buf = Buffer.from(await res.arrayBuffer());
    let version = null;
    for (let i = 0; i + 30 < buf.length && !version; i++) {
      if (buf.readUInt32LE(i) !== 0x04034b50) continue;
      const method = buf.readUInt16LE(i + 8), size = buf.readUInt32LE(i + 18), nameLen = buf.readUInt16LE(i + 26), extra = buf.readUInt16LE(i + 28);
      const name = buf.subarray(i + 30, i + 30 + nameLen).toString();
      if (name !== "manifest.json") continue;
      const body = buf.subarray(i + 30 + nameLen + extra, i + 30 + nameLen + extra + size);
      const text = (method === 8 ? inflateRawSync(body) : body).toString();
      version = JSON.parse(text).version ?? null;
    }
    console.log(`extension download: ${buf.length} bytes, version ${version ?? "not found"}`);
  }
}

// The release marker (release.mjs): which sources the live build was made
// from, against main's own marker. Fetched fresh, past any cache. Main's is
// read from GitHub's raw files for this repository; on a runner checked out
// at main its sources are fingerprinted too, so a marker main has not yet
// been stamped with is told apart from a panel left unpublished.
{
  const { compareMarkers, fingerprint, panelSources } = await import("./release.mjs");
  const json = async (url) => {
    try {
      const res = await fetch(url, { headers: { "User-Agent": "panelcheck", "Cache-Control": "no-cache" } });
      if (!res.ok) return null;
      const m = JSON.parse(await res.text());
      return typeof m?.source === "string" && /^[0-9a-f]{64}$/.test(m.source) ? m : null;
    } catch {
      return null;
    }
  };
  let repo = process.env.GITHUB_REPOSITORY ?? "";
  if (!repo) {
    try {
      const { execFileSync } = await import("node:child_process");
      const origin = execFileSync("git", ["remote", "get-url", "origin"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
      repo = (origin.match(/github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?$/) ?? [])[1] ?? "";
    } catch {
      repo = "";
    }
  }
  const live = await json(`${BASE}/version.json?t=${Date.now()}`);
  const main = repo ? await json(`https://raw.githubusercontent.com/${repo}/main/public/version.json?t=${Date.now()}`) : null;
  const atMain = process.env.GITHUB_REF === "refs/heads/main";
  const mainSource = atMain ? fingerprint(panelSources()) : null;
  const c = compareMarkers({ live, main, mainSource });
  console.log(`release marker: live ${live ? live.release : "none"}; main ${main ? main.release : "none"}${atMain ? `; main's sources ${mainSource === main?.source ? "match its marker" : "are newer than its marker"}` : ""}; ${c.state}`);
}
