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
//   - the whole lifecycle (LIFECYCLE below): onboarding, discovery,
//     scoring and resumes, applications, authentication, communications,
//     assessments, interview scheduling and the clock, stage by stage, each
//     step with what does it (a workflow on a timer, a clock turn, a server
//     route, a server function, a database function) and whether a person
//     is needed, and why. Every mechanism named exists; every workflow is
//     started by a timer; no step of ordinary autopilot names the extension;
//   - nothing on the server waits on the extension: no timed workflow runs
//     the extension's code, START's preconditions name no device, only the
//     health check reads the heartbeat (and it takes the last server round
//     as proof of life as well), and the applier writes its own.
//
//   node autonomy.mjs             the tables, and exit 1 when a check fails
//   node autonomy.mjs markdown    the lifecycle as the table in
//                                 docs/EXTENSION-FREE.md (the test holds the
//                                 document to it)
//   node autonomy.mjs live        production evidence from GitHub's own
//                                 public record of runs: for each workflow
//                                 of the lifecycle, how often it ran in the
//                                 last day and what started it (GH_TOKEN
//                                 optional; counts and minutes only)
//   node forusers.mjs autonomy.mjs person
//                                 production evidence from each person's own
//                                 rows: who wrote the last heartbeat, how
//                                 many applications went out inside a server
//                                 round, who sent each, when the server last
//                                 read the mailbox (counts only)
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
 *         "retire"   conflicts with a binding rule; never moved to the
 *                    server, and switched off in the extension itself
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
  { id: "message:SYNC_SESSIONS", what: "used to copy the person's LinkedIn, Indeed and ZipRecruiter session cookies from Chrome into site_accounts", kind: "retire", note: "retired on 30 Nov 2026 (docs/BOARDS.md): the extension refuses the message, its button and the cookies permission are gone, and no board account is signed in to anywhere; never moved to the server" },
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

/**
 * The whole lifecycle of ordinary autopilot, stage by stage.
 *   by      what does the step with no device of the person's online:
 *           { workflow } a GitHub Actions workflow (started by a timer),
 *           { tick } a turn of the panel's clock route,
 *           { route } a server route (src/routes/api/…),
 *           { fn } a panel server function ("file#name"),
 *           { rpc } a database function a migration makes,
 *           { file } the engine's own code
 *   person  null where nobody is needed; otherwise what the person does and
 *           why it is theirs. Done in any browser, on any device: never the
 *           extension, never an install.
 *   once    true where the person's part is a one-time setup
 */
