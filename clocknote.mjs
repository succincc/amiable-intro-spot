// clocknote.mjs: the clock's own note of when it last started the jobs that run less often than
// daily (asr/life, 2 Dec 2026).
//
// The clock (watch.yml) decides whether a job is due from GitHub's record of that job's last run.
// That record is being deleted after about a day (SYSTEM-MAP B1), and a job with no run on record
// is "never run; started". So a job meant to run every 30 days (indexes.yml) or every 3 days
// (nearby.yml) is started again each time its record disappears: about daily.
//
// The note is one issue's body in this repository (the clock already has `issues: write`): one line
// a job, "- indexes.yml: 2026-12-02T21:16:07Z". It is read only when GitHub has no run on record
// for a job whose period is a day or more, and written when such a job is seen or started. Editing
// an issue's body mails nobody; the issue is opened once.
//
// Every failure here answers "start": without the note the clock does exactly what it did before.
// Counts and workflow file names only; nothing of anybody's is read or printed.
//
//   node clocknote.mjs due <workflow.yml> <hours>    prints "start" or "wait <hours since>"
//   node clocknote.mjs seen <workflow.yml> <ISO>     keeps the newer of the note and this time
//   node clocknote.mjs mark <workflow.yml>           notes "started now"

import { guardLogs } from "./quiet.mjs";
import path from "node:path";
import { pathToFileURL } from "node:url";

guardLogs();

export const NOTE_TITLE = "ApplyNow: the clock's own record of its slower jobs";
export const NOTE_LABEL = "clock-record";
const LINE = /^- ([a-z0-9-]+\.yml): (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)$/;
const HEAD =
  "Kept by the scheduler (watch.yml), for itself. GitHub's record of workflow runs in this repository is being deleted after about a day, " +
  "so the scheduler cannot tell from it when a job that runs less often than daily last ran, and would start such a job again every day. " +
  "It notes here when it last started each one. Nothing is needed from anybody; leave this issue as it is (closed or open, it is found by its title).";

/** The login GitHub gives a workflow's own token. */
export const OWN_LOGIN = "github-actions[bot]";
/** Whether an issue is the clock's own note: its title, and opened by the workflow's own token (never a person's). Pure. */
export const ownNote = (i) => Boolean(i) && !i.pull_request && i.title === NOTE_TITLE && i.user?.login === OWN_LOGIN && i.user?.type === "Bot";

/** The note's lines as { "job.yml": ISO }. Anything that is not one of this program's own lines is ignored. Pure. */
export function parseNote(body) {
  const out = {};
  for (const l of String(body ?? "").split(/\r?\n/)) {
    const m = LINE.exec(l.trim());
    if (m && Number.isFinite(Date.parse(m[2]))) out[m[1]] = m[2];
  }
  return out;
}

/** The note's body for a map of times. Pure. */
export function writeNote(map) {
  const lines = Object.entries(map ?? {}).filter(([wf, at]) => LINE.test(`- ${wf}: ${at}`)).sort(([a], [b]) => a.localeCompare(b)).map(([wf, at]) => `- ${wf}: ${at}`);
  return `${HEAD}\n\n${lines.join("\n")}\n`;
}

/** A moment as the note writes it (whole seconds, UTC), or null. Pure. */
export function stamp(t) {
  const ms = typeof t === "number" ? t : Date.parse(String(t ?? ""));
  return Number.isFinite(ms) ? `${new Date(ms).toISOString().slice(0, 19)}Z` : null;
}

/**
 * Whether a job with no run on GitHub's record may be started: yes when the note has no time for
 * it, the time is not a time or lies in the future, or the job's period (less the clock's ten
 * minutes' grace) has passed since. Only a job whose period is a day or more is ever held back
 * here. Pure. { start, hours }
 */
export function mayStart({ everyH, notedAt, now }) {
  const every = Number(everyH);
  const at = Date.parse(String(notedAt ?? ""));
  if (!(every >= 24) || !Number.isFinite(at) || at > now) return { start: true, hours: null };
  const minutes = (now - at) / 60_000;
  return { start: minutes >= every * 60 - 10, hours: Math.round(minutes / 6) / 10 };
}

/** The note with a job's time moved forward, never back: { map, changed }. Pure. */
export function withSeen(map, wf, at) {
  const t = stamp(at);
  if (!t || !/^[a-z0-9-]+\.yml$/.test(String(wf ?? ""))) return { map: { ...map }, changed: false };
  const was = Date.parse(map?.[wf] ?? "");
  if (Number.isFinite(was) && was >= Date.parse(t)) return { map: { ...map }, changed: false };
  return { map: { ...map, [wf]: t }, changed: true };
}

/** One command (see the head of this file). `ask` is fetch, or a stand-in in tests. */
export async function main(argv, env = process.env, ask = fetch) {
  const [cmd, wf, arg] = argv;
  const REPO = env.REPO ?? env.GITHUB_REPOSITORY ?? "";
  const TOKEN = env.GH_TOKEN ?? env.GITHUB_TOKEN ?? "";
  if (!REPO || !TOKEN || !/^[a-z0-9-]+\.yml$/.test(String(wf ?? ""))) return cmd === "due" ? "start" : "";
  const gh = async (p, init = {}) => {
    const res = await ask(`https://api.github.com/${p}`, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, Accept: "application/vnd.github+json", "User-Agent": "engine", ...(init.body ? { "Content-Type": "application/json" } : {}) }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    return res.json();
  };
  // Found by its title (a label GitHub did not keep would open one issue a look), open or closed, oldest first:
  // it is among the repository's first issues. Were there ever two, the newest time of each job counts.
  // The repository is public: anybody may open an issue with this title. Only one the workflow's own
  // token opened is the note (its body can be edited by nobody outside); any other is ignored.
  const all = ((await gh(`repos/${REPO}/issues?state=all&creator=${encodeURIComponent(OWN_LOGIN)}&sort=created&direction=asc&per_page=100`)) ?? []).filter(ownNote);
  const found = all[0] ?? null;
  let map = {};
  for (const i of all) for (const [w, at] of Object.entries(parseNote(i.body))) map = withSeen(map, w, at).map;
  if (cmd === "due") {
    const v = mayStart({ everyH: arg, notedAt: map[wf], now: Date.now() });
    return v.start ? "start" : `wait ${v.hours}`;
  }
  const next = withSeen(map, wf, cmd === "mark" ? Date.now() : arg);
  if (!next.changed) return "";
  if (found) await gh(`repos/${REPO}/issues/${found.number}`, { method: "PATCH", body: JSON.stringify({ body: writeNote(next.map) }) });
  else await gh(`repos/${REPO}/issues`, { method: "POST", body: JSON.stringify({ title: NOTE_TITLE, body: writeNote(next.map), labels: [NOTE_LABEL] }) });
  return "";
}

const isMain = (() => { try { return import.meta.url === pathToFileURL(path.resolve(process.argv[1] ?? "")).href; } catch { return false; } })();
if (isMain) {
  const cmd = process.argv[2];
  main(process.argv.slice(2)).then((said) => { if (said) console.log(said); }).catch(() => { if (cmd === "due") console.log("start"); }).finally(() => process.exit(0));
}
