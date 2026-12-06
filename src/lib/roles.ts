// ============================================================================
// roles.ts — the jobs a person has held, read off their resume.
//
// The experience bank is what a resume is rebuilt from for each posting, and
// what the forms' "work history" sections are filled from. Asking someone to
// type it again, having just uploaded it, is asking them to do the system's
// work. This reads it: each stretch of dates under the experience heading is
// a job, with the title, employer and place beside it and the lines under it.
//
// Resumes are laid out a hundred ways, so this reads what it can tell apart
// and leaves the rest: a job is only kept when it has a title or an employer
// and its dates, and an employer it cannot find is left empty for the person
// to fill in — never a line of their bullets or summary. Pure, so each layout
// it knows has a test.
// ============================================================================

export type Role = {
  title: string;
  company: string;
  location: string | null;
  start_date: string | null;
  end_date: string | null;
  details: string;
};

const MON = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
const POINT = `(?:${MON}\\s+\\d{4}|\\d{1,2}/\\d{4}|\\d{4})`;
const RANGE = new RegExp(
  `(${POINT})\\s*(?:-|–|—|to|through)\\s*(present|current|now|${POINT})`,
  "i",
);
const HEADING =
  /^(summary|profile|objective|education|skills?|technical skills|soft skills|certifications?|licenses?|projects?|awards?|volunteer.*|references?|languages?|interests?|activities|publications?|core competencies|additional information)\b[\s:]*$/i;
const WORK =
  /^((work|professional|relevant|employment|career)\s+)?(experience|history|employment)\b[\s:]*$/i;
// Any section heading, wherever it sits: never an employer or a title.
const SECTION =
  /^((professional|career|executive|work|relevant|employment|core|technical|key|additional|selected)\s+)*(summary|profile|objective|experience|history|employment|education|skills?|qualifications|competencies|certifications?|licenses?|projects?|awards?|achievements|accomplishments|highlights|references?|languages?|interests?|activities|publications?|training|volunteer(ing| work| experience)?|contact|information)\b[\s:]*$/i;
const CAPS_SECTION =
  /\b(EXPERIENCE|EMPLOYMENT|HISTORY|SUMMARY|PROFILE|EDUCATION|SKILLS|CAREER|OBJECTIVE|QUALIFICATIONS|ACCOMPLISHMENTS|ACHIEVEMENTS)\b/;
const BULLET = /^\s*[•●▪◦·\-*–]\s+/;
// A line that starts with a bullet's mark, with or without a space after it.
const MARK = /^\s*[•●▪◦·▸►➢➤■□*\-–—]/;
const TITLE_WORD =
  /\b(manager|associate|owner|operator|lead|leader|specialist|director|assistant|representative|engineer|developer|analyst|coordinator|supervisor|clerk|cashier|intern|consultant|officer|founder|co-?founder|technician|agent|server|driver|sales|marketing|marketer|administrator|executive|strategist|designer|writer|editor|teacher|tutor|nurse|aide|attendant|host|bartender|barista|cook|chef|mechanic|installer|recruiter|buyer|planner|accountant|bookkeeper|receptionist|president|head|partner|advisor|adviser|counselor|instructor|trainer|stocker|merchandiser|teller|banker|paralegal|dispatcher|guard|laborer|foreman|estimator|freelance\w*|contractor|volunteer|secretary|controller|auditor|architect|programmer|scientist|therapist|technologist|pharmacist|caregiver|housekeeper|custodian|janitor|courier|scheduler|processor|underwriter|adjuster|inspector|investigator|liaison|advocate|ambassador|apprentice|coach|principal|vp|ceo|cfo|coo|cto)\b/i;
// The same words last on the line, where a job title has them: "Assistant store manager".
const TITLE_END = new RegExp(`${TITLE_WORD.source.slice(0, -2)}s?\\.?$`, "i");
// What an employer's name ends with ("… Services", "… LLC"), or how it starts ("Bank of …").
const COMPANY_END =
  /\b(inc|llc|l\.l\.c|ltd|limited|co|corp|corporation|company|companies|group|services|solutions|partners|associates|holdings|industries|enterprises|technologies|systems|consulting|logistics|insurance|bank|hospital|health|healthcare|clinic|university|college|school|academy|agency|foundation|institute|center|centre|store|stores|market|markets|mart|restaurant|cafe|hotel|resort|church|district|county|department|llp|lp|pc|plc|pllc|gmbh)\.?$/i;
const COMPANY_OF =
  /^(bank|university|college|city|county|state|town|village|department|school district|bureau|office) of\b/i;
