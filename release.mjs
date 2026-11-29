// The panel's release marker: which sources a published build was made from.
//
// Lovable builds the panel from this repository's main branch and publishes
// it when the owner says so. Nothing on the site said which commit that
// was, so "is the change live?" was answered by looking for a sentence the
// change had added (panelcheck.mjs's MARKS). This writes a marker into the
// build itself: public/version.json, served at /version.json, holding a
// fingerprint of every file the panel is built from.
//
//   node release.mjs stamp   write public/version.json when the panel's
//                            sources differ from what it says (the release
//                            workflow does this on every push to main)
//   node release.mjs check   exit 1 when public/version.json does not match
//                            the sources here
//   node release.mjs show    the marker and the fingerprint of the sources
//
// panelcheck.mjs compares the live /version.json with main's: the same
// fingerprint means the published panel was built from main's sources.
//
// The fingerprint is a SHA-256 over each panel source's path and bytes, in
// path order. The panel's sources: everything under src/ and public/ but
// tests, notes and the marker itself, and the files the build reads at the
// top (package.json, the lockfiles, vite and TypeScript settings).
import "./quiet.mjs";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const MARKER = "public/version.json";
const TOP = new Set(["package.json", "bun.lock", "bunfig.toml", "package-lock.json", "vite.config.ts", "tsconfig.json", "components.json", "index.html"]);

/** Whether a repository path is one the panel's build reads. */
export function isPanelSource(p) {
  const f = String(p).replace(/\\/g, "/");
  if (f === MARKER) return false;
  if (TOP.has(f)) return true;
  if (!/^(src|public)\//.test(f)) return false;
  if (/\.(test|spec|e2e\.test)\.[cm]?[jt]sx?$/.test(f)) return false;
  if (/\.md$/i.test(f)) return false;
  return true;
}

/** The fingerprint of a set of files: [{ path, bytes }] in any order. */
export function fingerprint(files) {
  const h = crypto.createHash("sha256");
  for (const f of [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    const bytes = Buffer.isBuffer(f.bytes) ? f.bytes : Buffer.from(String(f.bytes));
    h.update(`${f.path}\0${bytes.length}\0`);
    h.update(bytes);
    h.update("\0");
  }
  return h.digest("hex");
}

/** The marker for a fingerprint. `release` is the day it was stamped and the fingerprint's first twelve. */
export function markerFor(source, files, now = new Date()) {
  return { release: `${now.toISOString().slice(0, 10)}-${source.slice(0, 12)}`, source, files, stamped_at: now.toISOString() };
}

/** The panel's sources in this checkout: the files git tracks, or every file where there is no git. */
export function panelSources(root = ROOT) {
  let paths;
  try {
    paths = execFileSync("git", ["ls-files", "-z", "--", "src", "public", ...TOP], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
      .split("\0")
      .filter(Boolean);
  } catch {
    const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    paths = [...["src", "public"].filter((d) => fs.existsSync(path.join(root, d))).flatMap(walk), ...[...TOP].filter((f) => fs.existsSync(path.join(root, f)))];
  }
  return paths
    .map((p) => p.replace(/\\/g, "/"))
    .filter(isPanelSource)
    .filter((p) => fs.existsSync(path.join(root, p)))
    .map((p) => ({ path: p, bytes: fs.readFileSync(path.join(root, p)) }));
}

/** The marker on disk, or null. */
export function readMarker(root = ROOT) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, MARKER), "utf8"));
  } catch {
    return null;
  }
}

/**
 * The live panel against main. Each side is a marker or null (not
 * readable). "published": the live build was made from main's sources;
 * "behind": main has moved on since the build that is live (or the live
 * build predates markers); "main not stamped": main's sources are newer than
 * its own marker, so the comparison waits for the release workflow.
 */
export function compareMarkers({ live, main, mainSource = null }) {
  if (!main) return { state: "main has no marker yet (or it could not be read)", published: null };
  if (mainSource && main.source !== mainSource) return { state: "main not stamped", published: null };
  if (!live) return { state: "behind: the live panel has no marker", published: false };
  if (live.source === main.source) return { state: "published", published: true };
  const older = String(live.stamped_at ?? "") < String(main.stamped_at ?? "");
  return { state: older ? "behind: an older build is live" : "differs: the live build is not main's", published: false };
}

function run(cmd) {
  const files = panelSources();
  const source = fingerprint(files);
  const on = readMarker();
  if (cmd === "show") {
    console.log(`release marker: ${on ? on.release : "none"}; sources here ${source.slice(0, 12)} (${files.length} files); ${on?.source === source ? "matches" : "differs"}`);
    return 0;
  }
  if (cmd === "check") {
    const ok = on?.source === source;
    console.log(`release marker: ${ok ? "matches the sources" : on ? "STALE, run: node release.mjs stamp" : "missing, run: node release.mjs stamp"} (${files.length} files)`);
    return ok ? 0 : 1;
  }
  if (cmd === "stamp") {
    if (on?.source === source) {
      console.log(`release marker: already ${on.release}; nothing to write`);
      return 0;
    }
    const m = markerFor(source, files.length);
    fs.writeFileSync(path.join(ROOT, MARKER), `${JSON.stringify(m, null, 2)}\n`);
    console.log(`release marker: written ${m.release} (${files.length} files)`);
    return 0;
  }
  console.log("usage: node release.mjs stamp | check | show");
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exit(run(process.argv[2] ?? "show"));
