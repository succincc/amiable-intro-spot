/**
 * Reading a resume's text for the facts a form asks: the latest role and its
 * dates, schools, field of study, a role's description, and every job with
 * its employer and place (rolesFromResume). Pure functions of the text, moved
 * whole out of apply.mjs (step 2 of docs/MODULES.md); the latest role is read
 * since by rolesFromResume, the experience panel's reading.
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

  // The latest job as the experience panel reads it (rolesFromResume, below):
  // "Title | dates" over "Company | City, ST", "Company | Title | dates",
  // the employer before the title. An employer it cannot find is left empty
  // (the profile's current company fills it), never the section's heading.
  const latest = rolesFromResume(text, 1)[0];
  if (latest?.title) {
    const [a, b] = [monthYear(latest.start_date), monthYear(latest.end_date)];
    if (a.year) {
      return { title: latest.title, company: latest.company, start_month: a.month, start_year: a.year, end_month: b.month, end_year: b.year, current: latest.end_date === "Present" };
    }
  }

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
        // Not a bullet, a heading ("PROFESSIONAL EXPERIENCE") or a sentence's
        // end; "Company | City, ST" is the company without its place.
        const c = employerLine(near);
        if (!c || c === title) continue;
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

// ---------------------------------------------------------------------------
// The jobs on a resume, read the way the experience panel reads them
// (src/lib/roles.ts rolesFrom; each has its own tests of the same layouts).
//
// A beta tester's resume, "Title | 2023 – Present" with "Company | City, ST"
// under it, was read with the employer taken from the line above the dates:
// the section's heading ("PROFESSIONAL EXPERIENCE") for the latest role, the
// end of a wrapped bullet ("operational efficiency.") for the next, while the
// real employer line was left as a line of the work. So: each line of a job's
// heading is a name (of a job, an employer or a place), never a bullet, a
// heading or a sentence's end; the side of the dates a resume keeps those
// lines on is read off the resume as a whole; a "City, ST" is the location,
// not part of the employer's name; and an employer that cannot be found is
// left empty for the person, not guessed.
// ---------------------------------------------------------------------------
const MON_WORD = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
const POINT = `(?:${MON_WORD}\\s+\\d{4}|\\d{1,2}/\\d{4}|\\d{4})`;
const RANGE = new RegExp(`(${POINT})\\s*(?:-|–|—|to|through)\\s*(present|current|now|${POINT})`, "i");
const END_HEADING = /^(summary|profile|objective|education|skills?|technical skills|soft skills|certifications?|licenses?|projects?|awards?|volunteer.*|references?|languages?|interests?|activities|publications?|core competencies|additional information)\b[\s:]*$/i;
const WORK_HEADING = /^((work|professional|relevant|employment|career)\s+)?(experience|history|employment)\b[\s:]*$/i;
const SECTION =
  /^((professional|career|executive|work|relevant|employment|core|technical|key|additional|selected)\s+)*(summary|profile|objective|experience|history|employment|education|skills?|qualifications|competencies|certifications?|licenses?|projects?|awards?|achievements|accomplishments|highlights|references?|languages?|interests?|activities|publications?|training|volunteer(ing| work| experience)?|contact|information)\b[\s:]*$/i;
const CAPS_SECTION = /\b(EXPERIENCE|EMPLOYMENT|HISTORY|SUMMARY|PROFILE|EDUCATION|SKILLS|CAREER|OBJECTIVE|QUALIFICATIONS|ACCOMPLISHMENTS|ACHIEVEMENTS)\b/;
const BULLET = /^\s*[•●▪◦·\-*–]\s+/;
const MARK = /^\s*[•●▪◦·▸►➢➤■□*\-–—]/;
const TITLE_WORD =
  /\b(manager|associate|owner|operator|lead|leader|specialist|director|assistant|representative|engineer|developer|analyst|coordinator|supervisor|clerk|cashier|intern|consultant|officer|founder|co-?founder|technician|agent|server|driver|sales|marketing|marketer|administrator|executive|strategist|designer|writer|editor|teacher|tutor|nurse|aide|attendant|host|bartender|barista|cook|chef|mechanic|installer|recruiter|buyer|planner|accountant|bookkeeper|receptionist|president|head|partner|advisor|adviser|counselor|instructor|trainer|stocker|merchandiser|teller|banker|paralegal|dispatcher|guard|laborer|foreman|estimator|freelance\w*|contractor|volunteer|secretary|controller|auditor|architect|programmer|scientist|therapist|technologist|pharmacist|caregiver|housekeeper|custodian|janitor|courier|scheduler|processor|underwriter|adjuster|inspector|investigator|liaison|advocate|ambassador|apprentice|coach|principal|vp|ceo|cfo|coo|cto)\b/i;
const TITLE_END = new RegExp(`${TITLE_WORD.source.slice(0, -2)}s?\\.?$`, "i");
const COMPANY_END =
  /\b(inc|llc|l\.l\.c|ltd|limited|co|corp|corporation|company|companies|group|services|solutions|partners|associates|holdings|industries|enterprises|technologies|systems|consulting|logistics|insurance|bank|hospital|health|healthcare|clinic|university|college|school|academy|agency|foundation|institute|center|centre|store|stores|market|markets|mart|restaurant|cafe|hotel|resort|church|district|county|department|llp|lp|pc|plc|pllc|gmbh)\.?$/i;
const COMPANY_OF = /^(bank|university|college|city|county|state|town|village|department|school district|bureau|office) of\b/i;
const ABBR = /\b(inc|co|corp|ltd|llc|plc|lp|llp|pc|pa|pllc|jr|sr|st|bros|dept|assn|intl|u\.s|n\.a|l\.l\.c|p\.c|p\.a)\.$/i;
const SUFFIX = /^(inc|llc|l\.l\.c|ltd|co|corp|lp|llp|pc|pa|plc|pllc|n\.?a)\.?$/i;
const KIND = /^\(?(full[- ]?time|part[- ]?time|contract|temporary|temp|seasonal|per diem|permanent)\)?$/i;
const CONTACT = /@|https?:|www\.|linkedin|\d{3}[\s.)-]*\d{3}[\s.-]*\d{4}/i;
const SMALL = new Set(["a", "an", "and", "the", "of", "for", "to", "in", "on", "at", "by", "with", "de", "la", "du", "y", "&", "or"]);
const CODES = "A[BKLRZ]|BC|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ABDEINOST]|N[BCDEHJLMSTUVY]|O[HKNR]|P[AER]|QC|RI|S[CDK]|T[NX]|UT|V[AIT]|W[AIVY]|YT";
const STATE_CODE = new RegExp(`^(${CODES})\\.?(\\s+\\d{5}(-\\d{4})?)?$`);
const STATE_NAME =
  /^(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|district of columbia|puerto rico)(\s+\d{5}(-\d{4})?)?$/i;
const CITY = /^[A-Z][A-Za-z.'-]*( [A-Za-z.'-]+){0,3}$/;

/** "City, ST" with a real state or province code (or the state's name), or Remote/Hybrid. */
function isPlace(p) {
  const s = String(p ?? "").trim();
  if (/^(remote|hybrid|on-?site)(\s*\([^)]*\))?$/i.test(s)) return true;
  const m = s.match(/^(.+?),\s*([^,]+)$/);
  return Boolean(m && CITY.test(m[1]) && (STATE_CODE.test(m[2]) || STATE_NAME.test(m[2])));
}
const lowerLed = (s) => /^[a-z]/.test(s) && !/^[a-z]+[A-Z]/.test(s);
const tidy = (s) => s.replace(/\s+/g, " ").replace(/^[\s|,·•–—-]+|[\s|,·•–—-]+$/g, "").trim();
/** The end of a sentence, or a sentence carried over from the line before: never an employer. */
function fragment(p) {
  const s = String(p ?? "").trim();
  if (/[.!?;:,]$/.test(s) && !ABBR.test(s)) return true;
  return lowerLed(s) && s.split(/\s+/).length > 3;
}
const isCompany = (p) => COMPANY_END.test(p) || COMPANY_OF.test(p);
const isTitle = (p) => TITLE_WORD.test(p) && !isCompany(p);
const usable = (p) => !fragment(p) && !CONTACT.test(p) && !SECTION.test(p) && !KIND.test(p);
function nameLike(p) {
  if (isPlace(p)) return true;
  const capital = (w) => !lowerLed(w);
  if (!usable(p) || !capital(p)) return false;
  const words = p.split(/\s+/);
  if (words.length > 8) return false;
  const big = words.filter((w) => !SMALL.has(w.toLowerCase()));
  return big.filter(capital).length * 2 >= big.length || TITLE_END.test(p) || isCompany(p);
}
function pieces(line) {
  return String(line ?? "")
    .split(/\s*\|\s*|\s+[–—-]\s+|\s*—\s*|\s{3,}|\s+[•·]\s+|\s+@\s+|\s+at\s+(?=[A-Z])/)
    .map(tidy)
    .flatMap((p) => {
      if (isPlace(p)) return [p];
      const paren = p.match(/^(.+?)\s*\(([^)]+)\)$/);
      if (paren && isPlace(paren[2])) return [tidy(paren[1]), paren[2].trim()];
      const parts = p.split(/,\s*/);
      if (parts.length >= 3 && isPlace(parts.slice(-2).join(", "))) return [parts.slice(0, -2).join(", "), parts.slice(-2).join(", ")];
      return [p];
    })
    .filter((p) => p.length > 1 && p.length < 90);
}
const isHeading = (l) => SECTION.test(l) || (/^[A-Z][A-Z &/,-]+$/.test(l) && CAPS_SECTION.test(l));
function headerish(line) {
  const l = String(line ?? "").trim();
  if (!l || MARK.test(l) || RANGE.test(l) || l.length >= 120 || isHeading(l)) return false;
  const ps = pieces(l);
  return ps.length > 0 && ps.every(nameLike);
}
const strong = (line) => headerish(line) && pieces(String(line).trim()).some((p) => isPlace(p) || isCompany(p));
function readHead(cands) {
  const t = cands.find(isTitle);
  const c = cands.find((p) => p !== t && isCompany(p));
  if (t) return { title: t, company: c ?? cands.find((p) => p !== t && !TITLE_WORD.test(p)) ?? "" };
  if (c) return { title: cands.find((p) => p !== c) ?? "", company: c };
  return { title: cands[0] ?? "", company: cands[1] ?? "" };
}
function splitComma(p) {
  const parts = p.split(/,\s+/);
  if (parts.length !== 2 || SUFFIX.test(parts[1])) return null;
  const titled = (x) => isTitle(x) || TITLE_END.test(x);
  if (!usable(parts[0]) || !usable(parts[1]) || titled(parts[0]) === titled(parts[1])) return null;
  return parts;
}

