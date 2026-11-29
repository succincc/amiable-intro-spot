/**
 * One posting, whatever source it came from, in the queue's own terms:
 * its place (geo.mjs), its employment type (employment.mjs), its pay as a
 * range, the qualifications it asks for, and the day it went up — from a
 * date, or from words like "Posted 3 days ago".
 *
 * Only what the posting says is kept. A range not stated is null, a type
 * not named is [], a date that cannot be read is null: nothing is guessed,
 * and a posting with no date cannot pass the freshness rule (fresh.mjs)
 * downstream.
 *
 * Pure, apart from the clock it is given.
 */
import { normalizeEmployment, employmentOf } from "./employment.mjs";
import { readLocation } from "./geo.mjs";

const DAY = 86_400_000;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * A date in any of the ways postings write one, as ms; null when it is
 * none. Relative dates are counted back from `now`: "today", "just now",
 * "yesterday", "an hour ago", "3 days ago", "30+ days ago" (read as 30,
 * the least it can mean), "2 weeks ago", "a month ago".
 */
export function dateOf(value, now = Date.now()) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return value > 1e12 ? value : value > 1e9 ? value * 1000 : null;
  const s = String(value).trim().toLowerCase().replace(/\s+/g, " ");
  if (/^(today|just now|just posted|new|now)\b|posted today|\bposted (just now|moments ago)/.test(s) || /\b(moments?|seconds?|minutes?|mins?) ago\b/.test(s)) return now;
  if (/\byesterday\b/.test(s)) return now - DAY;
  const rel = s.match(/\b(an?|\d{1,3})\+?\s*(hours?|hrs?|days?|d|weeks?|wks?|months?|mos?)\s+ago\b/);
  if (rel) {
    const n = /^an?$/.test(rel[1]) ? 1 : Number(rel[1]);
    const u = rel[2];
    const ms = /^h/.test(u) ? 3_600_000 : /^(w)/.test(u) ? 7 * DAY : /^mo/.test(u) ? 30 * DAY : DAY;
    return now - n * ms;
  }
  // 2026-11-20, 2026-11-20T10:00:00Z, RFC 822, "Nov 20, 2026", "20 November 2026"
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = s.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (m) return Date.UTC(Number(m[3]), Number(m[1]) - 1, Number(m[2]));
  m = s.match(/\b([a-z]{3,9})\.? (\d{1,2}),? (\d{4})\b/);
  if (m && MONTHS.includes(m[1].slice(0, 3))) return Date.UTC(Number(m[3]), MONTHS.indexOf(m[1].slice(0, 3)), Number(m[2]));
  m = s.match(/\b(\d{1,2}) ([a-z]{3,9})\.? (\d{4})\b/);
  if (m && MONTHS.includes(m[2].slice(0, 3)) && !/^\w{3}, \d/.test(s)) return Date.UTC(Number(m[3]), MONTHS.indexOf(m[2].slice(0, 3)), Number(m[1]));
  const t = Date.parse(String(value));
  return Number.isFinite(t) ? t : null;
}