// An employer's abbreviation that ends a line with a full stop, not a sentence's end.
const ABBR =
  /\b(inc|co|corp|ltd|llc|plc|lp|llp|pc|pa|pllc|jr|sr|st|bros|dept|assn|intl|u\.s|n\.a|l\.l\.c|p\.c|p\.a)\.$/i;
const SUFFIX = /^(inc|llc|l\.l\.c|ltd|co|corp|lp|llp|pc|pa|plc|pllc|n\.?a)\.?$/i;
const KIND =
  /^\(?(full[- ]?time|part[- ]?time|contract|temporary|temp|seasonal|per diem|permanent)\)?$/i;
const CONTACT = /@|https?:|www\.|linkedin|\d{3}[\s.)-]*\d{3}[\s.-]*\d{4}/i;
const SMALL = new Set([
  "a",
  "an",
  "and",
  "the",
  "of",
  "for",
  "to",
  "in",
  "on",
  "at",
  "by",
  "with",
  "de",
  "la",
  "du",
  "y",
  "&",
  "or",
]);

// A place: "City, ST" with a real state or province code (or the state's name), or Remote/Hybrid.
const CODES =
  "A[BKLRZ]|BC|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ABDEINOST]|N[BCDEHJLMSTUVY]|O[HKNR]|P[AER]|QC|RI|S[CDK]|T[NX]|UT|V[AIT]|W[AIVY]|YT";
const STATE_CODE = new RegExp(`^(${CODES})\\.?(\\s+\\d{5}(-\\d{4})?)?$`);
const STATE_NAME =
  /^(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|district of columbia|puerto rico)(\s+\d{5}(-\d{4})?)?$/i;
const CITY = /^[A-Z][A-Za-z.'-]*( [A-Za-z.'-]+){0,3}$/;

function isPlace(p: string): boolean {
  const s = p.trim();
  if (/^(remote|hybrid|on-?site)(\s*\([^)]*\))?$/i.test(s)) return true;
  const m = s.match(/^(.+?),\s*([^,]+)$/);
  return Boolean(m && CITY.test(m[1]!) && (STATE_CODE.test(m[2]!) || STATE_NAME.test(m[2]!)));
}

// Lowercase first, as a sentence carried over has it ("monthly performance reviews"); not as a name does ("eBay").
const lowerLed = (s: string) => /^[a-z]/.test(s) && !/^[a-z]+[A-Z]/.test(s);

const tidy = (s: string) =>
  s
    .replace(/\s+/g, " ")
    .replace(/^[\s|,·•–—-]+|[\s|,·•–—-]+$/g, "")
    .trim();

/** Not a name: the end of a sentence, or a sentence carried over from the line before. */
function fragment(p: string): boolean {
  const s = p.trim();
  if (/[.!?;:,]$/.test(s) && !ABBR.test(s)) return true;
  return lowerLed(s) && s.split(/\s+/).length > 3;
}

const isCompany = (p: string) => COMPANY_END.test(p) || COMPANY_OF.test(p);
const isTitle = (p: string) => TITLE_WORD.test(p) && !isCompany(p);

/** What can be a title or an employer at all: not a sentence, a heading, contact details or "Full-time". */
function usable(p: string): boolean {
  return !fragment(p) && !CONTACT.test(p) && !SECTION.test(p) && !KIND.test(p);
}

/** Reads as a name (of a job, an employer or a place) rather than a line of what was done. */
function nameLike(p: string): boolean {
  if (isPlace(p)) return true;
  const capital = (w: string) => !lowerLed(w);
  if (!usable(p) || !capital(p)) return false;
  const words = p.split(/\s+/);
  if (words.length > 8) return false;
  const big = words.filter((w) => !SMALL.has(w.toLowerCase()));
  const caps = big.filter(capital).length;
  return caps * 2 >= big.length || TITLE_END.test(p) || isCompany(p);
}

/** The pieces of a heading line: what sits either side of a bar, a dash, or a wide gap; a place split off its employer. */
function pieces(line: string): string[] {
  return line
    .split(/\s*\|\s*|\s+[–—-]\s+|\s*—\s*|\s{3,}|\s+[•·]\s+|\s+@\s+|\s+at\s+(?=[A-Z])/)
    .map(tidy)
    .flatMap((p) => {
      if (isPlace(p)) return [p];
      // "Atlantic Business Services (Edison, NJ)"
      const paren = p.match(/^(.+?)\s*\(([^)]+)\)$/);
      if (paren && isPlace(paren[2]!)) return [tidy(paren[1]!), paren[2]!.trim()];
      // "Atlantic Business Services, Edison, NJ"
      const parts = p.split(/,\s*/);
      if (parts.length >= 3 && isPlace(parts.slice(-2).join(", ")))
        return [parts.slice(0, -2).join(", "), parts.slice(-2).join(", ")];
      return [p];
    })
    .filter((p) => p.length > 1 && p.length < 90);
}

