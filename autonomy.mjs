// Ordinary autopilot without the person's device: what the browser extension
// does, what does the same on the server, and what still needs the person.
//
// The extension (extension/) was once the only applier. The engine on
// GitHub Actions, the panel's server functions and the panel's clock route
// now do everything ordinary autopilot needs; the extension is an optional
// convenience. This holds that true as the code changes:
//
//   - every message the extension's background answers, every alarm it
//     sets, and every message its page script answers is listed below with
//     where the same is done without it (or why it cannot be);
//   - every workflow named there exists, and is started on a timer: listed
//     in watch.yml's rounds or carrying a schedule of its own;
//   - every clock turn named there is one the panel's clock route takes
//     (src/routes/api/public/cron/tick.ts), and that route is asked by the
//     watch job, not only by the extension's alarm;
//   - every panel server function named there is exported by its file;
//   - no migration leaves a database timer scheduled (pg_cron): the
//     database is billed for the hours it is awake (20261125230000).
//
//   node autonomy.mjs        the table, and exit 1 when a check fails
//
// docs/EXTENSION-FREE.md says the same in prose, with the decisions.
import "./quiet.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));

/**
 * Where each extension capability is done without it.
 *   kind  "server"   done on the server, nothing on the person's device
 *         "handoff"  needs the person, in their own browser on any device;
 *                    the extension only makes it quicker (optional)
 *         "local"    about the extension itself; nothing to move
 *         "retire"   conflicts with a binding rule; not moved, and the
 *                    owner is asked to switch it off
 *   by    { workflow, tick, fn, file } the server mechanisms
 */
export const CAPABILITIES = [
  { id: "message:START", what: "the extension's own applying loop: claim the next queued posting, fill, submit, verify, record", kind: "server", by: [{ workflow: "apply.yml" }, { file: "apply.mjs" }], note: "the engine applies for every person each hour (forusers.mjs apply.mjs), under the same claim_next_job, begin_submit and daily cap" },
  { id: "message:STOP", what: "stop the extension's loop", kind: "server", by: [{ fn: "src/lib/journey.functions.ts#setAutopilotRunning" }], note: "STOP is profile.autopilot; begin_submit refuses a press once it is off" },
  { id: "message:START_HAND", what: "the by-hand list: postings behind a human check (captcha) or a sign-in (login), opened in the person's own browser for them to pass the check", kind: "handoff", by: [{ fn: "src/lib/journey.functions.ts#getActivity" }, { fn: "src/lib/journey.functions.ts#recordHandledMyself" }], note: "a human check is the person's to pass and is never got round; the feed links the posting so it can be done on a phone or any computer, and recordHandledMyself records it" },
  { id: "message:STATUS", what: "counts for the popup (v_stats, the by-hand list)", kind: "server", by: [{ fn: "src/lib/journey.functions.ts#getActivity" }] },
  { id: "message:TEST", what: "check the sign-in: profile, resume, queue", kind: "server", by: [{ fn: "src/lib/journey.functions.ts#getJourney" }] },
  { id: "message:LOGIN", what: "the extension's own sign-in with the panel's email and password", kind: "local" },
  { id: "message:LOGOUT", what: "the extension's own sign-out", kind: "local" },
  { id: "message:SYNC_SESSIONS", what: "copies the person's LinkedIn, Indeed and ZipRecruiter session cookies from Chrome into site_accounts for the major-boards job", kind: "retire", note: "automating a person's LinkedIn, Indeed or ZipRecruiter account goes against those boards' terms (a binding rule); not moved to the server; the owner is asked to switch it and major-boards.yml's signed-in reading off" },
  { id: "alarm:hb", what: "the extension's heartbeat in the agent table", kind: "server", by: [{ file: "apply.mjs" }], note: "the cloud applier writes the same row as cloud-agent; the health check reads the last run as well as the heartbeat" },
  { id: "alarm:clock", what: "asks the panel's clock route every ten minutes while the browser is open", kind: "server", by: [{ workflow: "watch.yml" }, { tick: "watch" }, { tick: "mail" }, { tick: "health" }, { tick: "calls" }], note: "a spare: the watch job asks the same route on every run, six chances an hour" },
  { id: "content:FILL", what: "fill a form in the open tab from the profile and answers", kind: "server", by: [{ file: "apply.mjs" }, { file: "formkit.mjs" }] },
  { id: "content:SUBMIT", what: "press Submit in the open tab", kind: "server", by: [{ file: "submitgate.mjs" }] },
  { id: "content:VERIFY", what: "read the page after Submit for a confirmation", kind: "server", by: [{ file: "apply.mjs" }] },
  { id: "content:STATE", what: "what the open tab shows (form, closed, done)", kind: "server", by: [{ file: "pageshape.mjs" }] },
  { id: "content:CLICK_APPLY", what: "press the posting's Apply", kind: "server", by: [{ file: "apply.mjs" }] },
  { id: "content:CLICK_NEXT", what: "press Next between a form's pages", kind: "server", by: [{ file: "apply.mjs" }] },
  { id: "content:ATTACH", what: "attach the resume in the open tab", kind: "server", by: [{ file: "apply.mjs" }] },
  { id: "content:INSPECT", what: "list the open tab's fields", kind: "server", by: [{ file: "formkit.mjs" }] },
  { id: "content:RING", what: "ring an unanswered question for the person in the by-hand tab", kind: "handoff", by: [{ fn: "src/lib/review.functions.ts#listReview" }], note: "the question itself waits in the review, answered once for every posting" },
  { id: "content:BANNER", what: "a banner in the by-hand tab", kind: "local" },
  { id: "content:PING", what: "is the page script there", kind: "local" },
];

