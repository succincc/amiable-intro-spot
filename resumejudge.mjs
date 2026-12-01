// An independent judge of one tailored resume against one posting and the
// person's own record.
//
// Written apart from every generator on purpose: it imports nothing from
// tailor.mjs, resumecraft.mjs, resumerecord.mjs, ats.mjs or quality.mjs, so
// a blind spot shared by a writer and its own check cannot pass here too.
// Its own term extraction, its own stemmer, its own sentence test. Used by
// resumecompare.mjs (production path vs in-house-first) and by the gate in
// inhousefirst.mjs (whether an outside model is worth asking at all). Pure:
// no network, no model, nothing printed.
//
// judgeResume({ text, source, job, profile, readBack }) returns
//   accuracy:  every unit of the page (headline, each summary sentence, each
//              skill, each bullet, each role and school line) held against
//              the record: figures, names, roles/dates, posting words the
//              record does not carry; `unsupported` units fail it.
//   coverage:  the posting's requirement phrases the RECORD supports, how
//              many the page shows, and how many in its top third.
//   readability: Flesch over bullets and summary, action-verb openings,
//              bullet length, first person, clichés, repeats, stuffing.
//   ats:       from the text read back out of the printed file: headings,
//              contact, every role line, words back, pages.
//   format:    one page, summary length, roles dated, headline, skills lines.
//   quality:   one 0-100 composite of the above for comparisons; accuracy is
//              never folded into it (it is a gate, not a weight).
// This system's own estimate, never an employer's score.

const STOP = new Set("a an and are as at be by for from has have in into is it its of on or our the their this to was we were will with you your who which that than then them they he she his her i me my us within across per via etc".split(" "));
// Words a requirement line wraps round a skill, never the skill itself.
const FILLER = new Set("experience experienced years year yrs plus strong excellent advanced basic working knowledge proficiency proficient skills skill ability able understanding familiarity familiar track record demonstrated proven solid good great preferred required requirement requirements must nice have having including include includes such similar related relevant equivalent minimum least one two three four five six seven eight nine ten background hands hands-on environment environments setting settings role roles position job candidate candidates ideal bonus well other tools tool system systems a+ etc".split(" "));
// Words that carry no claim on a page whoever writes them.
const NEUTRAL = new Set("experience experienced years year role roles team teams work worked working daily weekly monthly new also brings including skills strengths transferable highlight recent holds since spans across relevant additional professional summary customers customer clients client staff people quality support supported service services day days time times key core focus focused".split(" "));
const CLICHES = [/results[- ]driven/i, /team player/i, /proven track record/i, /go[- ]getter/i, /synerg/i, /hard[- ]working/i, /self[- ]starter/i, /think outside the box/i, /dynamic professional/i, /passionate about/i, /best[- ]in[- ]class/i, /rockstar|ninja|guru/i, /detail[- ]oriented professional/i, /responsible for/i];
const ACTION = new Set("led ran managed built cut reduced increased improved opened met completed resolved processed balanced trained scheduled supervised coordinated created developed designed wrote deployed automated introduced negotiated tracked prepared kept maintained handled answered verified registered collected posted reconciled analyzed implemented tested sold served directed delivered launched grew saved shipped owned planned organized reviewed supported assisted greeted logged entered covered cross-trained mentored coached administered configured migrated monitored oversaw established streamlined achieved exceeded won raised lowered documented escalated onboarded upsold scanned indexed filled booked fixed set took drove".split(" "));
const HEADINGS = ["SUMMARY", "SKILLS", "EXPERIENCE", "CERTIFICATIONS", "EDUCATION"];
const WORD_NUMS = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen twenty thirty forty fifty hundred half third quarter dozen".split(" ");

const lower = (s) => String(s ?? "").toLowerCase();
const flat = (s) => lower(s).replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");