function isHeading(l: string): boolean {
  return SECTION.test(l) || (/^[A-Z][A-Z &/,-]+$/.test(l) && CAPS_SECTION.test(l));
}

/** A line that can carry a job's title, employer or place: not a bullet, not dated, every piece of it a name. */
function headerish(line: string | undefined): boolean {
  const l = String(line ?? "").trim();
  if (!l || MARK.test(l) || RANGE.test(l) || l.length >= 120 || isHeading(l)) return false;
  const ps = pieces(l);
  return ps.length > 0 && ps.every(nameLike);
}

/** A line that is plainly a job's heading: it names a place or reads as an employer. */
function strong(line: string | undefined): boolean {
  return headerish(line) && pieces(String(line).trim()).some((p) => isPlace(p) || isCompany(p));
}

/** Title and employer from a job's pieces, in the order the page has them. */
// The words only a job title has (never an employer's name): "Marketing" or "Sales" can name a firm, "Manager" cannot.
const RANKED_TITLE =
  /\b(manager|director|coordinator|specialist|associate|assistant|engineer|developer|analyst|representative|executive|officer|lead|supervisor|intern|consultant|administrator|technician|clerk|cashier|strategist|founder|owner|president|vp|head of)\b/i;

function read(cands: string[]): { title: string; company: string } {
  const t = cands.find(isTitle);
  const c = cands.find((p) => p !== t && isCompany(p));
  // With the title known, the other heading line is the employer even where its name has a title's word in it
  // ("… Digital Marketing", 6 Dec 2026: a beta tester's founder role came out with no employer), so long as it does
  // not read as a title itself.
  if (t) return { title: t, company: c ?? cands.find((p) => p !== t && !TITLE_WORD.test(p)) ?? cands.find((p) => p !== t && !isTitle(p)) ?? cands.find((p) => p !== t && !RANKED_TITLE.test(p)) ?? "" };
  if (c) return { title: cands.find((p) => p !== c) ?? "", company: c };
  return { title: cands[0] ?? "", company: cands[1] ?? "" };
}

/** "Operations Manager, Atlantic Business Services": a title and its employer either side of a comma. */
function splitComma(p: string): string[] | null {
  const parts = p.split(/,\s+/);
  if (parts.length !== 2 || SUFFIX.test(parts[1]!)) return null;
  const [a, b] = [parts[0]!, parts[1]!];
  const titled = (x: string) => isTitle(x) || TITLE_END.test(x);
  if (!usable(a) || !usable(b) || titled(a) === titled(b)) return null;
  return [a, b];
}

/**
 * A line as some PDF readers give it, every run of text between bars (6 Dec 2026, a beta tester's résumé read no
 * job at all: "Founder & Director of Operations | 08/2021 | - | Present"): a dash or "to" standing between two bars
 * joins its dates again, and a bar alone at either end goes. Bars between words stay, as a separator. Pure.
 */
export function unpipe(line: string): string {
  return String(line ?? "")
    .replace(/\s*\|\s*(-|–|—|to|through)\s*\|\s*/gi, " $1 ")
    .replace(/(\d{4}|\d{1,2}\/\d{4})\s*\|\s*(-|–|—)\s*/g, "$1 $2 ")
    .replace(/\s*(-|–|—)\s*\|\s*(present|current|now|\d)/gi, " $1 $2")
    .replace(/^\s*\|\s*|\s*\|\s*$/g, "");
}