/** What ordinary autopilot must keep doing with no device online, and what does it. */
export const DUTIES = [
  { duty: "find postings", by: [{ workflow: "quick.yml" }, { workflow: "sweep.yml" }, { workflow: "feeds.yml" }, { workflow: "oracle.yml" }, { workflow: "successfactors.yml" }, { workflow: "icims.yml" }, { workflow: "boards.yml" }, { workflow: "jobposting.yml" }] },
  { duty: "measure and score", by: [{ workflow: "measure.yml" }] },
  { duty: "write each application's resume", by: [{ workflow: "tailor.yml" }] },
  { duty: "apply, within the daily cap, only while autopilot is on", by: [{ workflow: "apply.yml" }] },
  { duty: "read the mailbox: receipts matched, replies drafted, cleared replies sent", by: [{ tick: "mail" }, { workflow: "mail.yml" }] },
  { duty: "tell the person what needs them (interview, assessment, offer)", by: [{ tick: "mail" }] },
  { duty: "notice when something has stopped", by: [{ tick: "health" }] },
  { duty: "keep the clock: start each round when it is due", by: [{ workflow: "watch.yml" }, { tick: "watch" }] },
  { duty: "follow-up notes, where switched on", by: [{ workflow: "outreach.yml" }] },
  { duty: "the morning summary, where switched on", by: [{ workflow: "summary.yml" }] },
  { duty: "calls, where the person connected their own accounts", by: [{ tick: "calls" }] },
];

