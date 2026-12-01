// ============================================================================
// formintel.ts: the panel's copy of the engine's label reading (formintel.mjs
// cleanLabel, notApplicationField), so a stopped item on the Questions page
// is said the way a person reads it and a site's own search bar, newsletter
// box, cookie banner or navigation is never one (the owner's live page,
// 1 Dec 2026 11:24 PM ET: "enter search query q", "middle name middlename
// middlename", "overall result (gpa) gradeaverage gradeaverage",
// "acceptTermsAndAgreements", "application[process_information]").
//
// Pure. Held to the engine by src/lib/formintel.test.ts.
// ============================================================================

const squash = (s: unknown) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");

/** A token that is a machine name, not a word (formintel.mjs identifierToken). */
export function identifierToken(t: unknown): boolean {
  const s = String(t ?? "");
  const bare = s.replace(/[^a-z0-9]/gi, "").toLowerCase();
  const word =
    /^\d+(st|nd|rd|th|k|s|am|pm|hrs?|lbs?|yrs?|mo|wk)$/.test(bare) ||
    /^(h\d+b|w\d|i\d+|k\d+|cpr|\d+[a-z]?)$/.test(bare);
  return (
    /[a-z][A-Z]/.test(s) ||
    /[_[\]]/.test(s) ||
    /^[a-z]{2,}\.[a-z][a-z0-9.-]*$/.test(s) ||
    (!word && /[a-z]{2,}\d|\d[a-z]{2,}|^[a-z]\d+[a-z]$/i.test(bare))
  );
}

/** A token after real words that is the box's own machine name (formintel.mjs machineToken). */
export function machineToken(t: unknown): boolean {
  const s = String(t ?? "").replace(/^[("']+|[)"'?:,.;]+$/g, "");
  return (
    /[a-z][A-Z]/.test(s) ||
    /[_[\]]/.test(s) ||
    /^[a-z]{2,}\.[a-z][a-z0-9.-]*$/.test(s) ||
    /^(field|input|question|q|answer|custom|select|text|cards?)\d+[a-z]?$/i.test(s)
  );
}

export function humanizeIdentifier(text: unknown): string {
  return String(text ?? "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_[\]{}.:#-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function rawIdentifier(text: unknown): boolean {
  const t = String(text ?? "").trim();
  if (!t || /\s/.test(t)) return false;
  return identifierToken(t) || /^[a-z]{12,}$/.test(t);
}

const WRAPPER =
  /^(application|applicant|candidate|question|questions|form|field|input|custom|answers?|info|data|cards?|fields?|q)$/;

/** The words a person reads in a label (formintel.mjs cleanLabel). */
export function cleanLabel(raw: unknown): string {
  const t = String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return "";
  if (rawIdentifier(t)) {
    const words = humanizeIdentifier(t).split(" ").filter(Boolean);
    while (words.length > 1 && WRAPPER.test(words[0] ?? "")) words.shift();
    return words.join(" ");
  }
  const tokens = t.split(" ");
  const human: string[] = [];
  const seen = new Set<string>();
  for (const tok of tokens) {
    const sq = squash(tok);
    if (!sq) {
      human.push(tok);
      continue;
    }
    const words = human.map(squash).filter(Boolean);
    let echo = false;
    for (let i = 0; i < words.length && !echo; i++) {
      let acc = "";
      for (let j = i; j < words.length; j++) {
        acc += words[j];
        if (acc === sq && j > i) {
          echo = true;
          break;
        }
        if (acc.length >= sq.length) break;
      }
    }
    if (echo) continue;
    if (seen.has(sq) && (/^[a-z]{10,}$/.test(tok) || identifierToken(tok))) continue;
    if (human.length >= 1 && machineToken(tok) && human.some((h) => !identifierToken(h))) {
      seen.add(sq);
      continue;
    }
    seen.add(sq);
    human.push(tok);
  }
  const out: string[] = [];
  for (const tok of human) {
    const sq = squash(tok);
    if (
      out.length >= 2 &&
      /^[a-z]{10,}$/.test(tok) &&
      !/^[a-z]+(tion|ment|ness|ship|ance|ence|ity|ing|able|ible)s?$/.test(tok) &&
      tokens.filter((x) => squash(x) === sq).length >= 2
    )
      continue;
    out.push(tok);
  }
  return out.join(" ").replace(/\s+/g, " ").trim();
}

/** Whether a stored label is not part of the application (formintel.mjs notApplicationField, label only). */
export function notApplicationField(text: unknown): boolean {
  const k = String(text ?? "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
  if (
    /\b(enter )?(a )?search (query|term|keywords?|jobs?)\b|^search( jobs| this site| for jobs| by keyword)?\b|^keywords?( q)?$|\bsearch query q\b|^find jobs\b/.test(
      k,
    )
  )
    return true;
  if (
    /\b(newsletter|job alerts?|talent (community|network) (sign ?up|email)|subscribe (to|for)|sign up for (job )?alerts)\b/.test(
      k,
    )
  )
    return true;
  if (
    /\b(cookie|cookies)\b.*\b(accept|consent|preferences|settings|allow)\b|^(accept|reject|allow) (all )?cookies\b|\bonetrust\b/.test(
      k,
    )
  )
    return true;
  if (
    /^(language|select language|choose language|skip to (main )?content|menu|navigation)$/.test(k)
  )
    return true;
  return false;
}

/** The item as shown to the person, or "" where it is not the application's at all. */
export function personItem(raw: unknown): string {
  if (notApplicationField(raw)) return "";
  const t = cleanLabel(raw);
  return t && !notApplicationField(t) ? t : "";
}

/** "Previous employment with CVS Health or its affiliates" -> "Have you previously been employed by CVS Health or its affiliates?" (formintel.mjs priorPhraseQuestion). */
export function priorPhraseQuestion(question: unknown): string | null {
  const t = String(question ?? "")
    .replace(/[?*:]+\s*$/, "")
    .trim();
  const m =
    t.match(
      /^(?:previous|prior|former|past) (?:employment|employee|work(?:ed)?) (?:with|at|for|by) (.{2,120})$/i,
    ) ?? t.match(/^(?:previously|formerly) (?:employed|worked) (?:with|at|for|by) (.{2,120})$/i);
  if (!m) return null;
  return `Have you previously been employed by ${String(m[1]).trim()}?`;
}
