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
