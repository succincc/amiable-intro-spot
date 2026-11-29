// Whether two postings are the same job: the same role, at the same employer,
// in the same place.
//
// A posting has one address, and an address is what the queue tells postings
// apart by. But one job is often posted at several — the employer's own board
// and a feed that copies it, or the same opening re-listed under a new
// number — and an application to each is the same person applying twice.
//
// The owner's rule, in their examples: Manager at Staples in Hazlet NJ is not
// applied to twice. Manager at Staples in Freehold NJ is another job, and so
// is Cashier at Staples in Hazlet, Manager at ShopRite in Hazlet, and Manager
// at Staples in Hazlet NY. Several jobs at one employer is encouraged; the
// same one twice is not.

const STATE_CODES = {
  alabama: "al", alaska: "ak", arizona: "az", arkansas: "ar", california: "ca", colorado: "co", connecticut: "ct", delaware: "de",
  "district of columbia": "dc", florida: "fl", georgia: "ga", hawaii: "hi", idaho: "id", illinois: "il", indiana: "in", iowa: "ia",
  kansas: "ks", kentucky: "ky", louisiana: "la", maine: "me", maryland: "md", massachusetts: "ma", michigan: "mi", minnesota: "mn",
  mississippi: "ms", missouri: "mo", montana: "mt", nebraska: "ne", nevada: "nv", "new hampshire": "nh", "new jersey": "nj",
  "new mexico": "nm", "new york": "ny", "north carolina": "nc", "north dakota": "nd", ohio: "oh", oklahoma: "ok", oregon: "or",
  pennsylvania: "pa", "rhode island": "ri", "south carolina": "sc", "south dakota": "sd", tennessee: "tn", texas: "tx", utah: "ut",
  vermont: "vt", virginia: "va", washington: "wa", "west virginia": "wv", wisconsin: "wi", wyoming: "wy",
};
const CODES = new Set(Object.values(STATE_CODES));

