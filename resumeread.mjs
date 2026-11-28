/**
 * Reading a resume's text for the facts a form asks: the latest role and its
 * dates, schools, field of study, a role's description. Pure functions of the
 * text, moved whole out of apply.mjs (step 2 of docs/MODULES.md); nothing in
 * them changed.
 */
import { structureResume } from "./tailor.mjs";

export const MONTHS = ["January","February","March","April","May","June",
                "July","August","September","October","November","December"];

/**
 * The most recent job, read out of the resume with no model call.
 *
 * Gemini's free tier has a DAILY cap and today's testing reached it, so the
 * model-backed reader returns nothing for the rest of the day — and a
 * feature that only works while a quota lasts is not a feature. Resumes
 * state this in a handful of shapes and the first dated block is almost
 * always the current job.
 */
/**
 * The subject the degree was in, for the education section's own box.
 *
 * "Field of Study" stopped four applications, and the resume states it on
 * the same line as the degree: "B.S. in Biology", "Bachelor of Arts,
 * Economics".
 */
export function parseFieldOfStudy(resume) {
  const text = String(resume ?? "");
  // Case-insensitive, because a resume writes "B.S." and the pattern was
  // written in lower case — it matched nothing at all until this was noticed
  // in a direct test rather than in a run.
  const patterns = [
    /\b(?:b\.?s\.?|b\.?a\.?|bachelor(?:'?s)?|master(?:'?s)?|m\.?s\.?|m\.?a\.?|associate(?:'?s)?|ph\.?d)\.?\s*(?:of science|of arts|of business administration)?\s*(?:degree)?\s*(?:in|,|:)\s+([A-Za-z][A-Za-z&' -]{2,48})/i,
    /\bmajor(?:ed)?\s*(?:in|:)\s+([A-Za-z][A-Za-z&' -]{2,48})/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (!m) continue;
    const name = m[1].replace(/\s+/g, " ").replace(/[,.;].*$/, "").trim();
    // A subject is a proper noun on a resume. Requiring that back, now the
    // pattern itself no longer can, keeps "in the" and "in a" out.
    if (!/^[A-Z]/.test(name)) continue;
    if (name.length > 2 && !/^(The|And|At|From|Progress|Candidate)\b/.test(name)) return name;
  }
  return null;
}

/**
 * What the candidate did in their most recent job, in their own words.
 *
 * A "Role Description" box on a work-history screen is answered by the
 * bullets already written under that job on the resume — and with the model
 * quota gone there is nothing else to answer it with.
 */
export function parseRoleDescription(resume) {
  const lines = String(resume ?? "").split("\n").map((l) => l.trim());

  const take = (isWanted) => {
    const out = [];
    let seen = false;
    for (const line of lines) {
      if (isWanted(line)) {
        seen = true;
        out.push(line.replace(/^[-•*\u2022]\s*/, ""));
        if (out.length >= 4) break;
      } else if (seen && !line) break;
    }
    return out.join(" ").replace(/\s+/g, " ").trim();
  };

  // Bulleted first, because that is unambiguous.
  let text = take((l) => /^[-•*\u2022]\s*\S/.test(l));

  // Not every resume uses bullet characters. Four applications stopped on
  // "role description" against a resume that simply writes its duties as
  // sentences, so take those instead: prose lines long enough to be a duty
  // and not a heading, date or contact line.
  if (text.length <= 20) {
    text = take(
      (l) =>
        l.length > 35 &&
        l.length < 300 &&
        /[a-z]{3}/.test(l) &&
        !/^[A-Z\s&]+$/.test(l) &&
        !/@|https?:|\(\d{3}\)|^\d/.test(l) &&
        !/^(experience|education|skills|summary|objective|work history)\b/i.test(l),
    );
  }

  return text.length > 20 ? text.slice(0, 900) : null;
}

/** The school named in the resume, for the education section's own box. */
export function parseSchoolFromResume(resume) {
  for (const raw of String(resume ?? "").split("\n")) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line || line.length > 90) continue;
    if (!/\b(university|college|institute of technology|polytechnic)\b/i.test(line)) continue;
    // Strip a degree, a date or a location tacked onto the same line.
    const name = line
      .split(/\s+-\s+|\s*(?:\||•|·|–|—|,|\u2013)\s*/)
      .find((b) => /\b(university|college|institute|polytechnic)\b/i.test(b));
    if (name && name.trim().length > 3) return name.trim();
  }
  return null;
}

