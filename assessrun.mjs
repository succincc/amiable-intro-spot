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
import { readPage, fillFields, readBack, findControl, introAllowed, textPdf, signIn, asksForCode } from "./assesswidgets.mjs";
import { sealKeys, openPasswordsIn } from "./sealed.mjs";
import { workStyleOf, cardAnswer, styleWords } from "./workstyle.mjs";
import { fenceRefuses, holdToFixtures, fenceFor } from "./testfence.mjs";

const COUNTS = () => ({ rehearsed: 0, typed: 0, forms: [], open: 0, considered: 0, unopened: 0, opened: 0, filled: 0, agent: 0, sent: 0, confirmed: 0, unconfirmed: 0, handoff: 0, resumed: 0, stopped: 0, reused: 0, multiPage: 0, progress: [], gate: {}, reasons: {}, kinds: {} });
const bump = (o, k) => { o[k] = (o[k] ?? 0) + 1; };

/** The page's shape, read in the page: visible text, the fields with their labels and options, a password box, a camera asked for. */
export async function snapshot(page) {
  // Every frame, and every way a field is drawn (assesswidgets.mjs): plain fields, drawn choices and lists, rich text,
  // files and sliders, each marked so the fill finds it again.
  return readPage(page, { visibleCaptcha });
}

/** Types the planned answers into the page; returns how many went in. Never presses anything. */
async function fillAnswers(page, answers) {
  return fillFields(page, answers);
}

/**
 * A file the page asks for, made: the written answer as a PDF (a work sample's response), or the resume as one where a
 * resume is asked for. Made in the person's own browser context; nothing leaves the machine but the upload itself.
 */
async function prepareUploads(page, answers, resume) {
  for (const a of answers) {
    if (a.field?.kind !== "file" || (a.value && typeof a.value === "object")) continue;
    if (a.by === "resume") a.value = resume ? { name: "resume.pdf", mimeType: "application/pdf", buffer: await textPdf(page.context(), "Resume", resume) } : undefined;
    else if (typeof a.value === "string" && a.value) a.value = { name: "response.pdf", mimeType: "application/pdf", buffer: await textPdf(page.context(), "Response", a.value) };
  }
}

/**
 * A personality deck (Traitify and its like), answered card by card from the member's own work style: the card's
 * trait where it is one of theirs, else the free model matches the card against how they describe themselves (never
 * a guess: no answer, and the deck stops for them). Instructions in front of the first card are closed with their own
 * button. STOP is read before every card. { outcome: "finished" | "stopped" | "handoff", reason, answered }.
 */
