/**
 * An application's own employment section, row by row (5 Dec 2026). Greenhouse's newer form asks for each past job
 * as "company-name-0", "title-0", "start-date-month-0", "start-date-year-0", "end-date-month-0", "end-date-year-0"
 * (then -1, -2 ...). The month and year boxes were read as "when can you start?" (the person's availability), and
 * ~50 applications a night stopped on them empty. Each row is answered from the person's own work history, most
 * recent job first: its employer, its title, its start and end month and year. A job still held ends "now" (this
 * month), as the form insists on an end date. Nothing is made up: a row the record has no job for, or a date the
 * record does not hold, is no answer. Pure.
 */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Which box of which row a label names, or null: { part: company|title|start-month|start-year|end-month|end-year, row }. */
export function employmentBox(label) {
  const l = String(label ?? "").toLowerCase();
  // The row's number may be cut off a long label ("start-date-year-"): the first row then.
  let m = l.match(/\b(start|end)-date-(month|year)(?:-(\d{1,2}))?/);
  if (m) return { part: `${m[1]}-${m[2]}`, row: Number(m[3] ?? 0) };
  m = l.match(/\bcompany-name-(\d{1,2})\b/);
  if (m) return { part: "company", row: Number(m[1]) };
  m = l.match(/(?:^|\s)title-(\d{1,2})\b/);
  if (m) return { part: "title", row: Number(m[1]) };
  return null;
}

const when = (v) => {
  const s = String(v ?? "").trim();
  const m = s.match(/^(\d{4})-(\d{2})/);
  if (m) return { year: Number(m[1]), month: Number(m[2]) };
  const y = s.match(/\b(19|20)\d{2}\b/);
  return y ? { year: Number(y[0]), month: null } : null;
};

/** The person's jobs, most recent first (a job still held first, then by start). */
export function rowsByRecency(roles = []) {
  const key = (r) => {
    const s = when(r?.start_date);
    return (s?.year ?? 0) * 12 + (s?.month ?? 0);
  };
  return [...(roles ?? [])]
    .filter((r) => r && (r.company || r.title))
    .sort((a, b) => Number(!b.end_date) - Number(!a.end_date) || key(b) - key(a));
}

/**
 * The answer for one box of the employment section, or undefined where the label is not one of its boxes (the
 * caller then answers it as before). null: one of its boxes, and nothing on the record answers it.
 */
export function employmentAnswer(label, roles = [], now = new Date()) {
  const box = employmentBox(label);
  if (!box) return undefined;
  const r = rowsByRecency(roles)[box.row];
  if (!r) return null;
  if (box.part === "company") return r.company || null;
  if (box.part === "title") return r.title || null;
  const [side, unit] = box.part.split("-");
  const d = side === "start" ? when(r.start_date) : r.end_date ? when(r.end_date) : { year: now.getFullYear(), month: now.getMonth() + 1 };
  if (!d) return null;
  if (unit === "year") return String(d.year);
  return d.month ? MONTHS[d.month - 1] : null;
}