export function parseWorkFromResume(resume) {
  const text = String(resume ?? "").replace(/\r/g, "");
  if (!text.trim()) return null;

  const MON = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*";
  const range = new RegExp(
    `(?:(${MON})\\.?\\s+)?((?:19|20)\\d{2})\\s*(?:-|–|—|to|through)\\s*` +
      `(?:(Present|Current|Now)|(?:(${MON})\\.?\\s+)?((?:19|20)\\d{2}))`,
    "i",
  );

  const lines = text.split("\n").map((l) => l.trim());
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(range);
    if (!m) continue;

    // The title and employer sit on this line beside the dates, or on the
    // line above it. Take whichever has words left once the dates are gone.
    const here = lines[i].replace(m[0], " ").replace(/[|•·,–—-]+\s*$/, "").trim();
    const above = (lines[i - 1] ?? "").trim();
    const block = here.replace(/\s{2,}/g, " ").length > 3 ? here : above;

    const bits = block
      .split(/\s*(?:\||•|·|–|—|\sat\s|,)\s*/i)
      .map((b) => b.replace(/\s+/g, " ").trim())
      .filter((b) => b.length > 1 && b.length < 80);

    const title = bits[0] ?? "";

    // The employer is beside the title, or on its own line just above or
    // below. A run read the title and left company empty, and the portal
    // stopped on it.
    let company = bits[1] ?? "";
    if (!company) {
      for (const near of [lines[i - 1], lines[i + 1], lines[i - 2]]) {
        const c = String(near ?? "").replace(range, " ").replace(/\s+/g, " ").trim();
        if (!c || c.length > 70 || c === title) continue;
        if (/^[-•*]/.test(c)) continue;                       // a bullet, not a name
        if (/^(experience|work history|employment|education)\b/i.test(c)) continue;
        company = c;
        break;
      }
    }
    if (!title) continue;

    return {
      title,
      company,
      start_month: m[1] ? MONTHS.find((x) => x.toLowerCase().startsWith(m[1].toLowerCase())) ?? "" : "",
      start_year: m[2] ?? "",
      end_month: m[4] ? MONTHS.find((x) => x.toLowerCase().startsWith(m[4].toLowerCase())) ?? "" : "",
      end_year: m[5] ?? "",
      current: Boolean(m[3]),
    };
  }
  return null;
}

/**
 * The most recent job, from the two layouts this system itself knows.
 *
 * parseWorkFromResume looks for a date range and takes the words beside it,
 * which suits a resume written "Title, Employer   2021 - 2024". It does not
 * suit either resume the applier actually holds. The one written for a
 * posting says "Employer - Title (dates)", and was read as a title of
 * "Employer - Title (" with no employer at all — Merck's form stopped on the
 * empty Company box. The one on file gives a field to a line, and was read
 * as a title of the employer's name. Both are read properly here, by the
 * code that wrote the first and already understands the second.
 */
export function latestRoleFrom(job, profile) {
  const MON = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*";
  const range = new RegExp(
    `(?:(${MON})\\.?\\s+)?((?:19|20)\\d{2})\\s*(?:-|–|—|to|through)\\s*(?:(Present|Current|Now)|(?:(${MON})\\.?\\s+)?((?:19|20)\\d{2}))`,
    "i",
  );
  const month = (m) => (m ? MONTHS.find((x) => x.toLowerCase().startsWith(m.toLowerCase())) ?? "" : "");
  const when = (dates) => {
    const m = String(dates ?? "").match(range);
    return m
      ? { start_month: month(m[1]), start_year: m[2] ?? "", end_month: month(m[4]), end_year: m[5] ?? "", current: Boolean(m[3]) }
      : { start_month: "", start_year: "", end_month: "", end_year: "", current: /present|current|now/i.test(String(dates ?? "")) };
  };
  // A resume written for a posting: under EXPERIENCE, "Employer - Title (dates)".
  const written = String(job?.tailored_resume ?? "");
  const at = written.search(/^EXPERIENCE\s*$/m);
  if (at >= 0) {
    const line = written.slice(at).split("\n").slice(1).find((l) => l.trim());
    const m = String(line ?? "").trim().match(/^(.+?) - (.+?)(?: \((.+)\))?$/);
    if (m && m[1].trim() && m[2].trim()) return { company: m[1].trim(), title: m[2].trim(), ...when(m[3]) };
  }
  // The resume on file, read into its roles.
  const first = structureResume(profile?.resume_text, profile)?.experience?.[0];
  if (first?.title && first?.company) return { company: String(first.company).trim(), title: String(first.title).trim(), ...when(first.dates) };
  return null;
}