/** The capabilities the extension's sources answer for. */
export function extensionCapabilities(background, content) {
  const ids = new Set();
  for (const m of String(background).matchAll(/msg\.type === "([A-Z_]+)"/g)) ids.add(`message:${m[1]}`);
  for (const m of String(background).matchAll(/chrome\.alarms\.create\("([\w-]+)"/g)) ids.add(`alarm:${m[1]}`);
  for (const m of String(content).matchAll(/msg\.type === "([A-Z_]+)"/g)) ids.add(`content:${m[1]}`);
  return [...ids].sort();
}

/** The workflows watch.yml starts in its rounds. */
export function watchRounds(watchYml) {
  const list = String(watchYml).match(/jobs_list="([\s\S]*?)"/);
  return new Set((list?.[1] ?? "").split("\n").map((l) => l.trim().split("|")[0]).filter((w) => /\.yml$/.test(w)));
}

/** The turns the clock route takes. */
export function tickTurns(tickTs) {
  return new Set([...String(tickTs).matchAll(/claim\(\s*\w+\s*,\s*"(\w+)"/g)].map((m) => m[1]));
}

/** Timers a set of migrations schedules and never unschedules, by name. */
export function databaseTimers(migrations) {
  const on = new Set();
  for (const sql of migrations) {
    const text = String(sql);
    const events = [
      ...[...text.matchAll(/cron\.schedule\(\s*'([^']+)'/g)].map((m) => ({ at: m.index, name: m[1], on: true })),
      ...[...text.matchAll(/cron\.unschedule\(\s*'([^']+)'/g)].map((m) => ({ at: m.index, name: m[1], on: false })),
      // cron.unschedule(jobid) from cron.job where jobname = '…'
      ...[...text.matchAll(/cron\.unschedule\(\s*jobid\s*\)[^;]*?jobname\s*=\s*'([^']+)'/g)].map((m) => ({ at: m.index, name: m[1], on: false })),
    ].sort((a, b) => a.at - b.at);
    for (const e of events) (e.on ? on.add(e.name) : on.delete(e.name));
  }
  return [...on];
}

/** Every check, over the repository's own text. `read(rel)` returns a file's text or null. */
export function audit(read, list) {
  const problems = [];
  const background = read("extension/background.js") ?? "";
  const content = read("extension/content.js") ?? "";
  const listed = new Map(CAPABILITIES.map((c) => [c.id, c]));
  for (const id of extensionCapabilities(background, content)) if (!listed.has(id)) problems.push(`the extension answers ${id}, which is not audited here`);
  const watch = read(".github/workflows/watch.yml") ?? "";
  const rounds = watchRounds(watch);
  if (!/schedule:\s*\n\s*(#[^\n]*\n\s*)*- cron:/.test(watch)) problems.push("watch.yml has no timer of its own (the way back in when the chain breaks)");
  if (!/api\/public\/cron\/tick/.test(watch)) problems.push("watch.yml does not ask the panel's clock route");
  const tick = read("src/routes/api/public/cron/tick.ts") ?? "";
  const turns = tickTurns(tick);
  const mechanisms = [...CAPABILITIES.flatMap((c) => (c.kind === "server" || c.kind === "handoff" ? c.by ?? [] : [])), ...DUTIES.flatMap((d) => d.by)];
  for (const c of CAPABILITIES) if ((c.kind === "server" || c.kind === "handoff") && !(c.by ?? []).length) problems.push(`${c.id} says it is done on the server but names nothing that does it`);
  for (const b of mechanisms) {
    if (b.workflow) {
      const y = read(`.github/workflows/${b.workflow}`);
      if (y === null) problems.push(`no workflow ${b.workflow}`);
      else if (b.workflow !== "watch.yml" && !rounds.has(b.workflow) && !/^\s*- cron:/m.test(y)) problems.push(`${b.workflow} is started by no timer (not in watch.yml's rounds, no schedule of its own)`);
    }
    if (b.tick && !turns.has(b.tick)) problems.push(`the clock route takes no "${b.tick}" turn`);
    if (b.file && read(b.file) === null) problems.push(`no file ${b.file}`);
    if (b.fn) {
      const [file, name] = b.fn.split("#");
      const src = read(file);
      if (src === null || !new RegExp(`export const ${name} = createServerFn\\(`).test(src)) problems.push(`no server function ${b.fn}`);
    }
  }
  const migrations = (list("supabase/migrations") ?? []).filter((f) => f.endsWith(".sql")).sort().map((f) => read(`supabase/migrations/${f}`) ?? "");
  for (const t of databaseTimers(migrations)) problems.push(`a database timer is left scheduled: ${t}`);
  return { problems, rounds, turns };
}

function main() {
  const read = (rel) => {
    try {
      return fs.readFileSync(path.join(ROOT, rel), "utf8");
    } catch {
      return null;
    }
  };
  const list = (rel) => {
    try {
      return fs.readdirSync(path.join(ROOT, rel));
    } catch {
      return null;
    }
  };
  const r = audit(read, list);
  const say = (b) => b.workflow ?? (b.tick ? `clock turn ${b.tick}` : b.fn ? b.fn.split("#")[1] : b.file);
  console.log("autonomy: what the extension does, and what does it without the person's device");
  for (const c of CAPABILITIES) console.log(`  ${c.id}: ${c.kind}${c.by ? ` (${c.by.map(say).join(", ")})` : ""}`);
  console.log("autonomy: what ordinary autopilot keeps doing with no device online");
  for (const d of DUTIES) console.log(`  ${d.duty}: ${d.by.map(say).join(", ")}`);
  const handoffs = CAPABILITIES.filter((c) => c.kind === "handoff").length;
  const retire = CAPABILITIES.filter((c) => c.kind === "retire").length;
  for (const p of r.problems) console.log(`  problem: ${p}`);
  console.log(`autonomy: ${CAPABILITIES.filter((c) => c.kind === "server").length} done on the server, ${handoffs} the person's own (optional in the extension), ${retire} to switch off; ${r.problems.length} problem(s)`);
  return r.problems.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exit(main());