const flat = (t) => String(t ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();

/** An employer's name without the words that come and go between listings. */
export function employerKey(name) {
  return flat(name).replace(/\b(inc|incorporated|llc|ltd|limited|corp|corporation|co|company|plc|lp|llp|holdings|group|the)\b/g, " ").replace(/\s+/g, " ").trim();
}

/** A role's name without a requisition number or the place tacked on the end. */
export function roleKey(title) {
  return flat(String(title ?? "").replace(/\s*[-–—|(#]\s*(req|r|job|id|jr)?[-\s#]*\d{3,}\)?\s*$/i, "")).replace(/\s+/g, " ").trim();
}

/**
 * A place as town and state: "Hazlet, NJ", "Hazlet, New Jersey, United
 * States" and "US-NJ-Hazlet" are one place; "Hazlet, NY" is another. A place
 * that names no town is kept as it reads, and no place at all is its own
 * place — two postings that both say nothing are taken to be the same.
 */
export function placeKey(location) {
  const raw = String(location ?? "").trim();
  if (!raw) return "";
  const coded = raw.match(/^([A-Z]{2})-([A-Z]{2})-(.+)$/);
  const parts = (coded ? [coded[3], coded[2]] : raw.split(/[,;|/]| - /)).map((p) => flat(p)).filter(Boolean);
  let state = "";
  let town = "";
  for (const p of parts) {
    if (/^(us|usa|united states|united states of america)$/.test(p)) continue;
    const code = STATE_CODES[p] ?? (CODES.has(p) ? p : null);
    if (code && !state) { state = code; continue; }
    // "hazlet nj" in one piece.
    const tail = p.match(/^(.+)\s([a-z]{2})$/);
    if (!town && tail && CODES.has(tail[2])) { town = tail[1]; if (!state) state = tail[2]; continue; }
    if (!town) town = p.replace(/\b\d{5}\b/g, "").trim();
  }
  return `${town}|${state}`;
}

/** The three together: what makes a posting the job it is. */
export function jobKey(job) {
  const role = roleKey(job?.title);
  const employer = employerKey(job?.company);
  if (!role || !employer) return null;
  return `${employer}::${role}::${placeKey(job?.location)}`;
}

// ---------------------------------------------------------------------------
// The same posting from several sources: one row.
//
// Discovery (discover.mjs) reads a job board's feed, a government portal,
// an employer's map and its hiring system, and often meets one opening in
// two or three of them. They are one row, kept under the address that is
// the employer's own (its hiring system, or its own site), with whatever
// the others add that it lacks (a date, a range of pay, a place).

const TRACKING = /^(utm_[a-z]+|gh_src|gh_jid_src|source|src|ref|referrer|refid|ccuid|codes|jobsource|iis|iisn|mode|trk|trackid|campaign|cmp|fbclid|gclid|msclkid|_ga|lang|locale)$/i;

/** An address without what only says where a visitor came from: one posting, one address. */
export function canonicalUrl(raw) {
  let u;
  try { u = new URL(String(raw ?? "").trim()); } catch { return null; }
  u.hash = "";
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  u.searchParams.sort();
  u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
  u.protocol = "https:";
  return u.toString().replace(/\/(\?|$)/, "$1").replace(/\?$/, "");
}

/** A posting's own number, where its system writes one in its address (requisition, posting id). */
export function postingNumber(raw) {
  const s = String(raw ?? "");
  const m = s.match(/[_/-](R-?\d{4,}|JR-?\d{4,}|REQ-?\d{4,}|\d{5,})(?:[/?#_-]|$)/i) ?? s.match(/[?&](?:gh_jid|jobid|job_id|reqid|req_id|requisitionid|postingid|jid|id)=([A-Za-z0-9-]{4,})/i);
  return m ? m[1].toUpperCase().replace(/^(R|JR|REQ)-?/, "$1") : null;
}

/**
 * How directly a source leads to the employer, lower is better:
 *   0  the employer's hiring system (a system's own list)
 *   1  the employer's own site (its map, its JobPosting data)
 *   2  a government portal, a university's or a hospital's own (the
 *      employer's own, for a public employer)
 *   3  a feed the employer or an association publishes; a staffing firm's
 *      (the firm is the employer the application goes to)
 *   4  a board or an aggregator's feed
 */
export const SOURCE_RANK = { ats: 0, employer_system: 0, employer_site: 1, government: 2, education: 2, health: 2, feed: 3, association: 3, staffing: 3, board: 4, aggregator: 4 };
export function rankOf(p) {
  const r = SOURCE_RANK[p?.source_kind];
  return r === undefined ? 4 : r;
}

/**
 * Many normalised postings (postingnorm.mjs) to one per job. Two are one
 * where their addresses are one (canonicalUrl), where they carry the same
 * posting number at the same employer, or where jobKey (employer, role,
 * place) says so. The kept one is the most direct (rankOf; then the one
 * with a date, then the longer text); what it lacks is filled from the
 * others. Answers { kept: [...], merged: n, groups: [[sources]] }.
 */
export function mergeSame(postings) {
  const parent = postings.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const join = (a, b) => { const x = find(a), y = find(b); if (x !== y) parent[y] = x; };
  const by = new Map();
  const link = (k, i) => { if (!k) return; if (by.has(k)) join(by.get(k), i); else by.set(k, i); };
  postings.forEach((p, i) => {
    link(`u:${canonicalUrl(p.url)}`, i);
    if (p.apply_url && p.apply_url !== p.url) link(`u:${canonicalUrl(p.apply_url)}`, i);
    const firm = employerKey(p.company);
    for (const id of [...(p.ids ?? []), postingNumber(p.url)].filter(Boolean)) if (firm) link(`n:${firm}:${String(id).toUpperCase()}`, i);
    link(`k:${jobKey(p)}`, i);
  });
  const groups = new Map();
  postings.forEach((p, i) => { const r = find(i); (groups.get(r) ?? groups.set(r, []).get(r)).push(p); });
  const kept = [];
  const shapes = [];
  for (const list of groups.values()) {
    const sorted = [...list].sort((a, b) => rankOf(a) - rankOf(b) || (b.posted_at ? 1 : 0) - (a.posted_at ? 1 : 0) || String(b.description ?? "").length - String(a.description ?? "").length);
    const best = { ...sorted[0] };
    for (const o of sorted.slice(1)) {
      best.posted_at ??= o.posted_at;
      // The earliest date any source gives is when it went up.
      if (o.posted_at && best.posted_at && Date.parse(o.posted_at) < Date.parse(best.posted_at)) best.posted_at = o.posted_at;
      best.closes_at ??= o.closes_at;
      best.salary ??= o.salary;
      best.qualifications ??= o.qualifications;
      if (!best.employment_type?.length && o.employment_type?.length) best.employment_type = o.employment_type;
      if (!best.location && o.location) { best.location = o.location; best.place = o.place; }
      if (String(o.description ?? "").length > String(best.description ?? "").length * 2) best.description = o.description;
    }
    best.also = sorted.slice(1).map((o) => o.source_kind ?? "other");
    kept.push(best);
    if (list.length > 1) shapes.push(sorted.map((o) => o.source_kind ?? "other"));
  }
  return { kept, merged: postings.length - kept.length, groups: shapes };
}

// ---------------------------------------------------------------------------
// The same role under another listing's dress
//
// jobKey above is strict on purpose: it decides what is never applied to
// twice, and what is one row. A job board dresses a title and a place its
// own way ("Asst. Store Mgr (Part-Time) - Hazlet, NJ 07730" for the
// employer's "Assistant Store Manager"), so a board posting is matched to
// the employer's own posting by a wider reading (boardroute.mjs): the same
// words of the role in any order, short forms written out, a place or a
// requisition number tacked on left off; the same employer under the words
// that come and go round its name; the same town. Wider, never loose: a
// word more or a word less is another role ("Manager" is not "Assistant
// Manager"), a level is part of the role, and two listings that both say
// part-time and full-time, or two shifts, or two states, are two jobs.
// ---------------------------------------------------------------------------

const SHORT = {
  sr: "senior", snr: "senior", jr: "junior", jnr: "junior", mgr: "manager", mngr: "manager", mgmt: "management", asst: "assistant", assoc: "associate",
  rep: "representative", reps: "representative", coord: "coordinator", supv: "supervisor", supvr: "supervisor", spvr: "supervisor", exec: "executive",
  dir: "director", vp: "vice president", svp: "senior vice president", avp: "assistant vice president", admin: "administrator", eng: "engineer", engr: "engineer",
  dev: "developer", ops: "operations", svc: "service", svcs: "service", cust: "customer", acct: "account", accts: "account", mktg: "marketing",
  hr: "human resources", qa: "quality assurance", it: "information technology", tech: "technician", spec: "specialist", rn: "registered nurse",
  lpn: "licensed practical nurse", cna: "certified nursing assistant", cdl: "commercial driver license", gm: "general manager", agm: "assistant general manager",
  whse: "warehouse", maint: "maintenance", mfg: "manufacturing", dept: "department", dist: "distribution", ctr: "center", centre: "center", pharm: "pharmacy",
};
const ROMAN = { i: "1", ii: "2", iii: "3", iv: "4", v: "5" };
// Words a listing adds that are no part of the role. Kept short on purpose:
// "hiring", "opening", "job", "sign" and "new" are each part of a real role
// ("Hiring Manager", "Opening Manager", "Job Coach", "Sign Installer", "New
// Business Analyst"), so those go only as the phrases below.
const FILLER = new Set(["of", "the", "and", "a", "an", "for", "in", "at", "to", "with", "on", "urgent", "urgently", "needed", "wanted", "immediately", "opportunity"]);
const DRESSING = /\b(now hiring|hiring now|we(?:'| a)?re hiring|hiring immediately|immediate(?:ly)? (?:start|hire|hiring|opening)s?|(?:sign[- ]?on|signing|retention|hiring) bonus(?:es)?(?: (?:available|offered|eligible))?|apply (?:now|today)|new (?:opening|position)s?|job (?:opening|opportunity)|great (?:pay|benefits)|weekly pay|paid (?:weekly|training))\b[:!]?/gi;
const WORKPLACE = /^(remote|hybrid|on ?site|in ?office|in ?person|work from home|wfh|virtual|telework|anywhere|nationwide|usa?|united states)$/;

// "Contract" set off on its own ("(Contract)", "- Contract"): the hours.
// Inside a role ("Contract Administrator") it is the role's own word.
const SET_OFF_CONTRACT = /(?:[([]|\s[-–—|]\s|,\s*)\s*(?:contract|contractor|contract[- ]to[- ]hire|c2h)\s*(?:[)\]]|$|\s[-–—|]\s|,)/i;

/** What a title says of the hours, where it says: part, full, temp, seasonal, contract, intern (or null). */
export function hoursOf(title) {
  const t = flat(title);
  if (/\bpart time\b|\bparttime\b/.test(t)) return "part";
  if (/\bfull time\b|\bfulltime\b/.test(t)) return "full";
  if (/\bseasonal\b/.test(t)) return "seasonal";
  if (/\b(temp|temporary)\b/.test(t)) return "temp";
  if (/\b(intern|internship)\b/.test(t)) return "intern";
  if (SET_OFF_CONTRACT.test(String(title ?? ""))) return "contract";
  return null;
}

/** The hours as a posting's own employment type says them (jobs.employment_type), where it says one thing (or null). */
export function hoursOfType(types) {
  const list = (Array.isArray(types) ? types : types ? [types] : []).map((x) => String(x).toLowerCase().replace(/[^a-z]+/g, "_"));
  const kinds = new Set(list.map((x) => (/part/.test(x) ? "part" : /full/.test(x) ? "full" : /season/.test(x) ? "seasonal" : /temp/.test(x) ? "temp" : /intern/.test(x) ? "intern" : /contract/.test(x) ? "contract" : null)).filter(Boolean));
  return kinds.size === 1 ? [...kinds][0] : null;
}

/** The shift a title names, where it names one (or null). */
export function shiftOf(title) {
  const t = flat(title);
  const m = t.match(/\b(1st|first|2nd|second|3rd|third|day|night|overnight|evening|weekend|morning|swing|graveyard)s?\s+shift\b/) ?? t.match(/\b(overnight|nights|evenings|weekends|mornings)\b/);
  if (!m) return null;
  const w = m[1].replace(/s$/, "");
  return { first: "1st", day: "1st", morning: "1st", second: "2nd", evening: "2nd", swing: "2nd", third: "3rd", night: "3rd", overnight: "3rd", graveyard: "3rd" }[w] ?? w;
}

const HOURS_WORDS = /\b(part[\s-]?time|full[\s-]?time|seasonal|temporary|temp|interns?|internship)\b/gi;
const SHIFT_WORDS = /\b(1st|first|2nd|second|3rd|third|day|night|overnight|evening|weekend|morning|swing|graveyard)s?\s+shift\b|\b(overnight|nights|evenings|weekends|mornings)\b/gi;
const PAY_WORDS = /\$\s?\d[\d.,]*\s*k?(\s*(-|to)\s*\$?\s?\d[\d.,]*\s*k?)?(\s*(\/|per|an|a)\s*(hr|hour|yr|year|wk|week|mo|month))?/gi;

/**
 * The words of a role, however a listing dresses its title: sorted, one of
 * each, short forms written out ("Sr." is senior, "Mgr" is manager), a
 * numeral for a level ("II" is 2), and without what is not the role (a
 * requisition number, pay, the hours and shift, "now hiring", a place or
 * "Remote" tacked on, given `location` to tell a town from a word). Two
 * titles are the same role where these are equal. Empty for no title.
 */
export function roleWords(title, location = "") {
  let t = String(title ?? "");
  if (!t.trim()) return "";
  t = t.replace(/\(?\b(req(uisition)?|job|id|jr|r|ref|posting)\s*(id|no|number|#)?[-\s#:]*\d{3,}\)?/gi, " ").replace(/#\s*\d+/g, " ").replace(/\b\d{5,}\b/g, " ");
  t = t.replace(PAY_WORDS, " ").replace(DRESSING, " ").replace(SET_OFF_CONTRACT, " - ").replace(HOURS_WORDS, " ").replace(SHIFT_WORDS, " ").replace(/\b(level|lvl|grade)\s+(\d+|[ivx]{1,3})\b/gi, " $2 ");
  const here = placesOf(location);
  const towns = here.map((p) => p.town).filter(Boolean);
  const states = here.map((p) => p.state).filter(Boolean);
  // A piece set off by a dash, a bar, brackets or a comma that is only a
  // place or a way of working is the listing's, not the role's. Two letters
  // are a state only where they can be: the posting's own state, or after
  // a town and a comma. "Nurse - OR" is an operating room wherever the
  // posting is not in Oregon; "Technologist - CT" likewise.
  const isStateName = (f) => Boolean(STATE_CODES[f]);
  const isOwnCode = (f) => CODES.has(f) && states.includes(f);
  const isState = (f) => isStateName(f) || isOwnCode(f);
  const afterTown = (f) => isStateName(f) || (CODES.has(f) && (!states.length || states.includes(f)));
  const isPlace = (p) => {
    const f = flat(p);
    if (!f || WORKPLACE.test(f) || isState(f) || towns.includes(f)) return true;
    // "Hazlet, NJ", "Hazlet NJ", "Hazlet, New Jersey, United States": a
    // town and its state and no more, never a role with a place after it.
    const parts = String(p).split(",").map((x) => flat(x)).filter(Boolean);
    if (parts.length > 3 || (parts.length === 3 && !/^(us|usa|united states|united states of america)$/.test(parts[2]))) return false;
    if (parts.length >= 2 && !afterTown(parts[1])) return false;
    const place = placesOf(p)[0];
    if (!place || !place.state || !place.town || f.split(" ").length > 5) return false;
    // "Hazlet NJ" in one piece: only where NJ can be the state.
    return parts.length >= 2 || !states.length || states.includes(place.state);
  };
  const kept = [];
  for (const piece of t.split(/\s[-–—|@]\s|[()[\]]|\s[-–—]$|^[-–—]\s/).map((p) => p.trim()).filter(Boolean)) {
    if (isPlace(piece)) continue;
    const subs = piece.split(/,\s*/).map((p) => p.trim()).filter(Boolean);
    for (let i = 0; i < subs.length; i++) {
      // "Hazlet, NJ" after a comma: the town before a state goes with it.
      if (i > 0 && i + 1 < subs.length && afterTown(flat(subs[i + 1]))) { i++; continue; }
      if (i > 0 && isPlace(subs[i])) continue;
      kept.push(subs[i]);
    }
  }
  const words = new Set();
  const list = flat(kept.join(" ")).split(" ").filter(Boolean);
  list.forEach((w, i) => {
    let x = SHORT[w] ?? w;
    // "II" for a level, read as a numeral only where it ends the title or a piece of it.
    if (ROMAN[w] && (i === list.length - 1 || w.length > 1)) x = ROMAN[w];
    for (let y of x.split(" ")) {
      if (FILLER.has(y) || WORKPLACE.test(y)) continue;
      if (y.length > 3 && y.endsWith("s") && !y.endsWith("ss")) y = y.slice(0, -1);
      if (y) words.add(y);
    }
  });
  return [...words].sort().join(" ");
}

/**
 * Whether two titles are one role by the wider reading: the same words, and
 * neither the hours nor the shift at odds. Part-time or full-time said on
 * one side only is a listing's dress and no disagreement; seasonal,
 * temporary, an internship, a contract or a shift said on one side only is
 * another posting (an employer writes those into its own title). `ta` and
 * `tb` are the postings' own employment types, where they are on record.
 */
export function sameRoleNear(a, b, la = "", lb = "", ta = null, tb = null) {
  const wa = roleWords(a, la);
  const wb = roleWords(b, lb);
  if (!wa || wa !== wb) return false;
  const ha = hoursOf(a) ?? hoursOfType(ta), hb = hoursOf(b) ?? hoursOfType(tb);
  if (ha !== hb) {
    if (ha && hb) return false;
    if (!["part", "full"].includes(ha ?? hb)) return false;
  }
  if (shiftOf(a) !== shiftOf(b)) return false;
  return true;
}

// Words listings add after an employer's name. Only at its end: before it
// they are the name ("US Foods", "Global Payments", "International Paper").
const FIRM_TAIL = /(?<!\b(?:of|the|and))\s+(usa|us|u s|u s a|north america|americas|international|intl|global|worldwide|stores?|careers?|jobs)$/;
const firmTail = (k) => {
  let out = k;
  for (let i = 0; i < 3; i++) {
    const cut = out.replace(FIRM_TAIL, "");
    if (cut === out || cut.replace(/\s+/g, "").length < 3) break;
    out = cut;
  }
  return out;
};

/**
 * An employer's name with the spaces out and the words listings add taken
 * off, so "Wal-Mart Stores, Inc.", "Walmart" and "Walmart USA" are one; a
 * name "doing business as" another answers for both. A list of the forms a
 * name may be known by (most often one).
 */
export function employerForms(name) {
  const raw = String(name ?? "").replace(/\([^)]*\)/g, " ");
  const parts = raw.split(/\s+(?:d\/?b\/?a|dba|doing business as|t\/a|trading as)\s+/i).map((p) => p.replace(/,?\s+an?\s+[\w&.' -]{2,40}\s+company\s*$/i, "").replace(/,?\s+(a\s+)?(subsidiary|division|member|part)\s+of\s+.*$/i, ""));
  const out = new Set();
  for (const p of parts) {
    const k = firmTail(employerKey(p)).replace(/\s+/g, "");
    if (k.length >= 2) out.add(k);
  }
  return [...out];
}

/** Whether two employer names are one employer by the wider reading. */
export function sameEmployerNear(a, b) {
  const fa = employerForms(a);
  const fb = new Set(employerForms(b));
  return fa.some((x) => fb.has(x));
}

const PLACE_SHORT = { st: "saint", ft: "fort", mt: "mount", twp: "township", hts: "heights", spgs: "springs", n: "north", s: "south", e: "east", w: "west" };

/**
 * The places a listing names, each as { town, state, remote }: "Hazlet, NJ
 * 07730", "Greater Hazlet Area", "Hazlet, New Jersey (On-site)" and
 * "US-NJ-Hazlet" are one town; "Hazlet, NJ; Freehold, NJ" is two; "Remote"
 * names none. An empty list for a place that says nothing.
 */
export function placesOf(location) {
  const raw = String(location ?? "").trim();
  if (!raw) return [];
  const out = [];
  // Several places: set apart by ";", a bar, a slash, "or", "and". (The words in
  // small letters only: "OR" after a town is Oregon.)
  for (let piece of raw.split(/\s*(?:;|\n|\s\|\s|\s\/\s|•)\s*|\s+(?:or|and)\s+|\s+&\s+/)) {
    let remote = false;
    piece = piece.replace(/\([^)]*\)/g, (m) => { if (/remote|work from home|virtual/i.test(m)) remote = true; return " "; });
    if (/\b(remote|work from home|virtual|telework|anywhere)\b/i.test(piece)) { remote = true; piece = piece.replace(/\b(fully |100% )?(remote|work from home|virtual|telework|anywhere)\b\s*(in|within|from|-|–|—|,|:)?\s*/gi, " "); }
    piece = piece.replace(/\b(hybrid|on-?site|in-?office|in-?person)\b/gi, " ").replace(/\b\d{5}(-\d{4})?\b/g, " ").replace(/\b(greater|metro(politan)?|area|region|city of|town of|township of|vicinity)\b/gi, " ").replace(/\s+/g, " ").trim().replace(/^[,\s-]+|[,\s-]+$/g, "");
    if (!piece) { if (remote) out.push({ town: "", state: "", remote: true }); continue; }
    const [town, state] = placeKey(piece).split("|");
    const words = town.split(" ").filter(Boolean).map((w, i) => (PLACE_SHORT[w] && (i === 0 || w.length > 1) ? PLACE_SHORT[w] : w));
    const t = words.join(" ");
    if (!t && !state) { if (remote) out.push({ town: "", state: "", remote: true }); continue; }
    out.push({ town: t, state: state ?? "", remote });
  }
  return out;
}

/**
 * Whether two listings' places can be one job's: one side saying nothing of
 * its place, or only "Remote" or a country, is no disagreement; otherwise a
 * town of one is a town of the other, and where both name a state, the same
 * state. Two states named are never one place.
 */
export function samePlaceNear(a, b) {
  const pa = placesOf(a).filter((p) => p.town || p.state);
  const pb = placesOf(b).filter((p) => p.town || p.state);
  if (!pa.length || !pb.length) return true;
  return pa.some((x) => pb.some((y) => {
    if (x.state && y.state && x.state !== y.state) return false;
    if (x.town && y.town) return x.town === y.town;
    // A state alone on one side: the same state is no disagreement.
    return Boolean(x.state && y.state);
  }));
}