async function runDeck(page, { style, answer = null, autopilot = async () => true, maxCards = 250 }) {
  let answered = 0;
  let last = null;
  let same = 0;
  let closes = 0;
  for (let i = 0; i < maxCards; i++) {
    if ((await autopilot()) !== true) return { outcome: "stopped", reason: "stop", answered };
    const snap = await snapshot(page);
    const deck = snap.deck;
    if (!deck) {
      if (!answered) return { outcome: "handoff", reason: "deck_not_found", answered };
      // The cards are done: the provider's own thanks, or results, or simply no card left.
      return { outcome: "finished", reason: confirmedAfter(snap.text) ? "deck_confirmed" : "deck_finished", answered };
    }
    if ((deck.modal || !deck.title) && closes < 3) {
      const ctl = await findControl(page, { allowStart: true });
      if (ctl && ctl.actionKind !== "submit") {
        closes++;
        await ctl.locator.click({ timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(700);
        continue;
      }
      if (!deck.title) return { outcome: "handoff", reason: "deck_card_unreadable", answered };
    }
    if (deck.title === last) {
      if (++same > 4) return { outcome: "handoff", reason: "deck_stuck", answered };
      await page.waitForTimeout(600);
      continue;
    }
    same = 0;
    let pick = cardAnswer(deck.title, style);
    if (!pick && answer) {
      const got = await answer({ question: `Does "${deck.title}" describe this person, going only by how they describe themselves?`, options: ["Me", "Not Me"], resume: styleWords(style), written: false }).catch(() => null);
      pick = got === "Me" ? "me" : got === "Not Me" ? "not_me" : null;
    }
    if (!pick) return { outcome: "handoff", reason: "deck_unmatched", answered };
    const fr = page.frames()[deck.frame] ?? page.mainFrame();
    const clicked = await fr.locator(pick === "me" ? deck.me : deck.notMe).first().click({ timeout: 8000 }).then(() => true, () => false);
    if (!clicked) return { outcome: "handoff", reason: "deck_click_failed", answered };
    answered++;
    last = deck.title;
    await page.waitForTimeout(500);
  }
  return { outcome: "handoff", reason: "deck_too_long", answered };
}

/** The control that leads on or sends, in any frame and however drawn (assesswidgets.mjs findControl). */
async function submitControl(page) {
  return (await findControl(page))?.locator ?? null;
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
  // The member's own work style (onboarding or Profile): what answers a personality questionnaire, or nothing does.
  const style = workStyleOf(profile);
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
    const first = beforeOpening(a, { authorized, styleReady: Boolean(style) });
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
      let snap = await snapshot(page);
      if (!resp && !snap.text) { bump(c.reasons, "would_not_open"); c.handoff++; continue; }
      // A sign-in first (owner, 5 Dec 2026: "handle login, likely the same as we use to apply"): the account ApplyNow
      // made or used on this site when it applied. Never in a rehearsal; never a code or a human check.
      if (mode === "on" && snap.password && typeof db.account === "function") {
        let hostKeys = [];
        try { const u = new URL(snap.url || targetUrl); const co = String(u.searchParams.get("company") ?? "").toLowerCase().replace(/[^a-z0-9_-]/g, ""); hostKeys = [co ? `${u.hostname.toLowerCase()}/${co}` : null, u.hostname.toLowerCase(), u.hostname.toLowerCase().replace(/^www\./, "")]; } catch { hostKeys = []; }
        const acct = await db.account(hostKeys).catch(() => null);
        if (acct && (await signIn(page, acct).catch(() => false))) {
          snap = await snapshot(page);
          bump(c.reasons, snap.password ? "sign_in_refused" : "signed_in");
        } else bump(c.reasons, acct ? "sign_in_not_typed" : "no_account_for_site");
      }
      if (asksForCode(snap.text)) { c.handoff++; bump(c.reasons, "verification_code"); if (mode === "on") await db.handOff(a, { reason: "verification_code" }); continue; }
      // A welcome screen with only a Start (Typeform and its like): pressed on a questionnaire, a written exercise or a
      // work sample alone (introAllowed), never on a test of the person, never where the page forbids AI or anyone
      // else, and never in a rehearsal. At most twice.
      for (let k = 0; k < 2 && mode === "on"; k++) {
        const pre = planFor({ assessment: a, snap, facts, qzAnswers: resolvedQz, model: Boolean(answer), authorized, style });
        if (pre.reason !== "nothing_to_answer" || pre.ai === "prohibited" || pre.delegation === "prohibited" || pre.requirements?.timed || !introAllowed(pre.kind, snap.text, { style })) break;
        const ctl = await findControl(page, { allowStart: true });
        if (!ctl || ctl.actionKind === "submit") break;
        await ctl.locator.click({ timeout: 10000 }).catch(() => {});
        await page.waitForLoadState("domcontentloaded", { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(600);
        snap = await snapshot(page);
        bump(c.reasons, "welcome_screen_passed");
      }
      const plan = planFor({ assessment: a, snap, facts, qzAnswers: resolvedQz, model: Boolean(answer), authorized, style });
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
      if (plan.method === "deck") {
        // A personality deck: each card answered from the member's own work style. The first answer is the send
        // (the provider keeps each as it is given), so the gate is passed before it: STOP, the daily cap, once only.
        if (mode === "rehearse") { c.agent++; bump(c.reasons, "deck_rehearsed"); continue; }
        task = await db.taskJob(a);
        if (!task || !(await db.claim(task.id))) { task = null; bump(c.reasons, "claimed_elsewhere"); continue; }
        if ((await db.autopilot()) !== true) { c.stopped++; await giveBack(); task = null; break; }
        // No form is typed before a deck's first answer, so there is nothing to read back: the gate alone (STOP, the
        // daily cap, once only) stands before it, as for every send.
        const deckVerdict = await db.beginSubmit(task.id);
        bump(c.gate, deckVerdict);
        if (deckVerdict !== "go") { if (deckVerdict === "stopped") c.stopped++; await giveBack(); task = null; continue; }
        const d = await runDeck(page, { style, answer, autopilot: () => db.autopilot() });
        c.sent++;
        bump(c.reasons, d.reason);
        c.deckCards = (c.deckCards ?? 0) + d.answered;
        const confirmed = d.outcome === "finished";
        confirmed ? c.confirmed++ : c.unconfirmed++;
        await db.finishJob(task.id, confirmed);
        task = null;
        if (d.outcome === "stopped") { c.stopped++; break; }
        if (confirmed) {
          await db.complete(a, completionPatch({ plan, evidence: [], at: now().toISOString(), confirmed: true, method: "agent" }), { ...plan, method: "agent" });
          if (await db.resume(a)) c.resumed++;
        } else await db.handOff(a, { ...plan, reason: d.reason });
        continue;
      }
      // Written answers (and a permitted test's items): the free model, from de-identified words only.
      for (const ans of plan.answers.filter((x) => x.by === "model")) {
        const got = await answer(ans.style ? { question: `How well does this statement describe the person, going only by how they describe themselves? "${ans.field.label}"`, options: ans.field.options ?? [], resume: styleWords(style), written: false } : { question: deidentify(ans.upload ? `${ans.field.label}\n\n${String(snap.text ?? "").slice(0, 1500)}` : ans.field.label, profile ?? {}), options: ans.field.options ?? [], resume: deidentify(resume, profile ?? {}), written: ans.written }).catch(() => null);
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
        const found = await findControl(page);
        if (!found) return { ctrl: null, actionKind: "none" };
        return { ctrl: found.locator, actionKind: found.actionKind === "submit" ? "submit" : "next" };
      };
      let lastCtrl = null;
      let firstStepSnap = snap;
      let lastAnswers = [];
      const multi = await runMultiPageSteps({
        assessment: a,
        facts,
        qzAnswers: resolvedQz,
        model: Boolean(answer),
        authorized,
        style,
        // One question a screen (Typeform and its like) takes a screen for each.
        maxPages: 25,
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
              ? await answer(ans.style ? { question: `How well does this statement describe the person, going only by how they describe themselves? "${ans.field.label}"`, options: ans.field.options ?? [], resume: styleWords(style), written: false } : { question: deidentify(ans.field.label, profile ?? {}), options: ans.field.options ?? [], resume: deidentify(resume, profile ?? {}), written: ans.written }).catch(() => null)
              : null;
            if (got !== null && got !== undefined && got !== "" && (!ans.field.options?.length || ans.field.options.includes(got))) {
              ans.value = got;
            }
          }
          if (answers.some((x) => x.value === undefined)) return -1;
          await prepareUploads(page, answers, resume);
          if (answers.some((x) => x.value === undefined)) return -1;
          lastAnswers = answers;
          return fillAnswers(page, answers);
        },
        // The plain fields read back by the form check, and every answered field (drawn ones too) by its own state.
        verifyStep: async () => {
          const plain = await verifyForm(page).catch(() => ({ ok: true }));
          const kept = await readBack(page, lastAnswers);
          return { ok: plain.ok !== false && kept.ok };
        },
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
      // Every frame's words: a form inside a frame says its thanks there.
      const after = (await Promise.all(page.frames().slice(0, 8).map((f) => f.evaluate(() => document.body?.innerText?.slice(0, 8000) ?? "").catch(() => "")))).join("\n");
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
  let keys;
  return {
    // The account ApplyNow made or used on this site when it applied (site_accounts, its password sealed): by the
    // site's host, or the host and its company where one portal serves many employers (Workday's ?company=).
    account: async (hostKeys = []) => {
      for (const key of hostKeys.filter(Boolean)) {
        const rows = (await req(`site_accounts?host=eq.${encodeURIComponent(key)}&select=host,email,password,status`)).rows ?? [];
        if (!rows.length) continue;
        keys ??= await sealKeys(env).catch(() => null);
        const opened = keys ? await openPasswordsIn(rows, keys).catch(() => rows) : rows;
        const usable = opened.find((r) => r.status !== "failed" && r.email && r.password && !String(r.password).startsWith("sealed:"));
        if (usable) return { email: usable.email, password: usable.password, host: usable.host };
      }
      return null;
    },
    autopilot: async () => (await req("profile?select=autopilot&limit=1")).rows?.[0]?.autopilot ?? null,
    profile: async () => (await req("profile?select=*&limit=1")).rows?.[0] ?? null,
    openAssessments: async () => (await req("assessments?select=id,job_id,link,source,test_kind,kind,provider_key,ai_stance,delegation,permission_evidence,executor,queued_job_id,submission,due_at,status,brief&status=in.(invited,reminded)&link=not.is.null&order=due_at.asc.nullslast&limit=50")).rows ?? [],
    taskJob: async (a) => {
      if (a.queued_job_id) { const r = await req(`jobs?select=id,status,submitted_at&id=eq.${a.queued_job_id}`); if (r.rows?.[0]) return r.rows[0]; }
      const made = await req("jobs?on_conflict=user_id,url&select=id", { method: "POST", headers: { Prefer: "return=representation,resolution=ignore-duplicates" }, body: JSON.stringify({ url: a.link, apply_url: a.link, title: "Follow-up questionnaire", company: "an employer", source: "questionnaire", remote: true, posted_at: new Date().toISOString(), score: 10, status: "queued" }) });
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
