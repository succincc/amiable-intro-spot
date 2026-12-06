/**
 * The dates of ONE work-experience block, from the role that block is.
 *
 * Workday reads the resume into several "Work Experience" blocks (job title,
 * company, I currently work here, From, To), often leaving a part of a date
 * empty ("To": a month and no year). The walker answered every block's date
 * boxes from the LATEST role on the resume (apply.mjs workAnswer), and ticked
 * "I currently work here" in every block when the latest role is current.
 * So a past role's To was left empty (the latest role has no end), then
 * given a date of another role: apply 46579476108, workday lane, "Error-To
 * … Invalid Date: 12/", then "Must end after start date" twice, parked.
 *
 * Here a block is answered only from the role whose employer (or, where the
 * block names none, whose title) is the block's own, and only where exactly
 * one role on the person's record is: its start and end as the person wrote
 * them; for a current role no end date at all (its block's own "I currently
 * work here" is ticked instead). No such role: nothing, and the box is left
 * for the person. A date is never taken from another role; a year with no month is January (the owner's decision,
 * 6 Dec 2026).
 * Pure but for reading the person's record (resumerecord.mjs buildRecord).
 */
import { buildRecord } from "./resumerecord.mjs";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MON = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*";
const RANGE = new RegExp(`(?:(${MON})\\.?\\s+|(\\d{1,2})\\/)?((?:19|20)\\d{2})\\s*(?:-|–|—|to|through)\\s*(?:(Present|Current|Now|Today)|(?:(${MON})\\.?\\s+|(\\d{1,2})\\/)?((?:19|20)\\d{2}))`, "i");
const monthNo = (name, num) => {
  if (num && Number(num) >= 1 && Number(num) <= 12) return Number(num);
  if (!name) return null;
  const i = MONTHS.findIndex((m) => m.toLowerCase().startsWith(String(name).toLowerCase().slice(0, 3)));
  return i < 0 ? null : i + 1;
};

/** A role's dates read from its own words: { startMonth, startYear, endMonth, endYear, current } or null. Pure. */
export function datesOf(text) {
  const m = String(text ?? "").match(RANGE);
  if (!m) return null;
  return {
    startMonth: monthNo(m[1], m[2]),
    startYear: m[3] ? Number(m[3]) : null,
    endMonth: m[4] ? null : monthNo(m[5], m[6]),
    endYear: m[4] ? null : m[7] ? Number(m[7]) : null,
    current: Boolean(m[4]),
  };
}

const LEGAL = /\b(inc|incorporated|llc|llp|lp|ltd|limited|corp|corporation|co|company|plc|the|group|holdings?)\b\.?/gi;
/** Words of a name as compared: case, punctuation and legal endings dropped. Pure. */
export const nameKey = (s) => String(s ?? "").toLowerCase().replace(/&/g, " and ").replace(/[’']/g, "").replace(LEGAL, " ").replace(/[^a-z0-9]+/g, " ").trim();
const holds = (text, key) => Boolean(key) && ` ${nameKey(text)} `.includes(` ${key} `);

/** The person's roles from their record: [{ text, ...datesOf }], the record's own order. Pure. */
export function rolesOf(record) {
  const out = [];
  for (const w of record?.work ?? []) {
    const text = [w?.name, w?.position, w?.x_dates].filter(Boolean).join(" | ");
    const d = datesOf([w?.position, w?.x_dates].filter(Boolean).join(" ")) ?? datesOf(text);
    out.push({ text, ...(d ?? { startMonth: null, startYear: null, endMonth: null, endYear: null, current: false }), dated: Boolean(d) });
  }
  return out;
}

let CACHE = { key: null, roles: [] };
/** The person's roles, read once per resume text. */
export function rolesFor(profile) {
  const key = String(profile?.resume_text ?? "");
  if (CACHE.key !== key) CACHE = { key, roles: key ? rolesOf(buildRecord(profile)) : [] };
  return CACHE.roles;
}

/**
 * The one role a block is: by its company, then (with several, or none
 * named) by its title; null unless exactly one role is it. block: { title,
 * company } as the block's own boxes hold them. Pure.
 */
export function roleForBlock(block, roles) {
  const co = nameKey(block?.company);
  const ti = nameKey(block?.title);
  if (!co && !ti) return null;
  let found = co ? roles.filter((r) => holds(r.text, co)) : roles;
  if (ti && (found.length !== 1 || !co)) found = found.filter((r) => holds(r.text, ti));
  return found.length === 1 ? found[0] : null;
}

/** Which date box of a block a label is: { end, part: "month"|"year" } or null. Pure. */
export function blockDateBox(label) {
  const l = String(label ?? "").toLowerCase();
  // A start date asked as availability, or a signing date, is never a role's.
  if (/availab|earliest|when can you|signed|signature|today/.test(l)) return null;
  const part = /datesectionmonth|\bmonth\b/.test(l) ? "month" : /datesectionyear|\byear\b/.test(l) ? "year" : null;
  if (!part) return null;
  const end = /end ?date|\bto date\b|enddate/.test(l);
  const start = /start ?date|\bfrom date\b|startdate/.test(l);
  if (!end && !start) return null;
  return { end, part };
}

/**
 * What one date box of a block takes, as a spinbutton takes it ("3",
 * "2021"), or null: no role, a current role's end, or a part the person
 * did not write. Pure.
 */
export function blockDateValue(label, role) {
  const box = blockDateBox(label);
  if (!box || !role || !role.dated) return null;
  if (box.end && role.current) return null;
  let v = box.end ? (box.part === "month" ? role.endMonth : role.endYear) : (box.part === "month" ? role.startMonth : role.startYear);
  // The owner's decision (6 Dec 2026): a role the résumé dates by the year alone ("2023 - Present") is given January
  // as its month; Workday refuses a year with no month ("Invalid Date: /2023") and the application waited. An end in
  // the start's own year takes the start's month, so the end is never before the start.
  if (v == null && box.part === "month") {
    const year = box.end ? role.endYear : role.startYear;
    if (year != null) v = box.end && role.endYear === role.startYear ? (role.startMonth ?? 1) : 1;
  }
  return v == null ? null : String(v);
}