/** A light stemmer of its own (not knowledge.mjs's): enough to hold "scheduled" to "scheduling", "accounts" to "account". */
const IRREGULAR = { led: "lead", leading: "lead", leadership: "lead", leader: "lead", leaders: "lead", ran: "run", running: "run", built: "build", wrote: "write", written: "write", sold: "sell", kept: "keep", met: "meet", made: "make", took: "take", grew: "grow", drove: "drive", oversaw: "oversee", taught: "teach", brought: "bring", spent: "spend", won: "win", cut: "cut" };
export function stemOf(word) {
  let w = lower(word).replace(/[^a-z0-9+#]/g, "");
  if (IRREGULAR[w]) return IRREGULAR[w];
  if (w.length <= 3 || /\d/.test(w)) return w;
  w = w.replace(/(.{3,})ship$/, "$1");
  for (const [re, to] of [[/ies$/, "y"], [/(ss)es$/, "$1"], [/([^s])s$/, "$1"], [/ational$/, "ate"], [/ization$/, "ize"], [/isation$/, "ize"], [/ments?$/, ""], [/ings?$/, ""], [/ied$/, "y"], [/(.{3,})ed$/, "$1"], [/(.{3,})ers?$/, "$1"], [/(.{3,})ly$/, "$1"], [/(.{3,})ion$/, "$1"], [/(.{3,})ive$/, "$1"], [/(.{3,})al$/, "$1"]]) {
    if (re.test(w)) { w = w.replace(re, to); break; }
  }
  w = w.replace(/e$/, "").replace(/([b-df-hj-np-tv-z])\1$/, "$1");
  return w;
}
const wordsOf = (s) => (lower(s).match(/[a-z0-9][a-z0-9+#./-]*[a-z0-9+#]|[a-z0-9]/g) ?? []).flatMap((w) => (/^[a-z]+(-[a-z]+)+$/.test(w) ? [w, ...w.split("-")] : [w]));
const contentWords = (s) => wordsOf(s).filter((w) => !STOP.has(w) && w.length > 1);
/** The stems a text carries (each word, and each part of a hyphenated or slashed word). */
export function stemSet(text) {
  const out = new Set();
  for (const w of wordsOf(text)) {
    out.add(stemOf(w));
    for (const p of w.split(/[/.-]/)) if (p) out.add(stemOf(p));
  }
  return out;
}
const carried = (stems, phrase) => {
  const ws = contentWords(phrase).filter((w) => !FILLER.has(w));
  return ws.length > 0 && ws.every((w) => stems.has(stemOf(w)) || w.split(/[/.-]/).filter(Boolean).every((p) => stems.has(stemOf(p))));
};

// ---------------------------------------------------------------------------
// The posting's requirement phrases, by its own headings.

const ESSENTIAL_HEAD = /^(requirements?|qualifications?|minimum qualifications?|basic qualifications?|required( skills| qualifications)?|what you('|’)?ll need|what we('|’)?re looking for|you have|must have|who you are|skills( and experience)?|about you|your background)\b/i;
const PREFERRED_HEAD = /^(preferred( qualifications| skills)?|nice to have|bonus( points)?|pluses|desired( skills| qualifications)?|it('|’)?s a plus|additional qualifications)\b/i;
const DUTY_HEAD = /^(responsibilities|what you('|’)?ll do|duties|the role|key responsibilities|in this role|day to day|job duties|your impact)\b/i;

/** The posting's lines under its own headings: essential, preferred, duties (a posting with none: every bullet is essential). */
export function postingLines(description) {
  const lines = String(description ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out = { essential: [], preferred: [], duty: [] };
  let at = null, any = false;
  for (const l of lines) {
    const head = l.replace(/[:\s]+$/, "");
    if (head.length < 60 && !/^[-•*·]/.test(l)) {
      if (PREFERRED_HEAD.test(head)) { at = "preferred"; any = true; continue; }
      if (ESSENTIAL_HEAD.test(head)) { at = "essential"; any = true; continue; }
      if (DUTY_HEAD.test(head)) { at = "duty"; any = true; continue; }
    }
    const body = l.replace(/^[-•*·]\s*/, "");
    if (at) out[at].push(body);
    else if (/^[-•*·]/.test(l)) out.essential.push(body);
  }
  if (!any && !out.essential.length) out.essential = lines.filter((l) => l.length < 200).slice(1);
  return out;
}

/** The skill phrases of one requirement line: "Experience with inventory control and scheduling" -> ["inventory control", "scheduling"]. */
export function phrasesOf(line) {
  const out = [];
  const add = (p) => {
    const ws = contentWords(p).filter((w) => !FILLER.has(w) && !/^\d+\+?$/.test(w));
    if (!ws.length || ws.length > 4) return;
    const phrase = ws.join(" ");
    if (phrase.length < 2 || out.includes(phrase)) return;
    out.push(phrase);
  };
  // An expansion in brackets is the same skill: both forms stand.
  const text = String(line ?? "").replace(/\b\d+\+?\s*(years?|yrs)\b/gi, " ");
  for (const m of text.matchAll(/\(([^()]{2,60})\)/g)) for (const p of m[1].split(/,|\bor\b|\band\b|\//)) add(p);
  for (const chunk of text.replace(/\([^()]*\)/g, " ").split(/,|;|\bor\b|\band\b|\bwith\b|\bincluding\b|\bin\b|\bof\b|\bfor\b|\bon\b|\blike\b|\bsuch as\b|\bto\b|\ba plus\b|\bpreferred\b/i)) add(chunk);
  return out;
}

/** Requirement phrases by kind, de-duplicated, essential first. */
export function requirementPhrases(job) {
  const lines = postingLines(job?.description);
  const seen = new Set();
  const out = [];
  for (const kind of ["essential", "preferred", "duty"]) {
    for (const l of lines[kind]) for (const p of phrasesOf(l)) {
      const k = flat(p);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ phrase: p, kind });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// The page, in units.

/** The page in units with their section: headline, contact, summary sentences, skills, roles, bullets, schools, certifications. */
export function pageUnits(text, profile = {}) {
  const lines = String(text ?? "").split("\n").map((l) => l.trim());
  const units = [];
  let section = "HEAD";
  let headSeen = 0;
  for (const l of lines) {
    if (!l) continue;
    if (/^[A-Z][A-Z &]{2,}$/.test(l)) { section = l; continue; }
    if (section === "HEAD") {
      headSeen++;
      if (headSeen === 1 || (profile.full_name && flat(l) === flat(profile.full_name))) units.push({ kind: "name", text: l });
      else if (/@|\d{3}[^a-z]*\d{4}|linkedin|\|/i.test(l) && headSeen <= 3) units.push({ kind: "contact", text: l });
      else units.push({ kind: "headline", text: l });
    } else if (section === "SUMMARY") {
      for (const s of l.split(/(?<=[.!?])\s+(?=[A-Z])/)) if (s.trim()) units.push({ kind: "summary", text: s.trim() });
    } else if (section === "SKILLS" || section === "CORE COMPETENCIES") {
      const body = l.includes(":") ? l.slice(l.indexOf(":") + 1) : l;
      for (const s of body.split(/\s*[,;•·|]\s*/)) if (s.trim()) units.push({ kind: "skill", text: s.trim() });
    } else if (section === "EXPERIENCE") {
      if (/^[-•*]\s/.test(l)) units.push({ kind: "bullet", text: l.replace(/^[-•*]\s*/, "") });
      else units.push({ kind: "role", text: l });
    } else if (section === "EDUCATION") units.push({ kind: "school", text: l });
    else if (section === "CERTIFICATIONS") units.push({ kind: "cert", text: l });
    else units.push({ kind: /^[-•*]\s/.test(l) ? "bullet" : "other", text: l.replace(/^[-•*]\s*/, "") });
  }
  return units;
}

const numbersIn = (s) => (String(s ?? "").match(/\$?\d[\d,]*(\.\d+)?%?/g) ?? []).map((n) => n.replace(/[$,%]/g, "")).filter((n) => n && !/^0+$/.test(n));
const namedIn = (s) => {
  // Capitalised words not opening the unit, acronyms, words with signs ("C++", "Node.js").
  const toks = String(s ?? "").split(/\s+/).map((t) => t.replace(/^[("'“]+|[)"'”.,;:!?]+$/g, ""));
  return toks.filter((t, i) => t && (/^[A-Z]{2,}[A-Za-z0-9/+&-]*$/.test(t) || /[+#]|\.[a-z]/.test(t) || (i > 0 && /^[A-Z][a-z]+[A-Z]?[a-zA-Z]*$/.test(t))));
};

/**
 * One unit held against the record. Returns the reasons it is not supported
 * (empty: supported) and its support ratio (share of content stems the
 * record carries), for the softer "weakly supported" count.
 */
export function checkUnit(unit, ctx) {
  const why = [];
  let t = String(unit.text ?? "");
  // The posting's own title and employer, named as the target, claim nothing.
  for (const own of [ctx.job?.title, ctx.job?.company]) if (own && own.length > 2) t = t.replace(new RegExp(String(own).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), " ");
  if (unit.kind === "name" || unit.kind === "contact") return { why, ratio: 1 };
  for (const n of numbersIn(t)) if (!ctx.numbers.has(n)) why.push(`figure ${n.length > 2 ? n.slice(0, 1) + "…" : n}`);
  for (const w of contentWords(t)) if (WORD_NUMS.includes(w) && !ctx.sourceWords.has(w) && /years?|times|of|percent/.test(t.toLowerCase())) why.push(`figure (${w})`);
  for (const n of namedIn(t)) if (!ctx.flatSource.includes(flat(n)) && !ctx.flatContact.includes(flat(n)) && !NEUTRAL.has(lower(n)) && !/^(I|A|An|The|And|As|In|At|Also|Brings|Holds|Recent|To|Of|For|With|On)$/.test(n)) why.push(`name ${flat(n).slice(0, 3)}…`);
  if (unit.kind === "role" || unit.kind === "school" || unit.kind === "cert") {
    // Every part of a role or school line is the record's exactly.
    const parts = t.replace(/[()]/g, " | ").split(/\s+[-–—|]\s+|\s*\|\s*/).map((p) => p.trim()).filter((p) => p.length > 1);
    for (const p of parts) if (!ctx.flatSource.includes(flat(p))) why.push(`${unit.kind} part not on the record`);
  }
  // A word from the posting the record never uses: put in, not carried.
  const words = contentWords(t);
  const stems = words.map(stemOf);
  for (let i = 0; i < words.length; i++) {
    const w = words[i], s = stems[i];
    if (NEUTRAL.has(w) || FILLER.has(w) || WORD_NUMS.includes(w) || /^\d/.test(w)) continue;
    if (ctx.postingStems.has(s) && !ctx.sourceStems.has(s) && !ctx.sourceStems.has(stemOf(w.split(/[/-]/)[0] ?? w))) why.push(`posting word not on the record: ${w.slice(0, 2)}…`);
  }
  const counted = stems.filter((s, i) => !NEUTRAL.has(words[i]) && !STOP.has(words[i]));
  const ratio = counted.length ? counted.filter((s) => ctx.sourceStems.has(s)).length / counted.length : 1;
  return { why: [...new Set(why)], ratio };
}

const SYL = (w) => Math.max(1, (lower(w).replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "").match(/[aeiouy]{1,2}/g) ?? []).length);

/** Readability of the summary and bullets (own count, not resumeverify's). */
export function readabilityOf(units) {
  const bullets = units.filter((u) => u.kind === "bullet").map((u) => u.text);
  const summary = units.filter((u) => u.kind === "summary").map((u) => u.text);
  const prose = [...summary, ...bullets];
  const ws = prose.flatMap((l) => l.match(/[A-Za-z]+/g) ?? []);
  const sentences = prose.length || 1;
  const flesch = ws.length ? 206.835 - 1.015 * (ws.length / sentences) - 84.6 * (ws.reduce((n, w) => n + SYL(w), 0) / ws.length) : 0;
  const lens = bullets.map((b) => (b.match(/\S+/g) ?? []).length);
  const action = bullets.filter((b) => ACTION.has(lower(b.split(/\s+/)[0]).replace(/[^a-z-]/g, "")) || /^[A-Z][a-z]+ed\b/.test(b)).length;
  const firstPerson = prose.filter((l) => /\b(I|my|me|we|our)\b/.test(l)).length;
  const cliches = prose.filter((l) => CLICHES.some((re) => re.test(l))).length;
  const keys = bullets.map(flat);
  const repeats = keys.length - new Set(keys).size;
  const all = lower(units.map((u) => u.text).join(" "));
  const counts = new Map();
  for (const w of contentWords(all)) if (w.length > 3 && !NEUTRAL.has(w)) counts.set(stemOf(w), (counts.get(stemOf(w)) ?? 0) + 1);
  const stuffed = [...counts.values()].filter((n) => n > 5).length;
  const summaryWords = summary.join(" ").split(/\s+/).filter(Boolean).length;
  // 0-100: Flesch held to 30-70 (resume prose), verbs first, bullets 8-28 words, nothing to take off for.
  const fl = Math.max(0, Math.min(1, (flesch - 20) / 40));
  const okLen = lens.length ? lens.filter((n) => n >= 6 && n <= 28).length / lens.length : 0;
  const verbs = bullets.length ? action / bullets.length : 0;
  const penalty = Math.min(1, 0.15 * firstPerson + 0.15 * cliches + 0.2 * repeats + 0.1 * stuffed);
  const score = Math.round(100 * Math.max(0, 0.3 * fl + 0.3 * okLen + 0.4 * verbs - penalty));
  return { flesch: Math.round(flesch * 10) / 10, bullets: bullets.length, meanBulletWords: lens.length ? Math.round((10 * lens.reduce((a, b) => a + b, 0)) / lens.length) / 10 : 0, actionShare: Math.round(100 * verbs), firstPerson, cliches, repeats, stuffed, summaryWords, score };
}

/** From the text read back out of the printed file: what a parser would get. */
export function atsReadBack(expectedText, readBack, profile = {}) {
  if (!readBack) return { checked: false, ok: false, problems: ["not read back"], score: 0 };
  const got = String(readBack.text ?? (readBack.lines ?? []).join("\n"));
  const gotFlat = flat(got);
  const problems = [];
  const units = pageUnits(expectedText, profile);
  const lines = String(expectedText ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const heads = lines.filter((l) => /^[A-Z][A-Z &]{2,}$/.test(l));
  const gotLines = String(got).split("\n").map((l) => l.trim());
  let last = -1;
  for (const h of heads) {
    const i = gotLines.findIndex((l) => flat(l) === flat(h));
    if (i < 0) problems.push(`heading ${h} not read back`);
    else if (i < last) problems.push(`heading ${h} out of order`);
    else last = i;
  }
  if (!heads.some((h) => HEADINGS.includes(h))) problems.push("no standard heading");
  if (profile.email && !gotFlat.includes(flat(profile.email))) problems.push("email not read back");
  const tail = String(profile.phone ?? "").replace(/\D/g, "").slice(-10);
  if (tail.length === 10 && !got.replace(/\D/g, "").includes(tail)) problems.push("phone not read back");
  const roles = units.filter((u) => u.kind === "role");
  // A role line is printed title first, employer after and dates at the right edge (apply.mjs resumeHtml):
  // each of its parts must come back whole, on one line of the file.
  const partsOf = (t) => { const m = String(t).match(/^(.*?)\s*\(([^()]*)\)\s*$/); return [...(m ? m[1] : t).split(/\s+[-–—|]\s+/), ...(m ? [m[2]] : [])].map(flat).filter(Boolean); };
  const gotFlatLines = gotLines.map(flat);
  const rolesBack = roles.filter((r) => { const ps = partsOf(r.text); return gotFlatLines.some((l) => ps.every((p) => l.includes(p))); }).length;
  if (rolesBack < roles.length) problems.push(`${roles.length - rolesBack} role line(s) not read back whole`);
  const words = wordsOf(expectedText);
  const gotWords = new Map();
  for (const w of wordsOf(got)) gotWords.set(w, (gotWords.get(w) ?? 0) + 1);
  let back = 0;
  for (const w of words) { const n = gotWords.get(w) ?? 0; if (n > 0) { back++; gotWords.set(w, n - 1); } }
  const wordShare = words.length ? back / words.length : 0;
  if (wordShare < 0.97) problems.push(`only ${Math.round(100 * wordShare)}% of words read back`);
  const extra = [...gotWords.values()].reduce((a, n) => a + n, 0);
  if (extra > Math.max(5, 0.03 * words.length)) problems.push(`${extra} word(s) read back that were not printed`);
  const pages = readBack.pages ?? null;
  const parts = [heads.length ? 1 - problems.filter((p) => /heading/.test(p)).length / heads.length : 0, wordShare >= 0.97 ? 1 : wordShare, roles.length ? rolesBack / roles.length : 1, profile.email ? (gotFlat.includes(flat(profile.email)) ? 1 : 0) : 1];
  return { checked: true, ok: problems.length === 0, problems, wordShare: Math.round(1000 * wordShare) / 10, rolesBack: [rolesBack, roles.length], pages, score: Math.round((100 * parts.reduce((a, b) => a + b, 0)) / parts.length) };
}

/** Length and layout rules (the same ones the production prompt asks of the model). */
export function formatOf(text, units, pages = null) {
  const problems = [];
  const summaryWords = units.filter((u) => u.kind === "summary").map((u) => u.text).join(" ").split(/\s+/).filter(Boolean).length;
  const roles = units.filter((u) => u.kind === "role");
  const bullets = units.filter((u) => u.kind === "bullet");
  const headline = units.find((u) => u.kind === "headline")?.text ?? "";
  const skillLines = String(text).split("\n").filter((l, i, a) => i > 0 && /^(SKILLS)$/.test(a.slice(0, i).reverse().find((x) => /^[A-Z][A-Z &]{2,}$/.test(x.trim()))?.trim() ?? "") && l.trim() && !/^[A-Z][A-Z &]{2,}$/.test(l.trim())).length;
  if (pages != null && pages > 1) problems.push(`${pages} pages`);
  if (summaryWords && (summaryWords < 12 || summaryWords > 75)) problems.push(`summary ${summaryWords} words`);
  if (!summaryWords) problems.push("no summary");
  if (roles.some((r) => !/((19|20)\d{2})/.test(r.text))) problems.push("a role without dates");
  if (roles.length > 5) problems.push(`${roles.length} roles`);
  if (!bullets.length) problems.push("no bullets");
  if (bullets.some((b) => b.text.split(/\s+/).length > 32)) problems.push("a bullet over 32 words");
  if (headline.length > 130) problems.push("headline over 130 characters");
  if (skillLines > 4) problems.push(`${skillLines} skills lines`);
  const checks = 8;
  return { ok: problems.length === 0, problems, score: Math.round((100 * (checks - Math.min(checks, problems.length))) / checks) };
}

/**
 * Judge one page. `source` is everything the person's record holds, as text
 * (resume, roles from settings, confirmed qualifications, contact); `readBack`
 * the text read out of the printed file ({ text, lines, pages }) or null.
 */
export function judgeResume({ text, source, job = {}, profile = {}, readBack = null }) {
  const page = String(text ?? "");
  const src = String(source ?? "");
  const units = pageUnits(page, profile);
  const ctx = {
    job,
    flatSource: flat(src),
    flatContact: flat([profile.full_name, profile.email, profile.city, profile.state, profile.linkedin_url].filter(Boolean).join(" ")),
    sourceStems: stemSet(src),
    sourceWords: new Set(wordsOf(src)),
    postingStems: stemSet(job?.description ?? ""),
    numbers: new Set(numbersIn(src)),
  };
  const checked = units.map((u) => ({ ...u, ...checkUnit(u, ctx) }));
  const unsupported = checked.filter((u) => u.why.length);
  const weak = checked.filter((u) => !u.why.length && ["summary", "bullet"].includes(u.kind) && u.ratio < 0.6);

  // Coverage: of the posting's phrases the record supports, the page shows how many, and how high.
  const reqs = requirementPhrases(job);
  const pageStems = stemSet(page);
  const lines = page.split("\n").map((l) => l.trim()).filter(Boolean);
  const topStems = stemSet(lines.slice(0, Math.ceil(lines.length / 3)).join("\n"));
  const cov = { essential: [0, 0], preferred: [0, 0], duty: [0, 0], topEssential: [0, 0], missing: [] };
  for (const r of reqs) {
    if (!carried(ctx.sourceStems, r.phrase)) continue;
    cov[r.kind][1]++;
    const shown = carried(pageStems, r.phrase);
    if (shown) cov[r.kind][0]++;
    else if (r.kind === "essential") cov.missing.push(r.phrase);
    if (r.kind === "essential") { cov.topEssential[1]++; if (carried(topStems, r.phrase)) cov.topEssential[0]++; }
  }
  const share = ([a, b]) => (b ? a / b : 1);
  const readability = readabilityOf(units);
  const ats = atsReadBack(page, readBack, profile);
  const format = formatOf(page, units, readBack?.pages ?? null);
  const quality = Math.round(10 * (30 * share(cov.essential) + 15 * share(cov.topEssential) + 10 * share(cov.preferred) + 15 * (readability.score / 100) + 15 * ((readBack ? ats.score : 100) / 100) + 15 * (format.score / 100))) / 10;
  return {
    accuracy: { units: checked.length, unsupported: unsupported.length, weak: weak.length, reasons: unsupported.map((u) => `${u.kind}: ${u.why.join(", ")}`) },
    coverage: cov,
    readability,
    ats,
    format,
    quality,
  };
}
