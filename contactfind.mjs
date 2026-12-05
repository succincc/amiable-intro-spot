// contactfind.mjs: who at an employer to write to after an application (owner, 5 Dec 2026: "try to find the hiring
// manager ... or the careers email ... if you can't, default to help@").
//
// outreach.mjs looks; this reads what it found. In order of preference:
//   1. a named person the employer itself puts forward for hiring, with their published address (outreach.mjs
//      hiringPersonIn, as before);
//   2. a named hiring person (recruiter, talent acquisition, HR, hiring manager) found by name on the employer's own
//      site or in the posting, at an address built from that name in the form the employer's own published
//      addresses use: only where the employer's site shows that form on a real person's address (a pair of name
//      and address), never a guessed form;
//   3. a role address the employer publishes (careers@, jobs@, hr@, then info@ / contact@, then help@), as before;
//   4. where nothing is published at all: careers@ at the employer's own domain, only where that domain takes mail
//      (it has mail servers, read from public DNS), and never after an earlier note to that domain bounced.
// Never: an address at any domain but the employer's own, an address from LinkedIn or a contact database, more than
// two recipients. The panel binds every recipient to the employer's own site again before anything is sent
// (src/lib/outreachgate.ts). Pure: nothing here fetches.

// Careers portals and boards are not the employer's own site.
const PORTAL = /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|myworkdaysite\.com|workday\.com|oraclecloud\.com|icims\.com|smartrecruiters\.com|workable\.com|successfactors\.\w+|taleo\.net|jobvite\.com|eightfold\.ai|avature\.net|bamboohr\.com|paylocity\.com|adp\.com|ultipro\.com|breezy\.hr|recruitee\.com|teamtailor\.com|dayforcehcm\.com|linkedin\.com|indeed\.com|glassdoor\.com|ziprecruiter\.com|monster\.com|facebook\.com|instagram\.com|twitter\.com|x\.com|youtube\.com|tiktok\.com|google\.com|goo\.gl|bit\.ly|wikipedia\.org|wikidata\.org|eeoc\.gov|dol\.gov|e-verify\.gov|uscis\.gov|apple\.com|microsoft\.com|adobe\.com)$/i;

const flat = (s) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/\b(inc|llc|ltd|corp|corporation|co|company|group|holdings|plc|lp|the)\b\.?/g, " ")
    .replace(/[^a-z0-9]+/g, "");

/** Whether a host is an employer's own (not a portal, a board, a social network or a link shortener). */
export function ownHost(host) {
  const h = String(host ?? "").toLowerCase().replace(/^www\./, "");
  return !!h && /\.[a-z]{2,}$/.test(h) && !PORTAL.test(h);
}

/** The employer's name as a domain to try: "iPlay America" -> iplayamerica.com, i-play-america.com, iplayamerica.net. */
export function siteGuesses(company) {
  const slug = flat(company);
  if (slug.length < 3 || slug.length > 30) return [];
  const words = String(company ?? "").toLowerCase().replace(/&/g, " and ").replace(/\b(inc|llc|ltd|corp|corporation|co|company|the)\b\.?/g, " ").split(/[^a-z0-9]+/).filter(Boolean);
  const hyphen = words.length > 1 ? words.join("-") : null;
  return [...new Set([`https://www.${slug}.com`, ...(hyphen ? [`https://www.${hyphen}.com`] : []), `https://www.${slug}.net`, `https://www.${slug}.org`])];
}

