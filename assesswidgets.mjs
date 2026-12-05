// assesswidgets.mjs: reads and fills an assessment page however it is drawn (owner, 5 Dec 2026: "make it adaptable
// and able to handle everything"). The lane (assessrun.mjs) used to see plain <input>, <select> and <textarea> on the
// main page only, so the forms employers use most for follow-up questionnaires came back "nothing to answer":
//
//   - Google Forms and Microsoft Forms draw their choices as clickable boxes (role=radio, role=checkbox) and their
//     dropdowns as role=listbox lists, and their Next and Submit as role=button;
//   - Typeform shows a welcome screen with a Start button, then one question at a time with choice buttons and "OK";
//   - many careers sites put the form inside an <iframe>;
//   - written answers may be a rich text box (contenteditable), and a work sample may ask for a file.
//
// Here every frame is read; each field and each choice is marked on the page (data-ap-key, data-ap-opt) so that the
// fill finds exactly what was read; choices are told apart however they are drawn; a file asked for is made as a PDF
// from the written answer (or the resume, where a resume is asked for); a field is read back after it is filled.
// What is answered, and whether anything is, stays assessexec.mjs planFor's decision: this only reads and types.
//
// A Start or Begin is pressed only on a questionnaire's welcome screen (introAllowed), never on a test of the person.