const PER = { hour: 2080, week: 52, month: 12, year: 1, day: 260 };
const unitOf = (s) => {
  const t = String(s ?? "").toLowerCase();
  if (/hour|hr\b|hourly|\/h\b/.test(t)) return "hour";
  if (/week/.test(t)) return "week";
  if (/month|mo\b/.test(t)) return "month";
  if (/\bday\b|daily|per diem/.test(t)) return "day";
  if (/year|yr|annum|annual|salary/.test(t)) return "year";
  return null;
};
const num = (s, k) => {
  const n = Number(String(s ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? (k ? n * 1000 : n) : null;
};
// Where nothing says the unit: a few dollars is by the hour, tens of thousands a year.
const guessUnit = (n) => (n === null ? null : n < 300 ? "hour" : n >= 10_000 ? "year" : null);

/**
 * Pay, as a range: { min, max, unit, currency, annual_min, annual_max, text }
 * or null. From JobPosting's baseSalary (MonetaryAmount, QuantitativeValue),
 * a feed's numbers, or words ("$18.50 - $22.00 per hour", "$65K–$80K/yr",
 * "up to $25 an hour", "Salary: 52,000 - 61,000").
 */
export function compensation(input) {
  if (input === null || input === undefined || input === "") return null;
  let min = null, max = null, unit = null, currency = "USD";
  if (typeof input === "object" && !Array.isArray(input)) {
    const v = input.value ?? input;
    currency = String(input.currency ?? v.currency ?? "USD").toUpperCase();
    unit = unitOf(v.unitText ?? input.unitText ?? input.unit);
    if (typeof v === "number" || typeof v === "string") min = max = num(v);
    else {
      min = num(v.minValue ?? v.value ?? input.min);
      max = num(v.maxValue ?? v.value ?? input.max);
    }
    if (min === null && max === null) return null;
  } else {
    const s = String(input).replace(/–|—/g, "-");
    const r = s.match(/(?:\$|usd\s?)\s?(\d[\d,]*(?:\.\d{1,2})?)\s*(k)?\s*(?:-|to)\s*(?:\$|usd\s?)?\s?(\d[\d,]*(?:\.\d{1,2})?)\s*(k)?/i)
      ?? s.match(/(?:salary|pay|wage|rate|compensation)[^0-9$]{0,20}(\d[\d,]*(?:\.\d{1,2})?)\s*(k)?\s*(?:-|to)\s*(\d[\d,]*(?:\.\d{1,2})?)\s*(k)?/i);
    if (r) {
      min = num(r[1], r[2] || r[4]);
      max = num(r[3], r[4]);
    } else {
      const one = s.match(/(?:\$|usd\s?)\s?(\d[\d,]*(?:\.\d{1,2})?)\s*(k)?/i);
      if (!one) return null;
      min = max = num(one[1], one[2]);
      if (/\bup to\b/i.test(s)) min = null;
      else if (/\b(from|starting at|at least|minimum)\b/i.test(s)) max = null;
    }
    unit = unitOf(s.slice(s.search(/\d/)));
    if (/€|eur\b/i.test(s)) currency = "EUR";
    else if (/£|gbp\b/i.test(s)) currency = "GBP";
  }
  if (min !== null && max !== null && min > max) [min, max] = [max, min];
  unit ??= guessUnit(max ?? min);
  if ((min ?? max) === null || (max ?? min) <= 0) return null;
  const mult = unit ? PER[unit] : null;
  const money = (n) => (n === null ? null : unit === "hour" ? `$${n.toFixed(2).replace(/\.00$/, "")}` : `$${Math.round(n).toLocaleString("en-US")}`);
  const text = `${min !== null && max !== null && min !== max ? `${money(min)} - ${money(max)}` : min === null ? `up to ${money(max)}` : max === null ? `from ${money(min)}` : money(min)}${unit ? ` per ${unit}` : ""}${currency !== "USD" ? ` (${currency})` : ""}`;
  return {
    min, max, unit, currency,
    annual_min: mult && min !== null && currency === "USD" ? Math.round(min * mult) : null,
    annual_max: mult && max !== null && currency === "USD" ? Math.round(max * mult) : null,
    text,
  };
}

const QUAL_HEAD = /^\s*(?:#+\s*)?(minimum |basic |required |preferred |desired )?(qualifications?|requirements?|what you(?:'|’)ll need|what we(?:'|’)re looking for|who you are|skills(?: and experience)?|experience(?: and education)?|education(?: and experience)?|knowledge,? skills,? (?:and|&) abilities|you have|must haves?)\s*:?\s*$/i;
const NEXT_HEAD = /^\s*(?:#+\s*)?(responsibilities|duties|what you(?:'|’)ll do|about (?:us|the (?:role|team|company))|benefits|perks|compensation|pay|salary|how to apply|equal (?:employment )?opportunity|eeo|physical (?:demands|requirements)|working conditions|schedule|location)\b[^\n]{0,40}:?\s*$/i;

/**
 * The qualifications a posting asks for, as its own text: JobPosting's
 * qualifications / experienceRequirements / educationRequirements / skills
 * fields where they are given, else the section of the description under a
 * "Qualifications" or "Requirements" heading. Null where neither says.
 */
export function qualificationsOf(p = {}, description = "") {
  const parts = [];
  const take = (v) => {
    if (!v) return;
    if (Array.isArray(v)) return v.forEach(take);
    if (typeof v === "object") return take(v.description ?? v.name ?? v.credentialCategory ?? (v.monthsOfExperience ? `${v.monthsOfExperience} months of experience` : null));
    const t = String(v).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (t && !parts.includes(t)) parts.push(t);
  };
  take(p.qualifications);
  take(p.experienceRequirements);
  take(p.educationRequirements);
  take(p.skills);
  if (parts.length) return parts.join("\n").slice(0, 4000);
  const lines = String(description ?? "").split(/\n/);
  let on = false;
  const got = [];
  for (const line of lines) {
    if (QUAL_HEAD.test(line)) { on = true; continue; }
    if (on && NEXT_HEAD.test(line)) break;
    if (on && line.trim()) got.push(line.trim());
    if (got.length >= 40) break;
  }
  return got.length ? got.join("\n").slice(0, 4000) : null;
}

const clean = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/**
 * A raw posting from any reader, normalised:
 *
 *   raw   { title, url, apply_url, company, location, country, remote,
 *           posted, closes, description, employment, salary (text or
 *           object), salary_min, salary_max, salary_unit, qualifications,
 *           id, ats, source, source_kind, employer_domain }
 *
 * Returns { title, company, url, apply_url, location, remote, place (geo's
 * reading), posted_at, posted_how, closes_at, employment_type, salary,
 * qualifications, description, ids, ats, source, source_kind } or null
 * where it has no title or no address.
 */
export function normalizePosting(raw, { now = Date.now() } = {}) {
  const title = clean(raw?.title, 200);
  const url = String(raw?.url ?? "").trim();
  if (!title || !/^https?:\/\//i.test(url)) return null;
  const description = String(raw?.description ?? "").slice(0, 20_000);
  const location = clean(raw?.location, 300) || null;
  const where = [location, raw?.country && !/^(us|usa|united states)$/i.test(raw.country) && location && !location.includes(raw.country) ? raw.country : null].filter(Boolean).join(", ") || location;
  const remote = raw?.remote === true || /\b(remote|telecommute|work from home)\b/i.test(`${location ?? ""} ${title}`);
  const place = readLocation(where, { title, description, remote });
  const postedMs = dateOf(raw?.posted, now);
  const closesMs = dateOf(raw?.closes, now);
  const posted_how = postedMs === null ? null : /ago|today|yesterday|just|moment/i.test(String(raw?.posted)) ? "relative" : "date";
  // Open-data portals write the type as one letter: F, P.
  const letter = { F: "full time", P: "part time", T: "temporary", S: "seasonal", C: "contract" }[String(raw?.employment ?? "").trim().toUpperCase()];
  let types = normalizeEmployment(letter ?? raw?.employment ?? "");
  if (!types.length) types = employmentOf({ title, description });
  const pay = raw?.salary && typeof raw.salary === "object" ? compensation(raw.salary)
    : raw?.salary_min != null || raw?.salary_max != null ? compensation({ min: raw.salary_min, max: raw.salary_max, unit: raw.salary_unit })
    : compensation(raw?.salary) ?? compensation(description.match(/[^\n]{0,60}\$\s?\d[\d,.]*\s*k?\s*(?:-|–|to)?\s*\$?\s?[\d,.]*\s*k?[^\n]{0,30}/i)?.[0] ?? null);
  const qualifications = typeof raw?.qualifications === "string" ? raw.qualifications.slice(0, 4000) : qualificationsOf(raw?.qualifications ? { qualifications: raw.qualifications } : raw?.jsonld ?? {}, description);
  return {
    title, company: clean(raw?.company, 120) || null, url, apply_url: String(raw?.apply_url ?? url),
    location: where ? where.slice(0, 300) : null, remote, place,
    posted_at: postedMs !== null && postedMs <= now + DAY ? new Date(postedMs).toISOString() : null, posted_how,
    closes_at: closesMs !== null ? new Date(closesMs).toISOString() : null,
    employment_type: types, salary: pay, qualifications, description,
    ids: [raw?.id].filter((x) => x !== null && x !== undefined && String(x).trim()).map(String),
    ats: raw?.ats ?? null, source: raw?.source ?? null, source_kind: raw?.source_kind ?? null, employer_domain: raw?.employer_domain ?? null,
  };
}

/** A JobPosting block (schema.org) as a raw posting for normalizePosting. */
export function rawFromJobPosting(p, pageUrl, employer = null) {
  const places = [].concat(p?.jobLocation ?? []).map((l) => {
    const a = l?.address ?? l ?? {};
    if (typeof a === "string") return a;
    return [a.addressLocality, a.addressRegion].filter(Boolean).join(", ");
  }).filter(Boolean);
  const country = [].concat(p?.jobLocation ?? []).map((l) => { const c = l?.address?.addressCountry; return typeof c === "string" ? c : c?.name; }).find(Boolean) ?? null;
  const org = typeof p?.hiringOrganization === "string" ? p.hiringOrganization : p?.hiringOrganization?.name;
  let url = pageUrl;
  try { if (p?.url) url = new URL(String(p.url), pageUrl).toString(); } catch { /* the page's own address */ }
  const id = typeof p?.identifier === "object" ? p.identifier?.value ?? p.identifier?.name : p?.identifier;
  const html = String(p?.description ?? "").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  const description = html.replace(/<(br|\/p|\/li|\/div|\/h\d)\s*\/?>/gi, "\n").replace(/<li[^>]*>/gi, "• ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  return {
    title: p?.title ?? p?.name, url, apply_url: p?.directApply === false ? null : url, company: org ?? employer,
    location: places.join("; "), country, remote: /telecommute|remote/i.test(String(p?.jobLocationType ?? "")) || undefined,
    posted: p?.datePosted ?? null, closes: p?.validThrough ?? null, description,
    employment: [].concat(p?.employmentType ?? []).join(", "), salary: p?.baseSalary ?? p?.estimatedSalary ?? null,
    qualifications: null, jsonld: p, id: id ?? null,
  };
}