/**
 * The jobs on a resume, most recent first as the resume has them: { title,
 * company, location, dates (as written), start_date, end_date ("Present"
 * while current), bullets }. A job is kept with its dates and a title or an
 * employer; what is not found is "" (location null). Pure.
 */
export function rolesFromResume(resume, max = 12) {
  // A line as some PDF readers give it, every run of text between bars ("Director | 08/2021 | - | Present", 6 Dec 2026).
  const unbar = (l) => String(l).replace(/\s*\|\s*(-|–|—|to|through)\s*\|\s*/gi, " $1 ").replace(/(\d{4}|\d{1,2}\/\d{4})\s*\|\s*(-|–|—)\s*/g, "$1 $2 ").replace(/\s*(-|–|—)\s*\|\s*(present|current|now|\d)/gi, " $1 $2").replace(/^\s*\|\s*|\s*\|\s*$/g, "");
  const lines = String(resume ?? "").replace(/\r/g, "").split("\n").map((l) => unbar(l.replace(/\t/g, "   ")).trimEnd());
  let from = lines.findIndex((l) => WORK_HEADING.test(l.trim()));
  let to = lines.length;
  if (from >= 0) {
    const next = lines.findIndex((l, i) => i > from && END_HEADING.test(l.trim()));
    if (next > 0) to = next;
    from += 1;
  } else {
    from = 0;
    const edu = lines.findIndex((l) => /^education\b[\s:]*$/i.test(l.trim()));
    if (edu > 0) to = edu;
  }
  const body = lines.slice(from, to);
  const starts = [];
  body.forEach((l, i) => {
    if (MARK.test(l) || l.trim().length >= 140) return;
    const m = l.match(RANGE);
    if (m && !lowerLed(tidy(l.replace(m[0], " ")))) starts.push(i);
  });
  let up = 0;
  let down = 0;
  starts.forEach((i, k) => {
    if (i - 1 > (k > 0 ? starts[k - 1] : -1) && strong(body[i - 1])) up++;
    if (i + 1 < (starts[k + 1] ?? body.length) && strong(body[i + 1])) down++;
  });
  const sides = down > up ? [1, -1] : [-1, 1];

  const heads = [];
  let floor = -1;
  for (let k = 0; k < starts.length && heads.filter((h) => h.kept).length < max; k++) {
    const i = starts[k];
    const ceil = starts[k + 1] ?? body.length;
    const m = body[i].match(RANGE);
    const parts = pieces(body[i].replace(m[0], " | ").replace(/\(\s*\|\s*\)/, " | "))
      .filter((p) => isPlace(p) || usable(p))
      .map((text) => ({ text, at: i }));
    const used = [];
    const cands = () => parts.filter((p) => !isPlace(p.text)).sort((a, b) => a.at - b.at).map((p) => p.text);
    const take = (j) => {
      parts.push(...pieces(body[j].trim()).map((text) => ({ text, at: j })));
      used.push(j);
    };
    let got = readHead(cands());
    for (const side of sides) {
      const sure = side === sides[0] || up === down;
      for (let step = 1; step <= 3 && !(got.title && got.company); step++) {
        const j = i + side * step;
        if (j <= floor || j >= ceil || !headerish(body[j]) || (!sure && !strong(body[j]))) break;
        take(j);
        got = readHead(cands());
      }
    }
    if (!parts.some((p) => isPlace(p.text))) {
      for (const side of sides) {
        const j = i + side;
        if (j > floor && j < ceil && !used.includes(j) && headerish(body[j]) && pieces(body[j].trim()).every(isPlace)) {
          take(j);
          break;
        }
      }
    }
    if (!got.company || !got.title) {
      const both = cands().map((p) => ({ p, s: splitComma(p) })).find((x) => x.s);
      if (both) got = readHead(cands().flatMap((p) => (p === both.p ? both.s : [p])));
    }
    floor = Math.max(i, ...used);
    const location = parts.sort((a, b) => a.at - b.at).find((p) => isPlace(p.text))?.text ?? null;
    heads.push({ i, m, title: got.title, company: got.company, location, used, kept: Boolean(got.title || got.company) });
  }

  return heads.flatMap((h, k) => {
    if (!h.kept) return [];
    const next = heads[k + 1];
    const until = next ? Math.min(next.i, ...next.used) : (starts[starts.indexOf(h.i) + 1] ?? body.length);
    const bullets = [];
    for (const raw of body.slice(Math.max(h.i, ...h.used) + 1, until)) {
      const l = raw.trim();
      if (!l || /^[•●▪◦·\-*–]$/.test(l)) continue;
      const last = bullets.length - 1;
      if (BULLET.test(l)) bullets.push({ b: true, t: l.replace(BULLET, "").trim() });
      else if (last >= 0 && bullets[last].b && /^[a-z(]/.test(l)) bullets[last].t += ` ${l}`;
      else bullets.push({ b: false, t: l });
    }
    return [{
      title: h.title,
      company: h.company,
      location: h.location,
      dates: h.m[0].trim(),
      start_date: h.m[1].trim(),
      end_date: /present|current|now/i.test(h.m[2]) ? "Present" : h.m[2].trim(),
      bullets: bullets.map((x) => x.t),
    }];
  });
}

/** "Jan 2020", "06/2023" or "2020" as a form's month and year boxes take them. */
function monthYear(point) {
  const s = String(point ?? "").trim();
  const num = s.match(/^(\d{1,2})\/((?:19|20)\d{2})$/);
  if (num) return { month: MONTHS[Number(num[1]) - 1] ?? "", year: num[2] };
  const word = s.match(/^([A-Za-z]{3})[a-z]*\.?\s+((?:19|20)\d{2})$/);
  if (word) return { month: MONTHS.find((x) => x.toLowerCase().startsWith(word[1].toLowerCase())) ?? "", year: word[2] };
  const year = s.match(/^((?:19|20)\d{2})$/);
  return { month: "", year: year ? year[1] : "" };
}

/** A line near a date range that can be its employer: not a bullet, a heading, contact details or a sentence's end. */
function employerLine(line) {
  const l = String(line ?? "").replace(RANGE, " ").replace(/\s+/g, " ").trim();
  if (!l || l.length > 70 || MARK.test(l) || isHeading(l) || /^(experience|work history|employment|education)\b/i.test(l)) return "";
  const named = pieces(l).filter((p) => !isPlace(p));
  return named.length && named.every((p) => usable(p) && nameLike(p)) ? named[0] : "";
}