export const LIFECYCLE = [
  // 1. Onboarding ------------------------------------------------------------
  { stage: "onboarding", step: "ask to be let in", by: [{ route: "src/routes/api/public/access/request.ts" }, { rpc: "request_access" }], person: "asks once; the owner approves or refuses in /admin (30 people at most, the owner's decision)", once: true },
  { stage: "onboarding", step: "a workspace of their own", by: [{ rpc: "ensure_workspace" }], person: null },
  { stage: "onboarding", step: "upload the resume, read its titles and past jobs", by: [{ fn: "src/lib/setup.functions.ts#afterResume" }, { fn: "src/lib/setup.functions.ts#addEligibleTitles" }], person: "uploads their own resume (a file from any device)", once: true },
  { stage: "onboarding", step: "connect the mailbox", by: [{ fn: "src/lib/engine.functions.ts#gmailAuthUrl" }, { route: "src/routes/api/public/google/callback.ts" }, { fn: "src/lib/engine.functions.ts#gmailStatus" }], person: "consents on Google's own page (read, send, address, calendar free/busy); nobody can consent for them", once: true },
  { stage: "onboarding", step: "preferences: titles, place, radius, employment types", by: [{ file: "src/lib/journey.server.ts" }], person: "says what they want; nothing is assumed", once: true },
  { stage: "onboarding", step: "confirm what is said on their behalf", by: [{ fn: "src/lib/review.functions.ts#listReview" }, { fn: "src/lib/review.functions.ts#saveReview" }], person: "confirms each fact once (work authorisation, sponsorship and the like are never guessed)", once: true },
  { stage: "onboarding", step: "a free writing key of their own (everyone but the owner)", by: [{ fn: "src/lib/aikey.functions.ts#saveAiKey" }], person: "creates a free key on the provider's site and pastes it (three minutes, no card)", once: true },
  { stage: "onboarding", step: "START and STOP", by: [{ fn: "src/lib/journey.functions.ts#getJourney" }, { fn: "src/lib/journey.functions.ts#setAutopilotRunning" }], person: "presses START (and STOP whenever they like)", once: true },
  // 2. Discovery -------------------------------------------------------------
  { stage: "discovery", step: "read employers' own hiring systems for new postings", by: [{ workflow: "quick.yml" }, { workflow: "sweep.yml" }, { route: "src/routes/api/public/cron/sweep.ts" }, { workflow: "oracle.yml" }, { workflow: "successfactors.yml" }, { workflow: "icims.yml" }, { workflow: "adp.yml" }, { workflow: "ukg.yml" }, { workflow: "smartrecruiters.yml" }, { workflow: "usajobs.yml" }], person: null },
  { stage: "discovery", step: "find employers that are hiring (public feeds, structured postings, employers' own sites)", by: [{ workflow: "feeds.yml" }, { workflow: "jobposting.yml" }, { workflow: "discover.yml" }, { workflow: "crawl.yml" }, { workflow: "nearby.yml" }, { workflow: "resolve.yml" }], person: null },
  { stage: "discovery", step: "job-board alerts already in the mailbox, read for employers", by: [{ tick: "mail" }, { file: "src/lib/alerts.server.ts" }], person: null },
  { stage: "discovery", step: "job-board postings routed to the employer's own application", by: [{ workflow: "boards.yml" }, { file: "boardroute.mjs" }, { file: "boardpass.mjs" }], person: null },
  // 3. Scoring and resumes -----------------------------------------------------
  { stage: "scoring and resumes", step: "measure distance, read employment type, score against the person's bar", by: [{ workflow: "measure.yml" }, { file: "measure.mjs" }, { file: "src/lib/score.server.ts" }], person: null },
  { stage: "scoring and resumes", step: "write each application's resume from the person's own", by: [{ workflow: "tailor.yml" }, { file: "pretailor.mjs" }], person: null },
  // 4. Applications ----------------------------------------------------------
  { stage: "applications", step: "claim, fill, submit and verify, within the daily cap, only while autopilot is on", by: [{ workflow: "apply.yml" }, { file: "apply.mjs" }, { file: "formkit.mjs" }, { rpc: "claim_next_job" }, { rpc: "begin_submit" }, { file: "submitgate.mjs" }], person: null },
  { stage: "applications", step: "match the employer's receipt to its application", by: [{ tick: "mail" }, { file: "src/lib/classify.server.ts" }], person: null },
  { stage: "applications", step: "a question nothing on file answers", by: [{ fn: "src/lib/review.functions.ts#listReview" }, { fn: "src/lib/review.functions.ts#saveReview" }], person: "answers it once in the panel; the applications that waited go out on the next round" },
  { stage: "applications", step: "a send that may already have gone", by: [{ fn: "src/lib/reconsider.functions.ts#reconsiderPosting" }, { rpc: "reconsider_posting" }], person: "decides, after the warning, whether to offer it again; nothing uncertain is ever resent without them" },
  // 5. Authentication --------------------------------------------------------
  { stage: "authentication", step: "register on a portal that demands an account, with a password made for that one employer, sealed", by: [{ file: "apply.mjs" }, { file: "passwords.mjs" }, { file: "sealed.mjs" }], person: "switches it on once (off by default)", once: true },
  { stage: "authentication", step: "sign in with the stored portal account", by: [{ file: "apply.mjs" }, { fn: "src/lib/site-accounts.functions.ts#saveSiteAccount" }], person: null },
  { stage: "authentication", step: "an emailed one-time code or verification link", by: [{ route: "src/routes/api/public/email/verify-code.ts" }, { route: "src/routes/api/public/email/verify-link.ts" }], person: null },
  { stage: "authentication", step: "reset a portal password through the person's own mail (off by default)", by: [{ file: "recovery.mjs" }], person: "switches it on once, if they want it", once: true },
  { stage: "authentication", step: "a human check, or a portal that takes applications only from a signed-in person", by: [{ file: "humancheck.mjs" }, { file: "walls.mjs" }, { fn: "src/lib/journey.functions.ts#getActivity" }, { fn: "src/lib/journey.functions.ts#recordHandledMyself" }], person: "passes it themselves in their own browser, on any device: a human check is never got round and Sign in with Google or LinkedIn is never pressed" },
  // 6. Communications ----------------------------------------------------------
  { stage: "communications", step: "read the mailbox, sort each message, link it to its application", by: [{ tick: "mail" }, { workflow: "mail.yml" }, { file: "src/lib/email.server.ts" }], person: null },
  { stage: "communications", step: "draft a reply; send one the person cleared, or one of the six routine kinds they switched on", by: [{ tick: "mail" }, { file: "src/lib/replyplan.server.ts" }, { fn: "src/lib/communication.functions.ts#setCommunication" }], person: "reads and sends every other reply in the panel's inbox (a reply a model wrote is always a draft)" },
  { stage: "communications", step: "tell the person at once of an interview, an assessment or an offer", by: [{ tick: "mail" }, { file: "src/lib/moments.server.ts" }], person: null },
  { stage: "communications", step: "the morning summary and follow-up notes, where switched on", by: [{ workflow: "summary.yml" }, { route: "src/routes/api/public/email/summary.ts" }, { workflow: "outreach.yml" }], person: null },
  // 7. Assessments -------------------------------------------------------------
  { stage: "assessments", step: "record each invitation, read what the employer permits, prepare a brief, remind before it is due", by: [{ tick: "mail" }, { file: "src/lib/assessagent.server.ts" }, { fn: "src/lib/assessments.functions.ts#listAssessments" }], person: null },
  { stage: "assessments", step: "take the assessment", by: [{ fn: "src/lib/assessments.functions.ts#listAssessments" }], person: "takes it themselves: no assessment is taken for anyone unless the employer permits both AI help and delegation in writing, and no test-taking agent exists" },
  // 8. Interview scheduling ------------------------------------------------------
  { stage: "interview scheduling", step: "offer open times from the calendar's free/busy and the person's stated hours", by: [{ tick: "mail" }, { file: "src/lib/calendar.server.ts" }], person: "marks their windows or writes their hours once; attends the interview", once: true },
  // 9. The clock ---------------------------------------------------------------
  { stage: "the clock", step: "start each round when it is due", by: [{ workflow: "watch.yml" }, { tick: "watch" }, { route: "src/routes/api/public/cron/tick.ts" }], person: null },
  { stage: "the clock", step: "notice when something has stopped, and say so by email", by: [{ tick: "health" }, { file: "src/lib/moments.server.ts" }], person: null },
];