const SKIP_WORDS = /\b(back|previous|cancel|sign in|log ?in|save (?:for|and) later|clear (?:form|all)|start recording|print|skip|exit|close)\b/i;
const SUBMIT_WORDS = /\b(submit|send|finish|complete|done)\b/i;
const NEXT_WORDS = /\b(next|continue|ok|proceed|go on|onward|save and continue)\b/i;
const START_WORDS = /\b(start|begin|get started|let'?s go|take the survey|take the questionnaire)\b/i;
const DECK_WORDS = /^(me|not me|like me|not like me|that'?s me|that'?s not me|this is me|this is not me)$/i;

/** In the page (one frame): every field and choice, however drawn, marked so the fill finds it again. */
function readFrameInPage(prefix) {
  const vis = (e) => {
    if (!e) return false;
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && s.opacity !== "0";
  };
  const text = (e) => (e?.innerText ?? e?.textContent ?? "").replace(/\s+/g, " ").trim();
  const byIds = (ids) => String(ids ?? "").split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map(text).join(" ").trim();
  const nameOf = (e) => e.getAttribute("aria-label") || byIds(e.getAttribute("aria-labelledby")) || "";
  const QUESTION = "[role=heading], h1, h2, h3, h4, h5, legend, label, [class*=question i], [class*=title i], [data-qa*=question i], [data-testid*=question i]";
  const questionFor = (e) => {
    const own = nameOf(e);
    if (own) return own;
    for (let p = e.parentElement, d = 0; p && d < 7; p = p.parentElement, d++) {
      for (const h of p.querySelectorAll(QUESTION)) {
        if (e.contains(h) || h.contains(e)) continue;
        const t = text(h);
        if (t && t.length <= 400) return t;
      }
    }
    return "";
  };
  const optLabel = (o) => o.getAttribute("aria-label") || o.getAttribute("data-value") || text(o) || o.value || "";
  let n = 0;
  const mark = (e) => {
    const k = `${prefix}-${++n}`;
    e.setAttribute("data-ap-key", k);
    return `[data-ap-key="${k}"]`;
  };
  const markOpt = (o, i, k) => o.setAttribute("data-ap-opt", `${k}:${i}`);
  const required = (e, label) => e.required === true || e.getAttribute("aria-required") === "true" || /\*\s*$/.test(label) || /\(required\)/i.test(label);
  const fields = [];
  const seen = new Set();

  // Native radio and checkbox groups (a hidden input with a visible label counts: drawn boxes over real inputs).
  const groups = new Map();
  for (const e of document.querySelectorAll("input[type=radio], input[type=checkbox]")) {
    const lab = (e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`)) || e.closest("label");
    if (!vis(e) && !vis(lab)) continue;
    const name = e.name || e.getAttribute("aria-describedby") || "";
    if (e.type === "checkbox" && !e.closest("fieldset") && !name) {
      // A lone checkbox: an agreement or a yes.
      const label = text(lab) || questionFor(e);
      fields.push({ key: mark(e), kind: "native", type: "checkbox", tag: "input", label, options: [], required: required(e, label), multiple: false });
      continue;
    }
    const gk = `${e.type}:${name}`;
    if (!groups.has(gk)) {
      const fs = e.closest("fieldset");
      const label = (fs && fs.querySelector("legend") && text(fs.querySelector("legend"))) || questionFor(e.closest("[role=radiogroup], [role=group]") ?? e.parentElement?.parentElement ?? e);
      const f = { key: `${gk}`, kind: "native-group", name, type: e.type, tag: "input", label, options: [], required: required(e, label), multiple: e.type === "checkbox", optKey: `${prefix}-g${groups.size + 1}` };
      groups.set(gk, f);
      fields.push(f);
    }
    const f = groups.get(gk);
    markOpt(e, f.options.length, f.optKey);
    if (lab) markOpt(lab, f.options.length, `${f.optKey}L`);
    f.options.push(text(lab) || e.value || "");
    seen.add(e);
  }

  // Native text boxes, text areas, selects, files and sliders.
  for (const e of document.querySelectorAll("input, select, textarea")) {
    if (seen.has(e)) continue;
    const type = (e.type || e.tagName).toLowerCase();
    if (/^(hidden|submit|button|image|reset|radio|checkbox)$/.test(type)) continue;
    if (type !== "file" && !vis(e)) continue;
    if (type === "file" && !vis(e) && !vis(e.closest("label")) && !vis(e.parentElement)) continue;
    const label =
      (e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`) && text(document.querySelector(`label[for="${CSS.escape(e.id)}"]`))) ||
      nameOf(e) || text(e.closest("label")) || questionFor(e) || e.getAttribute("placeholder") || e.name || "";
    fields.push({
      key: mark(e),
      kind: type === "file" ? "file" : type === "range" ? "slider" : "native",
      id: e.id,
      name: e.name,
      type,
      tag: e.tagName.toLowerCase(),
      label,
      required: required(e, label),
      multiple: e.multiple,
      options: e.tagName === "SELECT" ? [...e.options].map((o) => o.text.trim()).filter((t) => t && !/^(select|choose)\b/i.test(t)) : [],
    });
  }

  // Drawn choices: role=radio / role=checkbox (Google Forms, Microsoft Forms), and choice buttons (aria-pressed:
  // Typeform and its like), grouped by their group, or else by their common parent.
  const drawnGroups = new Map();
  for (const o of document.querySelectorAll("[role=radio]:not(input), [role=checkbox]:not(input), button[aria-pressed], [role=button][aria-pressed], [role=option][aria-selected]:not([role=listbox] *)")) {
    if (!vis(o)) continue;
    const role = o.getAttribute("role");
    const multi = role === "checkbox";
    const group = o.closest("[role=radiogroup], [role=group], [role=list], [role=listbox], fieldset") ?? o.parentElement;
    if (!group) continue;
    let f = drawnGroups.get(group);
    if (!f) {
      const label = questionFor(group);
      f = { key: mark(group), kind: "drawn", type: multi ? "checkbox" : "radio", tag: "input", label, options: [], required: required(group, label), multiple: multi || group.getAttribute("aria-multiselectable") === "true", optKey: `${prefix}-d${drawnGroups.size + 1}` };
      drawnGroups.set(group, f);
      fields.push(f);
    }
    markOpt(o, f.options.length, f.optKey);
    f.options.push(optLabel(o));
  }

  // Drawn lists: role=listbox (options in the page) and role=combobox (options appear once it is opened).
  for (const lb of document.querySelectorAll("[role=listbox]")) {
    if (lb.closest("[data-ap-key]") && lb.closest("[data-ap-key]") !== lb) continue;
    if (!vis(lb) && !vis(lb.parentElement)) continue;
    const opts = [...lb.querySelectorAll("[role=option]")];
    const label = questionFor(lb);
    fields.push({ key: mark(lb), kind: "listbox", type: "select", tag: "select", label, required: required(lb, label), multiple: false, options: opts.map(optLabel).filter((t) => t && !/^(select|choose)\b/i.test(t)) });
  }
  for (const cb of document.querySelectorAll("[role=combobox]:not(input):not(select)")) {
    if (!vis(cb) || cb.hasAttribute("data-ap-key")) continue;
    const label = questionFor(cb);
    fields.push({ key: mark(cb), kind: "combo", type: "select", tag: "select", label, required: required(cb, label), multiple: false, options: [] });
  }

  // Rich text boxes: written answers drawn as editable text.
  for (const r of document.querySelectorAll("[contenteditable=''], [contenteditable=true], [role=textbox]:not(input):not(textarea)")) {
    if (!vis(r) || r.hasAttribute("data-ap-key") || r.closest("[data-ap-key]")) continue;
    const label = questionFor(r);
    fields.push({ key: mark(r), kind: "rich", type: "textarea", tag: "textarea", label, required: required(r, label), multiple: false, options: [] });
  }

  // A deck of cards answered "Me" or "Not Me" (Traitify and its like): the card's title and its two buttons.
  let deck = null;
  {
    const words = (e) => text(e) || e.getAttribute("aria-label") || e.value || "";
    const btns = [...document.querySelectorAll("button, [role=button], input[type=button], a")].filter(vis);
    const me = btns.find((b) => /^(me|like me|that'?s me|this is me)$/i.test(words(b).trim()));
    const notMe = btns.find((b) => /^(not me|not like me|that'?s not me|this is not me)$/i.test(words(b).trim()));
    if (me && notMe) {
      const top = Math.min(me.getBoundingClientRect().top, notMe.getBoundingClientRect().top);
      // The title: the nearest short heading above the buttons (never the instructions' own).
      const heads = [...document.querySelectorAll("h1, h2, h3, h4, [role=heading], [class*=caption i], [class*=title i]")]
        .filter(vis)
        .filter((h) => !h.contains(me) && h.getBoundingClientRect().top < top)
        .map((h) => ({ h, t: text(h) }))
        .filter((x) => x.t && x.t.length <= 60 && !/^(instructions|before you begin|how will this work)/i.test(x.t));
      heads.sort((x, y) => y.h.getBoundingClientRect().top - x.h.getBoundingClientRect().top);
      const img = [...document.querySelectorAll("img[alt]")].filter(vis).map((i) => i.getAttribute("alt").trim()).find((t) => t && t.length <= 60);
      const title = heads[0]?.t || img || "";
      const modal = [...document.querySelectorAll("[role=dialog], [class*=modal i], [class*=instructions i]")].some((d) => vis(d) && /instructions|before you begin|let'?s go/i.test(text(d)));
      deck = { title, me: mark(me), notMe: mark(notMe), modal };
    }
  }

  return {
    url: location.href,
    text: document.body?.innerText?.slice(0, 20000) ?? "",
    deck,
    fields,
    password: [...document.querySelectorAll("input[type=password]")].some(vis),
    media: Boolean(window.__askedCamera),
    timer: Boolean(document.querySelector("[data-timer], .timer, #timer, [role=timer]")),
  };
}

/** Every frame of the page, read: the main page's text first, then each frame's; fields carry their frame. */
export async function readPage(page, { visibleCaptcha = null } = {}) {
  const frames = page.frames();
  const out = { url: page.url(), text: "", fields: [], password: false, media: false, timer: false, frames: 0, deck: null };
  for (let i = 0; i < frames.length && i < 8; i++) {
    const fr = frames[i];
    const got = await fr.evaluate(readFrameInPage, `f${i}`).catch(() => null);
    if (!got) continue;
    out.frames++;
    if (i === 0) out.url = got.url;
    out.text += (out.text ? "\n" : "") + got.text;
    out.password ||= got.password;
    out.media ||= got.media;
    out.timer ||= got.timer;
    if (got.deck && !out.deck) out.deck = { ...got.deck, frame: i, frameUrl: fr.url() };
    for (const f of got.fields) out.fields.push({ ...f, frame: i, frameUrl: fr.url() });
  }
  out.text = out.text.slice(0, 30000);
  out.fields = out.fields.slice(0, 120);
  out.captcha = visibleCaptcha ? await visibleCaptcha(page).catch(() => false) : false;
  return out;
}

const norm = (s) => String(s ?? "").toLowerCase().replace(/[​-‍﻿]/g, "").replace(/[^a-z0-9$%+]+/g, " ").trim();

/** The option that is the answer: the same words, else one that begins with them, else one that holds them. Pure. */
export function pickOption(options = [], value) {
  const v = norm(value);
  if (!v) return -1;
  const o = options.map(norm);
  let i = o.findIndex((x) => x === v);
  if (i < 0) i = o.findIndex((x) => x.startsWith(v) || v.startsWith(x) && x.length >= 2);
  if (i < 0) i = o.findIndex((x) => x.includes(v) || (v.includes(x) && x.length >= 3));
  return i;
}

function frameOf(page, f) {
  const frames = page.frames();
  return frames.find((fr) => fr.url() === f.frameUrl && frames.indexOf(fr) === f.frame) ?? frames.find((fr) => fr.url() === f.frameUrl) ?? frames[f.frame] ?? page.mainFrame();
}

/** A PDF of plain text, made in the person's own browser context (no service). */
export async function textPdf(context, title, body) {
  const p = await context.newPage();
  try {
    const esc = (s) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
    await p.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>body{font:11pt/1.45 Georgia,serif;margin:0.9in;color:#111}h1{font-size:13pt;margin:0 0 14pt}p{margin:0 0 9pt;white-space:pre-wrap}</style></head><body><h1>${esc(title)}</h1>${String(body ?? "").split(/\n{2,}/).map((x) => `<p>${esc(x)}</p>`).join("")}</body></html>`);
    return await p.pdf({ format: "Letter", printBackground: false });
  } finally {
    await p.close().catch(() => {});
  }
}

/**
 * Types the answers into the page, each into the field it was read from, however drawn. Returns how many went in.
 * An answer is { field, value }; a file answer's value is { name, mimeType, buffer }.
 */
export async function fillFields(page, answers) {
  let n = 0;
  for (const a of answers) {
    const f = a.field;
    const fr = frameOf(page, f);
    try {
      if (f.kind === "native-group" || f.kind === "drawn") {
        const want = (Array.isArray(a.value) ? a.value : [a.value]).map((v) => pickOption(f.options, v)).filter((i) => i >= 0);
        if (!want.length) continue;
        let hit = 0;
        for (const i of want) {
          const opt = fr.locator(`[data-ap-opt="${f.optKey}:${i}"]`).first();
          const lab = fr.locator(`[data-ap-opt="${f.optKey}L:${i}"]`).first();
          const on = await opt.evaluate((e) => e.checked === true || e.getAttribute("aria-checked") === "true" || e.getAttribute("aria-pressed") === "true" || e.getAttribute("aria-selected") === "true").catch(() => false);
          if (on) { hit++; continue; }
          if (await opt.isVisible().catch(() => false)) await opt.click({ timeout: 5000 });
          else if (await lab.count()) await lab.click({ timeout: 5000 });
          else await opt.click({ timeout: 5000, force: true });
          hit++;
        }
        if (hit) n++;
      } else if (f.kind === "listbox") {
        const box = fr.locator(f.key).first();
        await box.click({ timeout: 5000 });
        await page.waitForTimeout(250);
        const i = pickOption(f.options, a.value);
        const wanted = i >= 0 ? f.options[i] : String(a.value);
        const opt = fr.locator("[role=option]").filter({ hasText: wanted }).filter({ visible: true }).last();
        if (await opt.count()) await opt.click({ timeout: 5000 });
        else await fr.locator(`${f.key} [role=option]`).filter({ hasText: wanted }).first().click({ timeout: 5000, force: true });
        n++;
      } else if (f.kind === "combo") {
        const box = fr.locator(f.key).first();
        await box.click({ timeout: 5000 });
        await page.keyboard.type(String(a.value), { delay: 15 });
        await page.waitForTimeout(300);
        const opt = fr.locator("[role=option]").filter({ hasText: String(a.value) }).filter({ visible: true }).first();
        if (await opt.count()) await opt.click({ timeout: 5000 });
        else await page.keyboard.press("Enter");
        n++;
      } else if (f.kind === "rich") {
        const box = fr.locator(f.key).first();
        await box.click({ timeout: 5000 });
        await page.keyboard.press(process.platform === "darwin" ? "Meta+A" : "Control+A");
        await page.keyboard.insertText(String(a.value));
        n++;
      } else if (f.kind === "file") {
        if (!a.value?.buffer) continue;
        await fr.locator(f.key).first().setInputFiles(a.value, { timeout: 10000 });
        n++;
      } else if (f.tag === "select") {
        const el = fr.locator(f.key).first();
        const i = pickOption(f.options, a.value);
        await el.selectOption({ label: i >= 0 ? f.options[i] : String(a.value) }, { timeout: 5000 });
        n++;
      } else if (f.type === "checkbox") {
        if (a.value === true || /^(yes|true|i agree|agree)$/i.test(String(a.value))) await fr.locator(f.key).first().check({ timeout: 5000, force: true });
        n++;
      } else {
        await fr.locator(f.key).first().fill(String(a.value), { timeout: 5000 });
        n++;
      }
    } catch {
      /* not typed: counted as not filled, and the plan's count says so */
    }
  }
  return n;
}

/** What each answered field now holds, read back from the page: { ok, missing } (missing: how many did not keep). */
export async function readBack(page, answers) {
  let missing = 0;
  for (const a of answers) {
    const f = a.field;
    const fr = frameOf(page, f);
    const kept = await (async () => {
      if (f.kind === "native-group" || f.kind === "drawn") {
        const want = (Array.isArray(a.value) ? a.value : [a.value]).map((v) => pickOption(f.options, v)).filter((i) => i >= 0);
        for (const i of want) {
          const st = await fr.locator(`[data-ap-opt="${f.optKey}:${i}"]`).first().evaluate((e) => ({ checked: e.checked === true, aria: e.getAttribute("aria-checked") ?? e.getAttribute("aria-pressed") ?? e.getAttribute("aria-selected") })).catch(() => null);
          // A drawn choice with no state of its own to read is taken as kept (the page is the judge at Submit).
          if (st && !st.checked && st.aria !== null && st.aria !== "true") return false;
        }
        return want.length > 0;
      }
      if (f.kind === "file") return (await fr.locator(f.key).first().evaluate((e) => e.files?.length ?? 0).catch(() => 0)) > 0;
      if (f.kind === "listbox" || f.kind === "combo") {
        const shown = await fr.locator(f.key).first().evaluate((e) => (e.innerText || e.getAttribute("aria-label") || "").replace(/\s+/g, " ")).catch(() => "");
        return norm(shown).includes(norm(String(a.value)).slice(0, 12)) || norm(shown).length > 0;
      }
      if (f.kind === "rich") return norm(await fr.locator(f.key).first().innerText().catch(() => "")).includes(norm(String(a.value)).slice(0, 20));
      if (f.type === "checkbox") return true;
      const v = await fr.locator(f.key).first().evaluate((e) => (e.tagName === "SELECT" ? e.options[e.selectedIndex]?.text ?? "" : e.value ?? "")).catch(() => "");
      return norm(v).includes(norm(String(a.value)).slice(0, 20)) || (f.tag === "select" && norm(v).length > 0);
    })();
    if (!kept) missing++;
  }
  return { ok: missing === 0, missing };
}

/**
 * The control that leads on, in any frame: { frame, locator, words, actionKind: "next" | "submit" | "start" } or null.
 * Buttons of every kind (button, input, role=button, a link drawn as one); never Back, Cancel, Sign in, Save for later.
 */
export async function findControl(page, { allowStart = false } = {}) {
  const found = [];
  for (const fr of page.frames().slice(0, 8)) {
    const loc = fr.locator("button, input[type=submit], input[type=button], [role=button], a[class*=button i], a[class*=btn i]");
    const count = Math.min(await loc.count().catch(() => 0), 60);
    for (let i = 0; i < count; i++) {
      const el = loc.nth(i);
      if (!(await el.isVisible().catch(() => false))) continue;
      if (await el.evaluate((e) => e.disabled === true || e.getAttribute("aria-disabled") === "true" || e.hasAttribute("aria-pressed")).catch(() => true)) continue;
      const words = String((await el.innerText().catch(() => "")) || (await el.getAttribute("value").catch(() => "")) || (await el.getAttribute("aria-label").catch(() => "")) || "").replace(/\s+/g, " ").trim();
      if (!words || words.length > 40 || SKIP_WORDS.test(words) || DECK_WORDS.test(words)) continue;
      const kind = SUBMIT_WORDS.test(words) ? "submit" : NEXT_WORDS.test(words) ? "next" : START_WORDS.test(words) ? "start" : null;
      if (!kind) continue;
      found.push({ frame: fr, locator: el, words, actionKind: kind });
    }
  }
  const rank = { next: 0, submit: 1, start: 2 };
  const usable = found.filter((c) => c.actionKind !== "start" || allowStart).sort((a, b) => rank[a.actionKind] - rank[b.actionKind]);
  // Next before Submit where a page has both (a wizard's last-but-one page shows both on some forms; Next is safe).
  return usable[0] ?? null;
}

/**
 * Whether a welcome screen's Start may be pressed: a questionnaire, a written exercise or a work sample, or a page that
 * says it is a survey or a form of questions and nothing about a test. Never a test of the person. Pure.
 */
export function introAllowed(kind, text, { style = null } = {}) {
  if (["screening_questionnaire", "written_questions", "work_sample"].includes(kind)) return true;
  if (kind === "personality") return Boolean(style);
  if (kind !== "unknown") return false;
  const t = String(text ?? "");
  return /\b(questionnaire|survey|form|a few (?:quick )?questions|application questions|questions about)\b/i.test(t) && !/\b(test|exam|quiz|timed|timer|reasoning|aptitude|cognitive|personality|video|record)\b/i.test(t);
}

/**
 * Signs in with the account ApplyNow made or used on this site when it applied (site_accounts: the employer's own
 * password, never the member's ApplyNow password): the email or user name, then the password, on one screen or two.
 * Returns true where it typed and pressed; whether it worked is read from the page after (the lane reads it again).
 * A code sent by email or text, or a human check, is never answered here: that is the member's.
 */
export async function signIn(page, account) {
  if (!account?.email || !account?.password) return false;
  const visibleIn = async (fr, sel) => {
    const l = fr.locator(sel).filter({ visible: true });
    return (await l.count().catch(() => 0)) ? l.first() : null;
  };
  const USER = "input[type=email], input[autocomplete=username], input[autocomplete=email], input[name*=email i], input[id*=email i], input[name*=user i], input[id*=user i], input[name*=login i], input[type=text]";
  const PRESS = /^(sign ?in|log ?in|continue|next|submit|sign on)$/i;
  const press = async (fr, near) => {
    const btns = fr.locator("button, input[type=submit], [role=button]").filter({ visible: true });
    const n = Math.min(await btns.count().catch(() => 0), 30);
    for (let i = 0; i < n; i++) {
      const b = btns.nth(i);
      const words = String((await b.innerText().catch(() => "")) || (await b.getAttribute("value").catch(() => "")) || "").replace(/\s+/g, " ").trim();
      if (PRESS.test(words)) { await b.click({ timeout: 8000 }); return true; }
    }
    if (near) { await near.press("Enter").catch(() => {}); return true; }
    return false;
  };
  for (let round = 0; round < 2; round++) {
    for (const fr of page.frames().slice(0, 8)) {
      const pw = await visibleIn(fr, "input[type=password]");
      const user = await visibleIn(fr, USER);
      if (pw) {
        if (user) await user.fill(String(account.email), { timeout: 5000 }).catch(() => {});
        await pw.fill(String(account.password), { timeout: 5000 });
        await press(fr, pw);
        await page.waitForLoadState("domcontentloaded", { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(1200);
        return true;
      }
      // Two screens: the email first, then the password.
      if (user && round === 0) {
        await user.fill(String(account.email), { timeout: 5000 }).catch(() => {});
        if (await press(fr, user)) {
          await page.waitForLoadState("domcontentloaded", { timeout: 15000 }).catch(() => {});
          await page.waitForTimeout(900);
          break;
        }
      }
    }
  }
  return false;
}

/** Whether the page asks for a code sent by email or text, or from an app: never typed here. Pure. */
export function asksForCode(text) {
  return /\b(verification|security|one[- ]time|authentication|confirmation) code\b|\benter the (?:\d-digit |six-digit )?code\b|\b(two|2)[- ](?:step|factor)\b|\bauthenticator app\b/i.test(String(text ?? ""));
}
