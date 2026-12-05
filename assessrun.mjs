// ============================================================================
// assessrun.mjs — the assessment lane: OFF unless switched on (ASSESS_LANE).
//
//   ASSESS_LANE=rehearse node forusers.mjs assessrun.mjs   open, read, decide; type and press nothing
//   ASSESS_LANE=on       node forusers.mjs assessrun.mjs   complete what may be completed
//
// For each of the person's open assessments with a link (at most
// ASSESS_LIMIT, default 3), in its own window held to the link's own sites
// (outbound.mjs): decide from the record whether the link may be opened at
// all (assessexec.mjs beforeOpening: a provider's test link is the person's
// unless both permissions are already on record); open it; read what it asks
// for (sign-in, human check, webcam, proctoring, identity check, video, a
// timer) and what it says about AI and anyone else completing it; and then:
//
//   a screening questionnaire of facts      answered from verified facts
//                                           (written answers by the free
//                                           model, from the de-identified
//                                           resume), sent once
//   a test both permissions allow           answered, sent once, recorded as
//                                           completed by ApplyNow under the
//                                           permission, with its evidence
//   anything else                           the person's: link and deadline
//                                           stay in their feed, nothing typed
//
// Sending goes through the same database gate as an application
// (begin_submit on the assessment's own job row: STOP, the daily cap, once
// only), after the outbound check that the form stays on the link's sites.
// Confirmed on the page, the assessment is recorded completed and the
// application that waited on it goes back to the queue (markAssessment's
// rule). Unconfirmed is never pressed again: the mail pass confirms it.
//
// Counts only in the log: never a link, an employer, a question or a value.
// ============================================================================
import { signInBody } from "./enginecreds.mjs";
import "./quiet.mjs";
import {
  beforeOpening,
  planFor,
  confirmedAfter,
  completionPatch,
  factsFrom,
  deidentify,
  laneMode,
  evidenceFrom,
  mergeEvidence,
  delegationAuthorized,
  fieldOutcomes,
  outcomeLines,
  runMultiPageSteps,
  discoverAssessmentDestination,
  findReusableAssessmentResult,
  assessmentProgress,
} from "./assessexec.mjs";
import { protectContext, beforePress, heldPress, outboundForget } from "./outbound.mjs";
import { visibleCaptcha } from "./humancheck.mjs";
import { verifyForm } from "./formverify.mjs"; // closure REL: read back before the press
import { fenceRefuses, holdToFixtures, fenceFor } from "./testfence.mjs";

const COUNTS = () => ({ rehearsed: 0, typed: 0, forms: [], open: 0, considered: 0, unopened: 0, opened: 0, filled: 0, agent: 0, sent: 0, confirmed: 0, unconfirmed: 0, handoff: 0, resumed: 0, stopped: 0, reused: 0, multiPage: 0, progress: [], gate: {}, reasons: {}, kinds: {} });
const bump = (o, k) => { o[k] = (o[k] ?? 0) + 1; };

/** The page's shape, read in the page: visible text, the fields with their labels and options, a password box, a camera asked for. */
export async function snapshot(page) {
  const shape = await page.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
    const labelOf = (e) => {
      if (e.id) { const l = document.querySelector(`label[for="${CSS.escape(e.id)}"]`); if (l) return l.innerText.trim(); }
      if (e.getAttribute("aria-label")) return e.getAttribute("aria-label");
      const by = e.getAttribute("aria-labelledby"); if (by) { const l = document.getElementById(by); if (l) return l.innerText.trim(); }
      const fs = e.closest("fieldset"); if (fs && /radio|checkbox/.test(e.type) && fs.querySelector("legend")) return fs.querySelector("legend").innerText.trim();
      const l = e.closest("label"); if (l) return l.innerText.trim();
      return e.getAttribute("placeholder") || e.name || "";
    };
    const fields = [];
    const groups = new Map();
    for (const e of document.querySelectorAll("input, select, textarea")) {
      const type = (e.type || e.tagName).toLowerCase();
      if (/^(hidden|submit|button|image|reset)$/.test(type) || !vis(e)) continue;
      if (type === "radio" || (type === "checkbox" && e.closest("fieldset"))) {
        const key = `${type}:${e.name}`;
        const opt = (e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`)?.innerText.trim()) || e.closest("label")?.innerText.trim() || e.value;
        if (!groups.has(key)) { const f = { key, name: e.name, type, tag: "input", label: labelOf(e), options: [], required: e.required, multiple: type === "checkbox" }; groups.set(key, f); fields.push(f); }
        groups.get(key).options.push(opt);
        continue;
      }
      fields.push({ key: e.id ? `#${e.id}` : `[name="${e.name}"]`, id: e.id, name: e.name, type, tag: e.tagName.toLowerCase(), label: labelOf(e), required: e.required || e.getAttribute("aria-required") === "true", multiple: e.multiple, options: e.tagName === "SELECT" ? [...e.options].map((o) => o.text.trim()) : [] });
    }
    return {
      url: location.href,
      text: document.body?.innerText?.slice(0, 20000) ?? "",
      fields: fields.slice(0, 80),
      password: [...document.querySelectorAll("input[type=password]")].some(vis),
      media: Boolean(window.__askedCamera),
      timer: Boolean(document.querySelector("[data-timer], .timer, #timer, [role=timer]")),
    };
  });
  shape.captcha = await visibleCaptcha(page).catch(() => false);
  return shape;
}

