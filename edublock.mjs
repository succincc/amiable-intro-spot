/**
 * edublock.mjs: the date boxes of an EDUCATION block, from the education the record holds.
 *
 * A form's education block asks "End date year" (Greenhouse: school--0, degree--0, end-date-month-0,
 * end-date-year-0) in the same words as a work-experience block does. The applier answered any "end date year" from
 * the latest role on the resume (apply.mjs workAnswer), so a degree finished in 2018 was sent as finished in the
 * year the last job ended (fixture "profile controls"; production stops "end date month/year end-date-month-n").
 *
 * Here a date box that belongs to an education block (the nearest school or degree box comes before it, with no
 * company or job-title box between: blockKindInPage) is answered only from that education entry's own line on the
 * resume: a year the line states (the last one as the end, the first as the start only where two are stated), a
 * month only where the line names it beside that year. Anything else is left empty: a date is never made up and
 * never taken from a job. Pure but for the page probe, which reads and types nothing.
 */
const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const HEADING = /^(experience|work experience|professional experience|employment( history)?|work history|skills|technical skills|summary|profile|objective|certifications?|licen[cs]es?|projects?|awards?|references|training|volunteer( experience)?|languages|interests)\s*:?$/i;

/** The education entries a resume states, one per line under its Education heading: [{ line, dates: [{ month, year }] }]. Pure. */
export function educationOf(resumeText) {
  const lines = String(resumeText ?? "").split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim());
  const at = lines.findIndex((l) => /^education( and training| & training)?\s*:?$/i.test(l));
  if (at < 0) return [];
  const out = [];
  for (const l of lines.slice(at + 1)) {
    if (!l) continue;
    if (HEADING.test(l)) break;
    if (/^[-•*]/.test(l)) continue;
    const dates = [];
    for (const m of l.matchAll(/(?:\b([A-Za-z]{3,9})\.?\s+|\b(\d{1,2})\/)?\b((?:19|20)\d{2})\b/g)) {
      const name = String(m[1] ?? "").toLowerCase().slice(0, 3);
      const month = MON.includes(name) ? MON.indexOf(name) + 1 : m[2] && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? Number(m[2]) : null;
      dates.push({ month, year: Number(m[3]) });
    }
    out.push({ line: l, dates });
  }
  return out;
}

/**
 * The school an education entry names, where it is not a university or college (resumeread.mjs parseSchoolFromResume
 * reads those): "High School Diploma, Example High School, 2019" names "Example High School". Only under the resume's
 * own Education heading, and only the part of the line that names a school and is not the diploma itself; null where
 * the line names none. (The end-to-end test's own person: the school box left empty on every form.) Pure.
 */
export function schoolOf(resumeText, index = 0) {
  const e = educationOf(resumeText)[index];
  if (!e) return null;
  const parts = e.line.split(/\s+-\s+|\s*(?:\||•|·|–|—|,)\s*/).map((x) => x.trim()).filter(Boolean);
  const name = parts.find((b) => /\b(university|college|school|institute|academy|polytechnic|seminary|conservatory)\b/i.test(b) && !/\b(diploma|degree|ged|certificate|graduated?|equivalen\w*)\b/i.test(b) && !/^(high school|secondary school|grade school|middle school)$/i.test(b));
  return name && name.length > 3 && name.length < 90 ? name : null;
}

/** Which date box a label is: { end, part } or null (the same reading as workblock.mjs blockDateBox). Pure. */
export function eduDateBox(label) {
  const l = String(label ?? "").toLowerCase();
  if (/availab|earliest|when can you|signed|signature|today/.test(l)) return null;
  const part = /\bmonth\b/.test(l) ? "month" : /\byear\b/.test(l) ? "year" : null;
  if (!part) return null;
  const end = /end ?date|\bto date\b|enddate|graduat|complet/.test(l);
  const start = /start ?date|\bfrom date\b|startdate/.test(l);
  if (!end && !start) return null;
  return { end, part };
}

/** What a date box of education entry `index` takes ("2018", "5"), or null where the record does not state it. Pure. */
export function eduDateValue(label, entries, index = 0) {
  const box = eduDateBox(label);
  const e = (entries ?? [])[index];
  if (!box || !e || !e.dates.length) return null;
  // One date on the line is when it ended (a graduation year); a start is stated only by two.
  const d = box.end ? e.dates[e.dates.length - 1] : e.dates.length >= 2 ? e.dates[0] : null;
  if (!d) return null;
  const v = box.part === "month" ? d.month : d.year;
  return v == null ? null : String(v);
}

/**
 * Runs in the page: the block a date box belongs to, by the nearest box before it in the form: "education" (a
 * school, degree or field-of-study box first), "experience" (a company or job-title box first), or null; and
 * which education entry it is (how many school boxes come before it, less one).
 */
export function blockKindInPage(n) {
  const said = (x) => {
    const lab = x.id ? document.querySelector('label[for="' + CSS.escape(x.id) + '"]') : null;
    return `${x.id || ""} ${x.getAttribute("name") || ""} ${x.getAttribute("data-automation-id") || ""} ${x.getAttribute("aria-label") || ""} ${lab ? lab.innerText : ""}`.toLowerCase();
  };
  const all = Array.from((n.form ?? document).querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]), select, textarea"));
  const i = all.indexOf(n);
  if (i < 0) return null;
  const EDU = /school|universit|college|institution|degree|field.?of.?study|discipline|\bmajor\b|educat/;
  const JOB = /job.?title|position|\btitle\b|company|employer|organi[sz]ation/;
  let kind = null;
  for (let j = i - 1; j >= 0 && i - j <= 14; j--) {
    const t = said(all[j]);
    if (EDU.test(t)) { kind = "education"; break; }
    if (JOB.test(t)) { kind = "experience"; break; }
  }
  if (kind !== "education") return kind ? { kind } : null;
  const schools = all.slice(0, i).filter((x) => /school|universit|college|institution/.test(said(x))).length;
  return { kind, index: Math.max(0, schools - 1) };
}