/** The employer's own web addresses a posting mentions ("Visit us at www.acme.com"), as origins. */
export function urlsInText(text) {
  const out = [];
  for (const m of String(text ?? "").matchAll(/\bhttps?:\/\/[^\s<>"')]+|\bwww\.[a-z0-9.-]+\.[a-z]{2,}[^\s<>"')]*/gi)) {
    try {
      // A sentence's punctuation after the address ("www.acme.com;") is not part of it.
      const raw = m[0].replace(/[.,;:!?]+$/, "");
      const u = new URL(/^https?:/i.test(raw) ? raw : `https://${raw}`);
      if (ownHost(u.hostname)) out.push(`https://${u.hostname.toLowerCase()}`);
    } catch {
      /* not an address */
    }
  }
  return [...new Set(out)];
}

/** The Wikidata item for an employer, from a wbsearchentities answer: the one named as the employer is. */
export function wikidataIdFrom(answer, company) {
  const items = answer?.search ?? [];
  const want = flat(company);
  const hit = items.find((i) => flat(i?.label) === want) ?? items.find((i) => flat(i?.match?.text) === want);
  return hit?.id && /^Q\d+$/.test(hit.id) ? hit.id : null;
}

/** The official website (P856) of a Wikidata item, from its Special:EntityData answer, where it is the employer's own. */
export function wikidataWebsite(answer, id) {
  const claims = answer?.entities?.[id]?.claims?.P856 ?? [];
  for (const c of claims) {
    const v = c?.mainsnak?.datavalue?.value;
    try {
      const u = new URL(String(v));
      if (ownHost(u.hostname)) return `https://${u.hostname.toLowerCase()}`;
    } catch {
      /* not an address */
    }
  }
  return null;
}

const FOLLOW = /career|job|join|work-?with|employment|opportunit|hiring|recruit|contact|about|team|people|leadership|staff|our-?story|company|human-?resources|\bhr\b|locations?|store/i;
/** Links on a page worth reading for a hiring contact: the employer's own pages about careers, contact, the team. */
export function linksToFollow(html, origin, max = 10) {
  let base;
  try {
    base = new URL(origin);
  } catch {
    return [];
  }
  const own = base.hostname.replace(/^www\./, "");
  const out = [];
  for (const m of String(html ?? "").matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    let u;
    try {
      u = new URL(m[1], base);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/^www\./, "") !== own) continue;
    if (/\.(pdf|jpe?g|png|gif|svg|zip|docx?|xlsx?|mp4)$/i.test(u.pathname)) continue;
    const said = `${u.pathname} ${m[2].replace(/<[^>]+>/g, " ")}`;
    if (!FOLLOW.test(said)) continue;
    const href = `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
    if (href === base.origin || out.includes(href)) continue;
    out.push(href);
    if (out.length >= max) break;
  }
  return out;
}

const plainText = (html) =>
  String(html ?? "")
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
    .replace(/&#64;|&#x40;|%40/gi, "@")
    .replace(/&#46;|&#x2e;/gi, ".")
    .replace(/&amp;/gi, "&")
    .replace(/&nbsp;/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

// Two or three capitalised words; never words that only look like a name.
const NOT_NAME = /^(human|resources|talent|acquisition|equal|opportunity|employer|united|states|new|jersey|york|north|south|east|west|human resources|privacy|policy|terms|contact|about|careers?|jobs?|hiring|manager|director|team|people|our|the|and|for|with|email|phone|apply|today|store|general|customer|service|services|department|office|corporate|headquarters|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december|inc|llc|company|group|center|centre|street|avenue|road|suite|floor|vice|president|senior|lead|head|chief|officer|operations|recruiting|recruiter|partner|coordinator|specialist|generalist|associate|assistant|read|more|learn|view|click|here|meet|join|us)$/i;
const NAME = /\b([A-Z][a-z]{1,14}(?:[-'][A-Z][a-z]{1,14})?)\s+(?:([A-Z])\.\s+)?([A-Z][a-z]{1,19}(?:[-'][A-Z][a-z]{1,19})?)\b/g;
const HIRING_ROLE = /\b(recruit(er|ing|ment)?|talent (acquisition|partner|team|lead|manager)|human resources|\bhr\b|people (operations|partner|team|director|manager)|hiring manager|staffing|director of (people|human resources|talent)|chief people officer|head of (people|talent|recruiting|hr))\b/i;

const nameOk = (first, last) => !NOT_NAME.test(first) && !NOT_NAME.test(last) && !NOT_NAME.test(`${first} ${last}`);

/**
 * Named people the employer puts forward for hiring, on its own pages or in the posting: a name beside a hiring role
 * ("Jane Doe, Talent Acquisition Manager", "Recruiter: Jane Doe", "questions to Jane Doe in HR"). [{ first, last, role }]
 */
export function hiringNamesIn(html) {
  const text = plainText(html);
  const out = [];
  for (const m of text.matchAll(NAME)) {
    const [, first, , last] = m;
    if (!nameOk(first, last)) continue;
    // The role beside the name, not anywhere near it: "Jane Doe, Talent Acquisition Manager" or "our recruiter,
    // Priya Patel". A name followed by an address and "(Sales Director)" is not a hiring contact because the words
    // "Human Resources" come after it.
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 60);
    const before = text.slice(Math.max(0, m.index - 50), m.index);
    const next = after.match(/^\s*[,–—|:(-]?\s*(?:the\s+|our\s+)?(?:(?:senior|lead|head|director|manager|vp|chief|regional|corporate)\s+(?:of\s+)?)?([a-z ]{0,25}?)(recruit\w*|talent acquisition|talent partner|human resources|hr\b|people (?:operations|partner|team)|hiring manager|staffing)/i);
    const prev = before.match(/(recruit\w*|talent acquisition(?: manager| partner| lead| specialist)?|human resources(?: manager| director| generalist)?|hr (?:manager|director|generalist|coordinator|business partner)|hiring manager|people (?:operations|partner))\s*(?:[:,–—-]|is)?\s*$/i);
    const role = next ? [next[2]] : prev ? [prev[1]] : null;
    if (!role) continue;
    if (out.some((p) => p.first === first && p.last === last)) continue;
    out.push({ first, last, role: role[0] });
    if (out.length >= 5) break;
  }
  return out;
}

const forms = (first, last) => {
  const f = String(first).toLowerCase().replace(/[^a-z]/g, "");
  const l = String(last).toLowerCase().replace(/[^a-z]/g, "");
  if (!f || !l) return {};
  return {
    "first.last": `${f}.${l}`,
    firstlast: `${f}${l}`,
    flast: `${f[0]}${l}`,
    "f.last": `${f[0]}.${l}`,
    first_last: `${f}_${l}`,
    "first-last": `${f}-${l}`,
    firstl: `${f}${l[0]}`,
    "last.first": `${l}.${f}`,
    lastf: `${l}${f[0]}`,
    first: f,
  };
};

/** Which form an address's local part takes of a name (jane.doe -> "first.last"), or null. */
export function patternOf(first, last, local) {
  const l = String(local ?? "").toLowerCase();
  for (const [k, v] of Object.entries(forms(first, last))) if (v === l) return k;
  return null;
}

/**
 * The forms the employer's own published addresses take, learned from a person's address printed beside their name
 * on its own site ("Jane Doe ... jane.doe@acme.com"). The most common form, or null where no pair shows one.
 */
export function learnPattern(html, domain) {
  const text = plainText(html);
  const counts = new Map();
  for (const m of text.matchAll(/[a-z0-9][a-z0-9._-]{1,40}@([a-z0-9][a-z0-9.-]{1,60}\.[a-z]{2,10})/gi)) {
    const host = m[1].toLowerCase();
    if (host !== domain && !host.endsWith(`.${domain}`)) continue;
    const local = m[0].split("@")[0].toLowerCase();
    const around = text.slice(Math.max(0, m.index - 140), m.index + m[0].length + 140);
    for (const n of around.matchAll(NAME)) {
      if (!nameOk(n[1], n[3])) continue;
      const p = patternOf(n[1], n[3], local);
      // "first" alone matches too easily (a role address named "sales"): counted only beside a full name.
      if (p) counts.set(p, (counts.get(p) ?? 0) + 1);
    }
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : null;
}

/** The address a name takes in a learned form at the employer's domain, or null. */
export function addressFor(first, last, pattern, domain) {
  const local = forms(first, last)[pattern];
  return local && domain ? `${local}@${domain}` : null;
}

/** Whether a domain takes mail, from a DNS-over-HTTPS answer (dns.google /resolve, type MX). */
export function hasMx(answer) {
  return Array.isArray(answer?.Answer) && answer.Answer.some((a) => a?.type === 15 && /\S/.test(String(a?.data ?? "")) && !/^0 \.$/.test(String(a.data).trim()));
}

/** The addresses that bounced, from the person's own mail (a mailer-daemon or postmaster message naming them). */
export function bouncedAddresses(emails = []) {
  const out = new Set();
  for (const e of emails ?? []) {
    if (!/^(mailer-daemon|postmaster)@/i.test(String(e?.from_addr ?? "")) && !/delivery status notification|undeliverable|delivery (has )?failed|address not found|returned mail/i.test(String(e?.subject ?? ""))) continue;
    for (const m of `${e?.subject ?? ""} ${e?.body ?? ""}`.matchAll(/[a-z0-9][a-z0-9._%+-]{0,40}@[a-z0-9][a-z0-9.-]{1,60}\.[a-z]{2,10}/gi)) out.add(m[0].toLowerCase());
  }
  return out;
}
