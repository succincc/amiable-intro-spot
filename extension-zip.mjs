// The downloadable extension (public/applypilot-extension.zip) built from
// extension/, and checked against it, so the file people install can never
// again lag behind the source while carrying the same version number.
//
//   node extension-zip.mjs build   write the zip from extension/
//   node extension-zip.mjs check   exit 1 unless the zip holds exactly
//                                  extension/'s files, byte for byte
//
// The build is reproducible: files in name order, one fixed timestamp, no
// extra attributes, so the same source always gives the same zip.
import "./quiet.mjs";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const SRC = path.join(ROOT, "extension");
const ZIP = path.join(ROOT, "public", "applypilot-extension.zip");
const mode = process.argv[2] ?? "check";

const files = fs.readdirSync(SRC).filter((f) => fs.statSync(path.join(SRC, f)).isFile()).sort();
const version = JSON.parse(fs.readFileSync(path.join(SRC, "manifest.json"), "utf8")).version;

const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: "buffer", maxBuffer: 64 * 1024 * 1024, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")}: ${String(r.stderr).slice(0, 300)}`);
  return r.stdout;
};

if (mode === "build") {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "extzip-"));
  const when = new Date("2026-01-01T00:00:00Z");
  for (const f of files) {
    fs.copyFileSync(path.join(SRC, f), path.join(work, f));
    fs.utimesSync(path.join(work, f), when, when);
  }
  const out = path.join(work, "out.zip");
  run("zip", ["-q", "-X", "-D", "-9", out, ...files], { cwd: work, env: { ...process.env, TZ: "UTC" } });
  fs.copyFileSync(out, ZIP);
  fs.rmSync(work, { recursive: true, force: true });
  console.log(`extension zip: built version ${version}, ${files.length} files, ${fs.statSync(ZIP).size} bytes`);
} else {
  const inZip = String(run("unzip", ["-Z1", ZIP])).split("\n").map((l) => l.trim()).filter(Boolean).sort();
  const missing = files.filter((f) => !inZip.includes(f));
  const extra = inZip.filter((f) => !files.includes(f));
  const differ = files.filter((f) => inZip.includes(f) && !run("unzip", ["-p", ZIP, f]).equals(fs.readFileSync(path.join(SRC, f))));
  const zipVersion = JSON.parse(String(run("unzip", ["-p", ZIP, "manifest.json"]))).version;
  const ok = !missing.length && !extra.length && !differ.length;
  console.log(`extension zip: source version ${version}, zip version ${zipVersion}; missing ${missing.length}, extra ${extra.length}, different ${differ.length}${differ.length ? ` (${differ.join(", ")})` : ""}: ${ok ? "matches the source" : "STALE, run: node extension-zip.mjs build"}`);
  process.exit(ok ? 0 : 1);
}