/**
 * The optional manual hand-off, kept apart: what a person may do themselves,
 * in any browser, and how it is recorded. None of it is needed for ordinary
 * autopilot, and none of it is ever counted as sent by ApplyNow.
 */
export const HANDOFFS = [
  { what: "a posting behind a human check or a sign-in", how: "the feed links the posting; they apply there and press \"I applied\" or \"Not applying\"", by: [{ fn: "src/lib/journey.functions.ts#recordHandledMyself" }], recorded: "jobs.apply_mode by_hand" },
  { what: "a job-board posting that is only applied to on the board (Apply yourself)", how: "the list gives the link, the resume and the answers on file; they apply on the board and press \"I applied\" or \"Not applying\"", by: [{ fn: "src/lib/journey.functions.ts#recordHandledMyself" }], recorded: "jobs.apply_mode by_hand" },
  { what: "the extension's by-hand list (optional, a computer with Chrome)", how: "opens each such posting, fills it once they have passed the check, and presses Submit within the day's cap", by: [{ file: "extension/background.js" }], recorded: "jobs.apply_mode assisted" },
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
  // A retired capability is refused by the extension itself, not merely left unused.
  for (const c of CAPABILITIES.filter((x) => x.kind === "retire")) {
    const type = c.id.split(":")[1];
    const at = background.indexOf(`msg.type === "${type}"`);
    if (at >= 0 && !/reply\(\{ ok: false/.test(background.slice(at, at + 400))) problems.push(`the extension still answers ${c.id}, which is retired`);
  }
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

  // The lifecycle: every mechanism named exists, every workflow is on a
  // timer, and no step of ordinary autopilot is done by the extension.
  const made = migrations.join("\n");
  const timed = (wf) => {
    const y = read(`.github/workflows/${wf}`);
    return y !== null && (wf === "watch.yml" || rounds.has(wf) || /^\s*- cron:/m.test(y));
  };
  for (const l of LIFECYCLE) {
    if (!(l.by ?? []).length) problems.push(`lifecycle: "${l.step}" names nothing that does it`);
    for (const b of l.by ?? []) {
      if (b.workflow) {
        if (read(`.github/workflows/${b.workflow}`) === null) problems.push(`lifecycle: no workflow ${b.workflow} (${l.step})`);
        else if (!timed(b.workflow)) problems.push(`lifecycle: ${b.workflow} is started by no timer (${l.step})`);
      }
      if (b.tick && !turns.has(b.tick)) problems.push(`lifecycle: the clock route takes no "${b.tick}" turn (${l.step})`);
      if ((b.file || b.route) && read(b.file ?? b.route) === null) problems.push(`lifecycle: no file ${b.file ?? b.route} (${l.step})`);
      if ((b.file ?? b.route ?? "").startsWith("extension/")) problems.push(`lifecycle: "${l.step}" is done by the extension`);
      if (b.fn) {
        const [file, name] = b.fn.split("#");
        const src = read(file);
        if (src === null || !new RegExp(`export const ${name} = createServerFn\\(`).test(src)) problems.push(`lifecycle: no server function ${b.fn} (${l.step})`);
      }
      if (b.rpc && !new RegExp(`create (?:or replace )?function public\\.${b.rpc}\\(`, "i").test(made) && !new RegExp(`"${b.rpc}\\(`).test(read("supabase/baseline/schema.json") ?? "")) problems.push(`lifecycle: no database function ${b.rpc} (${l.step})`);
    }
    // A step with nobody needed must have something that runs with nobody there: a timer, a clock turn, or a route the engine calls.
    if (l.person === null && !(l.by ?? []).some((b) => b.workflow || b.tick || b.route || b.rpc || b.file)) problems.push(`lifecycle: "${l.step}" needs nobody, yet nothing unattended does it`);
  }
  for (const h of HANDOFFS) {
    for (const b of h.by ?? []) {
      if (b.file && read(b.file) === null) problems.push(`hand-off: no file ${b.file}`);
      if (b.fn) {
        const [file, name] = b.fn.split("#");
        if (!new RegExp(`export const ${name} = createServerFn\\(`).test(read(file) ?? "")) problems.push(`hand-off: no server function ${b.fn}`);
      }
    }
  }

  // Nothing on the server waits on the extension.
  for (const p of independence(read, list, rounds)) problems.push(p);
  return { problems, rounds, turns };
}

/**
 * The server's independence of the extension, from the repository's own
 * text: each line returned is a way ordinary autopilot would depend on a
 * device of the person's.
 */
export function independence(read, list, rounds = new Set()) {
  const problems = [];
  // 1. No workflow that a timer starts runs the extension's code.
  for (const wf of (list(".github/workflows") ?? []).filter((f) => f.endsWith(".yml"))) {
    const y = read(`.github/workflows/${wf}`) ?? "";
    const onTimer = wf === "watch.yml" || rounds.has(wf) || /^\s*- cron:/m.test(y);
    if (onTimer && /\bextension\/|extension-test\.mjs|chrome-extension/.test(y.replace(/^\s*#.*$/gm, ""))) problems.push(`${wf} runs on a timer and reaches for the extension`);
  }
  // 2. START's preconditions name no device.
  for (const f of ["src/lib/journey.ts", "src/lib/journey.server.ts", "src/lib/start.ts"]) {
    const src = (read(f) ?? "").replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "");
    if (/extension|agentOnline|last_seen|chrome\./i.test(src)) problems.push(`${f}: START or the journey depends on the extension or its heartbeat`);
  }
  // 3. Only the health check reads the heartbeat, and it takes the last server round as well.
  const readers = [];
  const walk = (d) => {
    for (const e of list(d) ?? []) {
      const rel = `${d}/${e}`;
      if (/\.(ts|tsx)$/.test(e) && !/\.test\./.test(e)) {
        if (/\.from\(\s*"agent"\s*\)/.test(read(rel) ?? "")) readers.push(rel);
      } else if (!e.includes(".")) walk(rel);
    }
  };
  walk("src/lib");
  walk("src/routes/api");
  for (const r of readers) if (r !== "src/lib/moments.server.ts") problems.push(`${r} reads the heartbeat (agent): only the health check may`);
  const health = read("src/lib/moments.server.ts") ?? "";
  if (readers.includes("src/lib/moments.server.ts") && !/\[agent\.data\?\.last_seen, run\.data\?\.started_at\]/.test(health)) problems.push("the health check no longer takes the last server round as proof of life beside the heartbeat");
  // 4. The applier writes its own heartbeat, as the cloud's.
  if (!/version: "cloud-agent"/.test(read("apply.mjs") ?? "")) problems.push("apply.mjs no longer writes its own heartbeat as cloud-agent");
  // 5. Neither the claim nor the press asks who is online.
  return problems;
}

const say = (b) => b.workflow ?? (b.tick ? `clock turn ${b.tick}` : b.fn ? b.fn.split("#")[1] : b.rpc ? `${b.rpc}()` : (b.file ?? b.route ?? "").replace(/^src\/routes/, ""));

/** The lifecycle as the table docs/EXTENSION-FREE.md carries. */
export function lifecycleMarkdown() {
  const code = (b) => `\`${say(b)}\``;
  const lines = ["| Stage | Step | Done without any device by | The person |", "|---|---|---|---|"];
  for (const l of LIFECYCLE) lines.push(`| ${l.stage} | ${l.step} | ${l.by.map(code).join(", ")} | ${l.person === null ? "not needed" : `${l.once ? "once: " : ""}${l.person}`} |`);
  return lines.join("\n");
}

/** The optional hand-offs as the table docs/EXTENSION-FREE.md carries. */
export function handoffMarkdown() {
  const lines = ["| What the person may do themselves | How | Recorded as |", "|---|---|---|"];
  for (const h of HANDOFFS) lines.push(`| ${h.what} | ${h.how} | \`${h.recorded}\` |`);
  return lines.join("\n");
}

/** A workflow's last day, from GitHub's record of its runs: counts by what started each, and how long since the last success. */
export function runsSummary(runs, now = Date.now()) {
  const day = (runs ?? []).filter((r) => now - Date.parse(r.created_at) <= 24 * 3_600_000);
  const by = {};
  // What started each: GitHub's timer, the panel's clock route (repository_dispatch),
  // the watch job itself (a workflow_dispatch made with the runner's own token), or a
  // person's press (a workflow_dispatch made with anybody else's).
  const kind = (r) => (r.event === "workflow_dispatch" ? (/\[bot\]$/.test(String(r.triggering_actor?.login ?? r.actor?.login ?? "")) ? "the watch job" : "a press") : r.event === "schedule" ? "GitHub's timer" : r.event === "repository_dispatch" ? "the clock route" : String(r.event));
  for (const r of day) by[kind(r)] = (by[kind(r)] ?? 0) + 1;
  const ok = (runs ?? []).filter((r) => r.conclusion === "success").map((r) => Date.parse(r.updated_at ?? r.created_at)).filter(Number.isFinite).sort((a, b) => b - a)[0];
  return {
    runs: day.length,
    succeeded: day.filter((r) => r.conclusion === "success").length,
    failed: day.filter((r) => r.conclusion === "failure").length,
    by,
    lastSuccessMin: ok === undefined ? null : Math.round((now - ok) / 60000),
    /** Started with nobody pressing anything. */
    unattended: (by["GitHub's timer"] ?? 0) + (by["the clock route"] ?? 0) + (by["the watch job"] ?? 0),
  };
}

async function live() {
  const repo = process.env.GITHUB_REPOSITORY || "succincc/amiable-intro-spot";
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "";
  const wfs = [...new Set(LIFECYCLE.flatMap((l) => l.by.map((b) => b.workflow).filter(Boolean)))];
  console.log(`autonomy, production (GitHub's own record of runs, last 24 h): ${wfs.length} workflows of the lifecycle`);
  let read = 0;
  let ran = 0;
  let unattended = 0;
  let total = 0;
  const ask = (wf, auth) => fetch(`https://api.github.com/repos/${repo}/actions/workflows/${wf}/runs?per_page=100`, { headers: { Accept: "application/vnd.github+json", "User-Agent": "autonomy", ...(auth ? { Authorization: `Bearer ${token}` } : {}) } }).catch(() => null);
  for (const wf of wfs) {
    let res = await ask(wf, Boolean(token));
    // A token this repository does not take: its record of runs is public, so it is asked without one.
    if (token && (res?.status === 401 || res?.status === 403)) res = await ask(wf, false);
    // Not read is said as not read: a refusal is never counted as no runs, nor as runs.
    if (!res?.ok) { console.log(`  ${wf}: not read (${res?.status ?? "no answer"})`); continue; }
    read++;
    const s = runsSummary((await res.json()).workflow_runs ?? []);
    if (s.runs) ran++;
    unattended += s.unattended;
    total += s.runs;
    console.log(`  ${wf}: ${s.runs} run(s), ${s.succeeded} succeeded, ${s.failed} failed; started by ${JSON.stringify(s.by)}; last success ${s.lastSuccessMin === null ? "none on record" : `${s.lastSuccessMin} min ago`}`);
  }
  console.log(`autonomy, production: ${ran} of ${read} workflow(s) read ran in the last day; ${unattended} of ${total} runs were started with nobody pressing anything (a timer, the clock route or the watch job), every one on a runner${read < wfs.length ? `; ${wfs.length - read} could not be read` : ""}`);
  return 0;
}

/**
 * One person's own rows as evidence (counts only): the heartbeat's writer,
 * the server's rounds, and each application of the week set against them.
 */
export function personEvidence({ agent, runs, jobs, sync, waiting, now = Date.now() }) {
  const HOUR = 3_600_000;
  const lines = [];
  const age = (iso) => (iso ? Math.round((now - Date.parse(iso)) / 60000) : null);
  const cloud = agent?.version === "cloud-agent";
  lines.push(`heartbeat: ${agent?.last_seen ? `last written ${age(agent.last_seen)} min ago by ${cloud ? "the cloud applier" : "an extension"}` : "none on record"}`);
  const rounds = (runs ?? []).filter((r) => (r.kind ?? "apply") === "apply" && r.started_at).map((r) => [Date.parse(r.started_at), Date.parse(r.ended_at ?? r.started_at) + 10 * 60000]);
  lines.push(`apply rounds on the server, 7 days: ${rounds.length}`);
  const sent = (jobs ?? []).filter((j) => j.applied_at && now - Date.parse(j.applied_at) <= 7 * 24 * HOUR);
  const n = { alone: 0, assisted: 0, person: 0, found: 0 };
  let inRound = 0;
  for (const j of sent) {
    const m = String(j.apply_mode ?? "");
    const k = m === "by_hand" ? "person" : m === "found_applied" ? "found" : m === "assisted" ? "assisted" : "alone";
    n[k]++;
    const t = Date.parse(j.applied_at);
    if (k === "alone" && rounds.some(([a, b]) => t >= a && t <= b)) inRound++;
  }
  lines.push(`applications on record, 7 days: ${sent.length}; sent by ApplyNow with nobody at the keyboard ${n.alone}, of which inside a server round ${inRound}; with the person at a human check (extension) ${n.assisted}; applied by the person themselves ${n.person}; found already with the employer ${n.found}`);
  lines.push(`mailbox: ${sync?.last_run_at ? `last read on the server ${age(sync.last_run_at)} min ago` : "never read"}`);
  const w = {};
  for (const j of waiting ?? []) w[j.help_reason ?? "none"] = (w[j.help_reason ?? "none"] ?? 0) + 1;
  lines.push(`waiting on the person (theirs to do, in any browser): human check ${w.captcha ?? 0}, sign-in ${w.login ?? 0}, apply yourself ${w.apply_yourself ?? 0}, assessment ${w.assessment ?? 0}`);
  lines.push(`ordinary autopilot without the extension, this person: ${n.alone > 0 && inRound === n.alone ? "every application ApplyNow sent alone went out inside a server round" : n.alone === 0 ? "no application sent alone in 7 days to judge by" : `${n.alone - inRound} application(s) sent alone outside any server round on record (the extension's own loop, or a round whose record was not kept)`}`);
  return lines;
}

async function person() {
  const { signedIn, since } = await import("./reporting.mjs");
  const { rows, all } = await signedIn();
  const week = since(7);
  const [agent] = (await rows("agent?id=eq.1&select=last_seen,version")) ?? [];
  const runs = (await all(`runs?select=kind,started_at,ended_at&kind=eq.apply&started_at=gte.${since(8)}&order=started_at.asc`)) ?? [];
  const jobs = (await all(`jobs?select=applied_at,apply_mode&applied_at=gte.${week}&order=id.asc`)) ?? [];
  const [sync] = (await rows("email_sync?id=eq.1&select=last_run_at")) ?? [];
  const waiting = (await all("jobs?select=help_reason&status=eq.needs_help&help_reason=in.(captcha,login,apply_yourself,assessment)&order=id.asc")) ?? [];
  for (const line of personEvidence({ agent, runs, jobs, sync, waiting })) console.log(line);
  return 0;
}

/** The capabilities the extension's sources answer for. */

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
  console.log("autonomy: what the extension does, and what does it without the person's device");
  for (const c of CAPABILITIES) console.log(`  ${c.id}: ${c.kind}${c.by ? ` (${c.by.map(say).join(", ")})` : ""}`);
  console.log("autonomy: what ordinary autopilot keeps doing with no device online");
  for (const d of DUTIES) console.log(`  ${d.duty}: ${d.by.map(say).join(", ")}`);
  console.log("autonomy: the whole lifecycle, stage by stage");
  let stage = "";
  for (const l of LIFECYCLE) {
    if (l.stage !== stage) console.log(`  ${(stage = l.stage)}`);
    console.log(`    ${l.step}: ${l.by.map(say).join(", ")}; the person: ${l.person === null ? "not needed" : `${l.once ? "once, " : ""}${l.person}`}`);
  }
  const steps = LIFECYCLE.length;
  const unattended = LIFECYCLE.filter((l) => l.person === null).length;
  const once = LIFECYCLE.filter((l) => l.person !== null && l.once).length;
  console.log(`autonomy: ${steps} steps in ${new Set(LIFECYCLE.map((l) => l.stage)).size} stages; ${unattended} need nobody, ${once} are the person's once, ${steps - unattended - once} are theirs each time (a question, an uncertain send, a human check, a reply, an assessment); none is done by the extension`);
  console.log("autonomy: the optional hand-off, apart (never counted as sent by ApplyNow)");
  for (const h of HANDOFFS) console.log(`  ${h.what}: ${h.recorded}`);
  const handoffs = CAPABILITIES.filter((c) => c.kind === "handoff").length;
  const retire = CAPABILITIES.filter((c) => c.kind === "retire").length;
  for (const p of r.problems) console.log(`  problem: ${p}`);
  console.log(`autonomy: ${CAPABILITIES.filter((c) => c.kind === "server").length} done on the server, ${handoffs} the person's own (optional in the extension), ${retire} retired (refused by the extension itself); ${r.problems.length} problem(s)`);
  return r.problems.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const mode = process.argv[2] ?? "";
  if (mode === "markdown") { console.log(lifecycleMarkdown()); console.log(""); console.log(handoffMarkdown()); process.exit(0); }
  else if (mode === "live") process.exit(await live());
  else if (mode === "person") process.exit(await person().catch((e) => { console.error(`autonomy: ${String(e?.message ?? e).slice(0, 120)}`); return 1; }));
  else process.exit(main());
}