/** The jobs on a resume, most recent first as the resume has them. */
export function rolesFrom(resume: string | null | undefined, max = 12): Role[] {
  const lines = String(resume ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => unpipe(l.replace(/\t/g, "   ")).trimEnd());
  // The experience section, where there is a heading for it; the whole text otherwise.
  let from = lines.findIndex((l) => WORK.test(l.trim()));
  let to = lines.length;
  if (from >= 0) {
    const next = lines.findIndex((l, i) => i > from && HEADING.test(l.trim()));
    if (next > 0) to = next;
    from += 1;
  } else {
    from = 0;
    const edu = lines.findIndex((l) => /^education\b[\s:]*$/i.test(l.trim()));
    if (edu > 0) to = edu;
  }
  const body = lines.slice(from, to);
  const starts: number[] = [];
  body.forEach((l, i) => {
    if (MARK.test(l) || l.trim().length >= 140) return;
    const m = l.match(RANGE);
    // A sentence carried over from a bullet, with a year in it, is not a job.
    if (m && !lowerLed(tidy(l.replace(m[0], " ")))) starts.push(i);
  });

  // Which side of the dates a job's own heading lines sit: above ("Title | City, ST",
  // then "Employer | dates") or below ("Title | dates", then "Employer | City, ST").
  let up = 0;
  let down = 0;
  starts.forEach((i, k) => {
    if (i - 1 > (k > 0 ? starts[k - 1]! : -1) && strong(body[i - 1])) up++;
    if (i + 1 < (starts[k + 1] ?? body.length) && strong(body[i + 1])) down++;
  });
  const sides: Array<1 | -1> = down > up ? [1, -1] : [-1, 1];

  type Head = {
    i: number;
    m: RegExpMatchArray;
    title: string;
    company: string;
    location: string | null;
    used: number[];
    kept: boolean;
  };
  const heads: Head[] = [];
  let floor = -1;
  for (let k = 0; k < starts.length && heads.filter((h) => h.kept).length < max; k++) {
    const i = starts[k]!;
    const ceil = starts[k + 1] ?? body.length;
    const m = body[i]!.match(RANGE)!;
    const parts: Array<{ text: string; at: number }> = pieces(
      body[i]!.replace(m[0], " | ").replace(/\(\s*\|\s*\)/, " | "),
    )
      .filter((p) => isPlace(p) || usable(p))
      .map((text) => ({ text, at: i }));
    const used: number[] = [];
    const cands = () =>
      parts
        .filter((p) => !isPlace(p.text))
        .sort((a, b) => a.at - b.at)
        .map((p) => p.text);
    const take = (j: number) => {
      parts.push(...pieces(body[j]!.trim()).map((text) => ({ text, at: j })));
      used.push(j);
    };
    let got = read(cands());
    for (const side of sides) {
      // The side the resume keeps its headings on is read first; the other only
      // for a line that is plainly a heading (unless the resume does not say).
      const sure = side === sides[0] || up === down;
      for (let step = 1; step <= 3 && !(got.title && got.company); step++) {
        const j = i + side * step;
        if (j <= floor || j >= ceil || !headerish(body[j]) || (!sure && !strong(body[j]))) break;
        take(j);
        got = read(cands());
      }
    }
    // A place on a line of its own beside a job that is otherwise complete.
    if (!parts.some((p) => isPlace(p.text))) {
      for (const side of sides) {
        const j = i + side;
        if (
          j > floor &&
          j < ceil &&
          !used.includes(j) &&
          headerish(body[j]) &&
          pieces(body[j]!.trim()).every(isPlace)
        ) {
          take(j);
          break;
        }
      }
    }
    if (!got.company || !got.title) {
      const both = cands()
        .map((p) => ({ p, s: splitComma(p) }))
        .find((x) => x.s);
      if (both) got = read(cands().flatMap((p) => (p === both.p ? both.s! : [p])));
    }
    floor = Math.max(i, ...used);
    const location = parts.sort((a, b) => a.at - b.at).find((p) => isPlace(p.text))?.text ?? null;
    heads.push({
      i,
      m,
      title: got.title,
      company: got.company,
      location,
      used,
      kept: Boolean(got.title || got.company),
    });
  }

  return heads.flatMap((h, k) => {
    if (!h.kept) return [];
    const next = heads[k + 1];
    const until = next
      ? Math.min(next.i, ...next.used)
      : (starts[starts.indexOf(h.i) + 1] ?? body.length);
    const out: string[] = [];
    for (const raw of body.slice(Math.max(h.i, ...h.used) + 1, until)) {
      const l = raw.trim();
      if (!l || /^[•●▪◦·\-*–]$/.test(l)) continue;
      const last = out.length - 1;
      if (BULLET.test(l)) out.push(`• ${l.replace(BULLET, "").trim()}`);
      // A bullet's sentence carried onto the next line stays with its bullet.
      else if (last >= 0 && out[last]!.startsWith("• ") && /^[a-z(]/.test(l)) out[last] += ` ${l}`;
      else out.push(l);
    }
    return [
      {
        title: h.title,
        company: h.company,
        location: h.location,
        start_date: h.m[1]!.trim(),
        end_date: /present|current|now/i.test(h.m[2]!) ? "Present" : h.m[2]!.trim(),
        details: out.join("\n").slice(0, 4000),
      },
    ];
  });
}
