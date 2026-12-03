/**
 * priorwindow.mjs: prior employment asked within a time window ("Have you worked for X in the last 12 months?";
 * Operation Assurance, agent REC3, 3 Dec 2026).
 *
 * windowOf reads the window off the question: { months, rest } where `rest` is the question without it, or null.
 * Only "in / within / during / over the last / past / previous N months / years" (a number in figures or words, or
 * none: "the past year"), once, in the question itself (before its question mark). Anything else about time ("since
 * 2019", "before 2020", "in the next") is not a window here and the question is read as it stands.
 *
 * monthsOf reads a work-history date as the range of months it may stand for: "2017-06" one month, "2017" its
 * twelve, "Mar 2023" one, "present" open; null where it cannot be read.
 *
 * Pure. The answer itself is answerpath.mjs deducePriorWindow's.
 */
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, eighteen: 18, "twenty four": 24, "twenty-four": 24, thirty: 30, "thirty six": 36, "thirty-six": 36 };
const WINDOW = /\s*,?\s*\b(?:in|within|during|over)\s+the\s+(?:last|past|previous|prior)\s+(?:(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|eighteen|twenty[- ]four|thirty|thirty[- ]six)\s+)?(months?|years?)\b/i;

export function windowOf(question) {
  const raw = String(question ?? "").replace(/\s+/g, " ").trim();
  const at = raw.indexOf("?");
  const head = at >= 0 ? raw.slice(0, at) : raw;
  const m = head.match(WINDOW);
  if (!m) return null;
  // Once only: a second window, or a window with any other time ("since", "before", "after", a year), is not read.
  const rest = head.replace(WINDOW, "");
  if (WINDOW.test(rest) || /\b(since|before|after|until|between|next|from|(19|20)\d\d)\b/i.test(head)) return null;
  const n = m[1] ? (/^\d+$/.test(m[1]) ? Number(m[1]) : WORDS[m[1].toLowerCase()] ?? null) : 1;
  if (!n || n > 600) return null;
  const months = /^year/i.test(m[2]) ? n * 12 : n;
  return { months, rest: `${rest.trim()}${at >= 0 ? raw.slice(at) : "?"}` };
}

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const idx = (y, m) => y * 12 + (m - 1);

/** A date on a work history as { first, last } month indexes (year * 12 + month - 1), { open: true } for "present", or null. */
export function monthsOf(d) {
  const t = String(d ?? "").trim().toLowerCase();
  if (!t) return null;
  if (/^(present|current|currently|now|today|ongoing|to date|till date)$/.test(t)) return { open: true };
  let m = t.match(/^((?:19|20)\d\d)-(\d{1,2})(?:-\d{1,2})?$/);
  if (m) { const v = idx(Number(m[1]), Number(m[2])); return Number(m[2]) >= 1 && Number(m[2]) <= 12 ? { first: v, last: v } : null; }
  m = t.match(/^(\d{1,2})\/((?:19|20)\d\d)$/);
  if (m) { const v = idx(Number(m[2]), Number(m[1])); return Number(m[1]) >= 1 && Number(m[1]) <= 12 ? { first: v, last: v } : null; }
  m = t.match(/^([a-z]{3,9})\.?\s+((?:19|20)\d\d)$/);
  if (m && MON[m[1].slice(0, m[1] === "sept" ? 4 : 3)]) { const v = idx(Number(m[2]), MON[m[1].slice(0, m[1] === "sept" ? 4 : 3)]); return { first: v, last: v }; }
  m = t.match(/^((?:19|20)\d\d)$/);
  if (m) return { first: idx(Number(m[1]), 1), last: idx(Number(m[1]), 12) };
  return null;
}

/**
 * Whether the work at an employer, by the end dates of its entries, falls inside the window that starts `months`
 * before `now`: "inside" (a job there ends in it or goes on), "outside" (every one ended at least a month before it
 * starts), or null (a date not read, or one too close to tell). Pure.
 */
export function windowSays(ends = [], months, now = new Date()) {
  if (!ends.length) return null;
  const start = idx(now.getUTCFullYear(), now.getUTCMonth() + 1) - months;
  let outside = true;
  for (const e of ends) {
    const r = monthsOf(e);
    if (!r) return null;
    if (r.open || r.first >= start) return "inside";
    if (!(r.last < start - 1)) outside = false;
  }
  return outside ? "outside" : null;
}