/** Types the planned answers into the page; returns how many went in. Never presses anything. */
async function fillAnswers(page, answers) {
  let n = 0;
  for (const a of answers) {
    const f = a.field;
    try {
      if (f.type === "radio" || (f.type === "checkbox" && f.options?.length)) {
        const want = Array.isArray(a.value) ? a.value : [a.value];
        const ok = await page.evaluate(({ name, type, want }) => {
          let hit = 0;
          for (const e of document.querySelectorAll(`input[type=${type}][name="${CSS.escape(name)}"]`)) {
            const opt = (e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`)?.innerText.trim()) || e.closest("label")?.innerText.trim() || e.value;
            if (want.includes(opt)) { e.click(); hit++; }
          }
          return hit;
        }, { name: f.name, type: f.type, want });
        if (ok) n++;
      } else if (f.tag === "select") {
        await page.locator(f.key).first().selectOption({ label: String(a.value) });
        n++;
      } else if (f.type === "checkbox") {
        if (a.value === true) await page.locator(f.key).first().check();
        n++;
      } else {
        await page.locator(f.key).first().fill(String(a.value));
        n++;
      }
    } catch { /* counted as not filled; the plan's count shows the gap */ }
  }
  return n;
}

/** The submit control: the form's own, by its words. */
async function submitControl(page) {
  for (const sel of ["form:has(input, select, textarea) button[type=submit], form:has(input, select, textarea) input[type=submit]", "form:has(input, select, textarea) button:not([type])", "button[type=submit], input[type=submit]"]) {
    const c = page.locator(sel).filter({ hasNotText: /sign in|log ?in|back|cancel|save (for|and) later|start recording/i });
    if (await c.count()) return c.first();
  }
  return null;
}

/**
 * One person's lane: at most `limit` assessments. Everything outside is
 * given: the database (db), a browser context (context), the person's
 * profile, marks and resume, and a model (answer) or none.
 */
export async function runLane({ db, context, mode = "off", limit = 3, profile = null, marks = [], qzAnswers = null, completedAssessments = null, resume = "", answer = null, now = () => new Date(), log = () => {} }) {
  const c = COUNTS();
  mode = laneMode(mode);
  if (mode === "off") return { ...c, mode };
  // A rehearsal presses, records and sends nothing, so it runs with autopilot off too (as apply.mjs's rehearsal does);
  // "on" honours STOP: at the start, before every item and at the press.
  const live = (await db.autopilot()) === true;
  if (!laneMayStart(mode, live)) { c.stopped++; return { ...c, mode, why: "stop" }; }
  if (!live) c.autopilotOff = true;
  const facts = factsFrom(profile, marks);
  // gen/assess: delegated completion only with the member's own explicit authorization (default OFF).
  const authorized = delegationAuthorized(profile);
  const open = (await db.openAssessments()).filter((a) => !a.submission);
  const completed = Array.isArray(completedAssessments)
    ? completedAssessments
    : (typeof db.completedAssessments === "function" ? await db.completedAssessments().catch(() => []) : []);
  const resolvedQz = qzAnswers ?? (typeof db.questionZeroAnswers === "function" ? await db.questionZeroAnswers().catch(() => null) : null);
  c.open = open.length;
  const guard = await protectContext(context, { count: (what) => log(what) });
  for (const a of open.slice(0, Math.max(0, limit))) {
    // cert/assess: STOP is read again before every item, not only once per run.
    if (mode !== "rehearse" && (await db.autopilot()) !== true) { c.stopped++; break; }
    c.considered++;
    // Check for a verified reusable completion on supported providers before opening.
    const reusable = findReusableAssessmentResult(a, completed, now().getTime());
    if (reusable.reusable) {
      c.reused++;
      bump(c.reasons, "reused_result");
      c.progress.push(assessmentProgress({ assessment: a, pagesCompleted: 0, totalFieldsAnswered: 0, retries: 0, now: now().getTime() }));
      if (mode === "on") {
        await db.complete(a, { status: "completed", completed_at: now().toISOString(), completed_by: "provider_page" });
        if (await db.resume(a)) c.resumed++;
      }
      continue;
    }
    const first = beforeOpening(a, { authorized });
    if (!first.open) {
      c.unopened++; c.handoff++; bump(c.reasons, first.reason); bump(c.kinds, a.test_kind ?? "unknown");
      // Paused for the member, with the reason on the record: the hourly pass tells them once (owner, 5 Dec 2026:
      // "pauses, exits and emails the user").
      if (mode === "on" && !a.brief?.lane_handoff) await db.handOff(a, { reason: first.reason }).catch(() => {});
      continue;
    }
    const dest = discoverAssessmentDestination(a.link);
    const targetUrl = dest.resolvedUrl || a.link;
    // The window is held to the link's own sites before anything loads; nothing is claimed until there is something to send.
    // A test account opens assessments on the test sites only (testfence.mjs).
    if (fenceRefuses(targetUrl, "assessment")) { bump(c.reasons, "test_account_off_fixture"); c.handoff++; continue; }
    const job = { id: `assess:${a.id}`, url: targetUrl, apply_url: targetUrl };
    guard.begin(job, profile ?? {}, {});
    const page = await context.newPage();
    let task = null;
    const giveBack = async () => { if (task && mode === "on") await db.release(task.id); };
    try {
      await page.addInitScript(() => {
        // A camera or microphone asked for is noted and refused: never given here.
        const md = navigator.mediaDevices;
        if (md) md.getUserMedia = () => { window.__askedCamera = true; return Promise.reject(new DOMException("refused", "NotAllowedError")); };
      });
      const resp = await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => null);
      await page.waitForTimeout(400);
      c.opened++;
      const snap = await snapshot(page);
      if (!resp && !snap.text) { bump(c.reasons, "would_not_open"); c.handoff++; continue; }
      const plan = planFor({ assessment: a, snap, facts, qzAnswers: resolvedQz, model: Boolean(answer), authorized });
      bump(c.kinds, plan.kind ?? a.test_kind ?? "unknown");
      // cert/assess, the rehearsal: a factual questionnaire or form is filled from the verified record and left there,
      // unsent (nothing is pressed, nothing claimed or recorded); each field's outcome is printed masked.
      if (mode === "rehearse" && plan.method !== "done" && plan.method !== "expired" && !plan.requirements?.walls?.length && plan.kind === "screening_questionnaire" && plan.ai !== "prohibited" && plan.delegation !== "prohibited") {
        const outcomes = fieldOutcomes({ snap, facts });
        // Typed only where the plan would send it (every field answered from verified facts); a form handed to the person is reported, never typed.
        if (plan.method === "fill") c.typed += await fillAnswers(page, outcomes.filter((o) => o.outcome === "filled").map((o) => ({ field: o.field, value: o.value })));
        c.rehearsed++;
        c.forms.push(...outcomeLines(c.rehearsed, outcomes));
      }
      if (plan.method === "done" || plan.method === "expired") {
        bump(c.reasons, plan.reason);
        if (mode === "on" && plan.method === "done") { await db.complete(a, { status: "completed", completed_at: now().toISOString(), completed_by: "provider_page" }); if (await db.resume(a)) c.resumed++; }
        continue;
      }
      if (plan.method === "handoff") {
        c.handoff++; bump(c.reasons, plan.reason);
        if (mode === "on") await db.handOff(a, plan);
        continue;
      }
      // Written answers (and a permitted test's items): the free model, from de-identified words only.
      for (const ans of plan.answers.filter((x) => x.by === "model")) {
        const got = await answer({ question: deidentify(ans.field.label, profile ?? {}), options: ans.field.options ?? [], resume: deidentify(resume, profile ?? {}), written: ans.written }).catch(() => null);
        if (got === null || got === undefined || got === "" || (ans.field.options?.length && !ans.field.options.includes(got))) { ans.value = undefined; }
        else ans.value = got;
      }
      if (plan.answers.some((x) => x.value === undefined)) { c.handoff++; bump(c.reasons, "model_gave_no_answer"); if (mode === "on") await db.handOff(a, { ...plan, reason: "model_gave_no_answer" }); continue; }
      bump(c.reasons, plan.reason);
      if (mode === "rehearse") { plan.method === "agent" ? c.agent++ : c.filled++; continue; }
      // The assessment's own job row, claimed: the gate's record of this send (once only, across runs and lanes).
      task = await db.taskJob(a);
      if (!task || !(await db.claim(task.id))) { task = null; bump(c.reasons, "claimed_elsewhere"); continue; }
      // Multi-page execution wired through assessexec.mjs runMultiPageSteps:
      // re-checks STOP, walls, sensitive questions, verified facts / Question Zero 2.0,
      // readback, and loop detection on every step, stopping before the final Submit press.
      const classifyControl = async () => {
        const ctrl = await submitControl(page);
        if (!ctrl) return { ctrl: null, actionKind: "none" };
        const words = String((await ctrl.innerText().catch(() => "")) || (await ctrl.getAttribute("value").catch(() => "")) || "");
        const isNext = /\b(next|continue|begin|start|proceed)\b/i.test(words) && !/\b(submit|send|finish|complete)\b/i.test(words);
        return { ctrl, actionKind: isNext ? "next" : "submit" };
      };
      let lastCtrl = null;
      let firstStepSnap = snap;
      const multi = await runMultiPageSteps({
        assessment: a,
        facts,
        qzAnswers: resolvedQz,
        model: Boolean(answer),
        authorized,
        maxPages: 8,
        maxRetries: 2,
        autopilot: () => db.autopilot(),
        readStep: async (stepIdx) => {
          const curSnap = stepIdx === 0 ? firstStepSnap : await snapshot(page);
          const { ctrl, actionKind } = await classifyControl();
          lastCtrl = ctrl;
          return { snap: curSnap, actionKind };
        },
        fillStep: async (answers) => {
          for (const ans of answers.filter((x) => x.by === "model" && x.value === undefined)) {
            const got = answer
              ? await answer({ question: deidentify(ans.field.label, profile ?? {}), options: ans.field.options ?? [], resume: deidentify(resume, profile ?? {}), written: ans.written }).catch(() => null)
              : null;
            if (got !== null && got !== undefined && got !== "" && (!ans.field.options?.length || ans.field.options.includes(got))) {
              ans.value = got;
            }
          }
          if (answers.some((x) => x.value === undefined)) return -1;
          return fillAnswers(page, answers);
        },
        verifyStep: () => verifyForm(page),
        pressNext: async () => {
          if (!lastCtrl) throw new Error("missing_next_control");
          await lastCtrl.click({ timeout: 10000 });
          await page.waitForLoadState("domcontentloaded", { timeout: 15000 }).catch(() => {});
          await page.waitForTimeout(400);
        },
      });
      c.progress.push(assessmentProgress({ assessment: a, pagesCompleted: multi.pagesCompleted, totalFieldsAnswered: multi.totalFieldsAnswered, retries: multi.retries, now: now().getTime() }));
      if (multi.pagesCompleted > 1) c.multiPage++;
      if (multi.outcome === "stopped") { c.stopped++; await giveBack(); task = null; break; }
      if (multi.outcome === "done") {
        bump(c.reasons, multi.reason);
        await giveBack(); task = null;
        await db.complete(a, { status: "completed", completed_at: now().toISOString(), completed_by: "provider_page" });
        if (await db.resume(a)) c.resumed++;
        continue;
      }
      if (multi.outcome !== "ready_to_submit") {
        c.handoff++; bump(c.reasons, multi.reason || "could_not_fill");
        await giveBack(); task = null;
        await db.handOff(a, { ...(multi.lastPlan ?? plan), reason: multi.reason || "could_not_fill" });
        continue;
      }
      const finalPlan = multi.lastPlan ?? plan;
      const finalSnap = multi.lastSnap ?? snap;
      finalPlan.method === "agent" ? c.agent++ : c.filled++;
      const control = lastCtrl ?? (await submitControl(page));
      if (!control) { c.handoff++; bump(c.reasons, "no_submit"); await giveBack(); task = null; await db.handOff(a, { ...finalPlan, reason: "no_submit" }); continue; }
      const off = await beforePress(job);
      if (off) { heldPress(job, off); c.handoff++; bump(c.reasons, "outbound_held"); await giveBack(); task = null; await db.handOff(a, { ...finalPlan, reason: "outbound_held" }); continue; }
      // closure REL (formverify.mjs): the page read back before the gate; a required field still empty is the person's, never pressed.
      if (!(await verifyForm(page)).ok) { c.handoff++; bump(c.reasons, "readback_held"); await giveBack(); task = null; await db.handOff(a, { ...finalPlan, reason: "could_not_fill" }); continue; }
      // cert/assess: STOP read again at the press itself (begin_submit reads it in the database as well).
      if ((await db.autopilot()) !== true) { c.stopped++; await giveBack(); task = null; break; }
      const verdict = await db.beginSubmit(task.id);
      bump(c.gate, verdict);
      if (verdict !== "go") { if (verdict === "stopped") c.stopped++; await giveBack(); task = null; continue; }
      await control.click({ timeout: 10000 }).catch(() => {});
      c.sent++;
      await page.waitForLoadState("domcontentloaded", { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(600);
      const after = await page.evaluate(() => document.body?.innerText?.slice(0, 8000) ?? "").catch(() => "");
      // Thanks the page already said before Submit is not a confirmation.
      const confirmed = confirmedAfter(after) && !confirmedAfter(finalSnap.text);
      confirmed ? c.confirmed++ : c.unconfirmed++;
      const at = now().toISOString();
      // The written permission the completion rests on: the invitation's, kept on the record, and the page's own words, hashed.
      let host = null;
      try { host = new URL(finalSnap.url).hostname; } catch { host = null; }
      const evidence = finalPlan.method === "agent" ? mergeEvidence(a.permission_evidence, await evidenceFrom(finalSnap.text, "provider_page", host, now())) : [];
      await db.finishJob(task.id, confirmed);
      task = null;
      await db.complete(a, { ...completionPatch({ plan: finalPlan, evidence, at, confirmed, method: finalPlan.method }), ...(finalPlan.method === "agent" ? { permission_evidence: evidence } : {}) }, finalPlan);
      if (confirmed && (await db.resume(a))) c.resumed++;
    } finally {
      await giveBack();
      await page.close().catch(() => {});
      guard.end(job);
      outboundForget(job);
    }
  }
  return { ...c, mode };
}

/**
 * cert/assess2: whether the lane may start. A rehearsal presses, records and sends nothing, so it runs with
 * autopilot off as well (as apply.mjs's hand-started rehearsal does); "on" needs autopilot on (STOP), and reads it
 * again before every item and at the press. "off" never starts.
 */
export function laneMayStart(mode, autopilotOn) {
  if (mode === "rehearse") return true;
  return mode === "on" && autopilotOn === true;
}

/** The counts as the public log prints them. */
export function laneLines(c) {
  return [
    `assessment lane (${c.mode}): open ${c.open}, considered ${c.considered}; handed to the person unopened ${c.unopened}; opened ${c.opened}`,
    `  questionnaires answered from verified facts ${c.filled}; tests completed under both written permissions ${c.agent}; sent ${c.sent} (confirmed ${c.confirmed}, unconfirmed ${c.unconfirmed}); applications resumed ${c.resumed}`,
    `  handed to the person ${c.handoff}; stopped by STOP ${c.stopped}; gate ${JSON.stringify(c.gate)}`,
    `  why ${JSON.stringify(c.reasons)}; kinds ${JSON.stringify(c.kinds)}`,
    ...(c.autopilotOff ? ["  autopilot is off: this is a rehearsal, forms are filled and nothing is sent"] : []),
    ...(c.mode === "rehearse" ? [`  rehearsal: forms filled from the record and stopped before submit ${c.rehearsed}; fields typed ${c.typed}`, ...(c.forms ?? [])] : []),
  ];
}

// ----------------------------------------------------------------------------
// The database, over its REST interface, as the signed-in person (RLS)
// ----------------------------------------------------------------------------

export async function restDb(env = process.env, fetchImpl = fetch) {
  const url = env.SUPABASE_URL;
  const anon = env.SUPABASE_ANON_KEY;
  const sign = await fetchImpl(`${url}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: anon, "Content-Type": "application/json" }, body: signInBody(env) });
  if (!sign.ok) throw new Error(`sign-in failed ${sign.status}`);
  const headers = { apikey: anon, ...(env.AP_ACT_AS ? { "x-act-as": env.AP_ACT_AS } : {}), Authorization: `Bearer ${(await sign.json()).access_token}`, "Content-Type": "application/json" };
  const req = async (path, init = {}) => {
    const r = await fetchImpl(`${url}/rest/v1/${path}`, { ...init, headers: { ...headers, Prefer: "return=representation", ...(init.headers ?? {}) } });
    if (!r.ok) return { error: r.status, rows: [] };
    const t = await r.text();
    return { error: null, rows: t ? JSON.parse(t) : [] };
  };
  const patch = (path, body) => req(path, { method: "PATCH", body: JSON.stringify(body) });
  const drop = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  return {
    autopilot: async () => (await req("profile?select=autopilot&limit=1")).rows?.[0]?.autopilot ?? null,
    profile: async () => (await req("profile?select=*&limit=1")).rows?.[0] ?? null,
    openAssessments: async () => (await req("assessments?select=id,job_id,link,source,test_kind,kind,provider_key,ai_stance,delegation,permission_evidence,executor,queued_job_id,submission,due_at,status,brief&status=in.(invited,reminded)&link=not.is.null&order=due_at.asc.nullslast&limit=50")).rows ?? [],
    taskJob: async (a) => {
      if (a.queued_job_id) { const r = await req(`jobs?select=id,status,submitted_at&id=eq.${a.queued_job_id}`); if (r.rows?.[0]) return r.rows[0]; }
      const made = await req("jobs?on_conflict=user_id,url", { method: "POST", headers: { Prefer: "return=representation,resolution=ignore-duplicates" }, body: JSON.stringify({ url: a.link, apply_url: a.link, title: "Follow-up questionnaire", company: "an employer", source: "questionnaire", remote: true, posted_at: new Date().toISOString(), score: 10, status: "queued" }) });
      const row = made.rows?.[0] ?? (await req(`jobs?select=id,status&url=eq.${encodeURIComponent(a.link)}&limit=1`)).rows?.[0];
      if (row?.id) { await patch(`assessments?id=eq.${a.id}&queued_job_id=is.null`, { queued_job_id: row.id }); a.queued_job_id ??= row.id; }
      return row ?? null;
    },
    claim: async (id) => ((await patch(`jobs?id=eq.${id}&status=eq.queued&submitted_at=is.null`, { status: "applying" })).rows?.length ?? 0) === 1,
    release: async (id) => { await patch(`jobs?id=eq.${id}&status=eq.applying&submitted_at=is.null`, { status: "queued" }); },
    beginSubmit: async (id) => { const r = await req("rpc/begin_submit", { method: "POST", body: JSON.stringify({ p_job: id, p_watched: true }) }); return r.error ? "unknown" : String(r.rows ?? "unknown"); },
    finishJob: async (id, confirmed) => { await patch(`jobs?id=eq.${id}`, confirmed ? { status: "applied", applied_at: new Date().toISOString(), help_reason: null } : { status: "needs_help", help_reason: "unconfirmed" }); },
    handOff: async (a, plan) => {
      // The questionnaire's queued job, where the hourly pass made one, is stopped too: the form engine does not open what was handed over, and the pass then keeps it the person's (form_stopped).
      if (a.queued_job_id) await patch(`jobs?id=eq.${a.queued_job_id}&status=eq.queued&submitted_at=is.null&send_hold=is.null`, { status: "skipped" });
      // The reason stays in the brief too (lane_handoff), which the hourly pass keeps and reads: it tells the member once
      // that this one was paused for them, why, and where it is (assessagent.server.ts, the paused note).
      const brief = a.brief && typeof a.brief === "object" ? a.brief : {};
      await patch(`assessments?id=eq.${a.id}&status=in.(invited,reminded)`, { executor: "person", executor_reason: String(plan.reason).slice(0, 60), brief: { ...brief, lane_handoff: { reason: String(plan.reason).slice(0, 60), at: new Date().toISOString() } } });
    },
    complete: async (a, p, plan) => {
      // The kind the page showed goes on the record with who did it (the database keeps the form engine to questionnaires, ApplyNow's agent to permitted tests).
      // The employer's stance as it is (never "permitted" where it was not stated: a written exercise or work sample is
      // done where nothing forbids it, migration 20261217100000).
      const body = drop({ ...p, ...(plan?.method === "agent" ? { ai_stance: plan.ai ?? a.ai_stance, delegation: plan.delegation ?? a.delegation, test_kind: plan.kind } : plan?.method === "fill" ? { test_kind: "screening_questionnaire" } : {}) });
      let r = await patch(`assessments?id=eq.${a.id}&status=in.(invited,reminded)`, body);
      // Before completed_by takes "agent" (20261201180000), the record says so in submission.by alone.
      if (r.error && body.completed_by === "agent") r = await patch(`assessments?id=eq.${a.id}&status=in.(invited,reminded)`, drop({ ...body, completed_by: undefined }));
      // Before 20261217100000, the database takes ApplyNow as the one who did it only with both permissions in writing:
      // a written exercise done where nothing forbade it is still recorded done (the page confirmed it), and who did it
      // stays in submission.by ("applynow_agent"), so no reminder chases what was sent.
      if (r.error && body.executor === "agent") r = await patch(`assessments?id=eq.${a.id}&status=in.(invited,reminded)`, drop({ ...body, executor: undefined, executor_reason: undefined, completed_by: body.status === "completed" ? "provider_page" : undefined }));
      return !r.error;
    },
    resume: async (a) => {
      if (!a.job_id) return false;
      const r = await patch(`jobs?id=eq.${a.job_id}&status=eq.needs_help&help_reason=eq.assessment&submitted_at=is.null&send_hold=is.null`, { status: "queued", help_reason: null, attempts: 0 });
      if (!r.rows?.length) return false;
      await patch(`assessments?id=eq.${a.id}`, { resumed_at: new Date().toISOString() });
      return true;
    },
    completedAssessments: async () => (await req("assessments?select=id,provider_key,test_kind,status,completed_at&status=eq.completed&limit=100")).rows ?? [],
    questionZeroAnswers: async () => (await req("answers?select=question_key,answer&limit=500")).rows ?? [],
  };
}

async function main() {
  const mode = laneMode(process.env.ASSESS_LANE);
  if (mode === "off") { console.log("assessment lane: off (ASSESS_LANE is not set to rehearse or on); nothing opened"); return; }
  const limit = Math.max(0, Math.min(10, Number(process.env.ASSESS_LIMIT || 3) || 3));
  const db = await restDb();
  const profile = await db.profile();
  holdToFixtures(fenceFor({ profileEmail: profile?.email }));
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  let answer = null;
  if (process.env.ASSESS_MODEL === "on") {
    const ans = await import("./answers.mjs");
    const key = ans.modelKey();
    if (key) answer = async ({ question, options, resume, written }) => {
      if (!written && options?.length) return (await ans.chooseOptions({ items: [{ question, options }], resume, apiKey: key }))?.[0] ?? null;
      return ans.generateAnswer({ question, job: { title: "the role", company: "the employer" }, resume, profile: {}, apiKey: key, maxLength: 600 });
    };
  }
  try {
    const c = await runLane({ db, context, mode, limit, profile, resume: String(profile?.resume_text ?? ""), answer });
    for (const line of laneLines(c)) console.log(line);
  } finally {
    await browser.close().catch(() => {});
  }
}

if (process.argv[1]?.endsWith("assessrun.mjs")) main().catch((e) => { console.error(`assessrun: ${String(e?.message ?? e).slice(0, 120)}`); process.exit(1); });
