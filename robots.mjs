/**
 * What a site's robots file allows, read as the standard says (RFC 9309).
 *
 * The discovery reader (discover.mjs) asks an employer's site for its map
 * and its postings only where this says it may. The rules of the group that
 * names this program's agent are used, else those of the group for every
 * agent ("*"); the longest rule that matches a path decides, and of two as
 * long, the one that allows. "*" in a rule is any run of characters, "$" at
 * its end is the end of the address. A robots file that is not there (any
 * 4xx answer) allows everything; one that cannot be had (no answer, a 5xx)
 * allows nothing for the run: the standard's own rule.
 *
 * Crawl-delay is not in the standard, but where a site asks for it, it is
 * kept to (discover.mjs waits that long between two requests to the host).
 *
 * Pure: no fetching here.
 */

/** The product token this program goes by, for a robots group. */
export const AGENT = "applynow";

/**
 * A robots file as groups: [{ agents: [..], rules: [{ allow, path }], delay }],
 * and the sitemaps it names wherever they are in the file.
 */
export function parseRobots(text) {
  const groups = [];
  const sitemaps = [];
  let current = null;
  let lastWasAgent = false;
  for (const raw of String(text ?? "").split(/\r?\n|\r/)) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) continue;
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === "sitemap") {
      if (/^https?:\/\//i.test(value) && sitemaps.length < 50) sitemaps.push(value);
      continue;
    }
    if (key === "user-agent") {
      // Several agent lines in a row are one group.
      if (!lastWasAgent || !current) {
        current = { agents: [], rules: [], delay: null };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (key === "allow" || key === "disallow") {
      // An empty Disallow allows everything; it adds no rule.
      if (value === "" && key === "disallow") continue;
      if (value === "") continue;
      current.rules.push({ allow: key === "allow", path: value });
    } else if (key === "crawl-delay") {
      const n = Number(value);
      if (Number.isFinite(n) && n >= 0) current.delay = n;
    }
  }
  return { groups, sitemaps };
}

/** The group that speaks to this agent: its own by name, else "*", else none. */
export function groupFor(parsed, agent = AGENT) {
  const a = String(agent).toLowerCase();
  const mine = (parsed?.groups ?? []).filter((g) => g.agents.some((x) => x !== "*" && a.includes(x)));
  if (mine.length) return { rules: mine.flatMap((g) => g.rules), delay: mine.find((g) => g.delay !== null)?.delay ?? null };
  const all = (parsed?.groups ?? []).filter((g) => g.agents.includes("*"));
  if (all.length) return { rules: all.flatMap((g) => g.rules), delay: all.find((g) => g.delay !== null)?.delay ?? null };
  return { rules: [], delay: null };
}

const decodeSafe = (s) => {
  try { return decodeURIComponent(s); } catch { return s; }
};

/** Whether a rule's path matches an address's path (with its query). */
function matches(rule, path) {
  const end = rule.endsWith("$");
  const body = end ? rule.slice(0, -1) : rule;
  const re = new RegExp(`^${body.split("*").map((p) => decodeSafe(p).replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}${end ? "$" : ""}`);
  return re.test(decodeSafe(path));
}

/**
 * Whether this agent may fetch the address.
 * @param parsed  parseRobots(text), or { all: true } (no file), or { none: true } (could not be had)
 */
export function allowed(parsed, url, agent = AGENT) {
  if (parsed?.none) return false;
  if (parsed?.all) return true;
  let path;
  try {
    const u = new URL(url);
    path = (u.pathname || "/") + (u.search || "");
  } catch {
    return false;
  }
  if (path === "/robots.txt") return true;
  const { rules } = groupFor(parsed, agent);
  let best = null;
  for (const r of rules) {
    if (!matches(r.path, path)) continue;
    const len = r.path.length;
    if (!best || len > best.len || (len === best.len && r.allow && !best.allow)) best = { len, allow: r.allow };
  }
  return best ? best.allow : true;
}

/** Seconds the site asks between two requests, capped; null where it asks none. */
export function crawlDelay(parsed, agent = AGENT, cap = 30) {
  if (!parsed || parsed.all || parsed.none) return null;
  const d = groupFor(parsed, agent).delay;
  return d === null ? null : Math.min(cap, d);
}

/**
 * What an answer for /robots.txt means: the file read, everything allowed
 * (4xx: there is none), or nothing allowed this run (no answer, 5xx).
 */
export function robotsFrom(status, text) {
  if (status >= 200 && status < 300) return parseRobots(text);
  if (status >= 400 && status < 500) return { all: true, groups: [], sitemaps: [] };
  return { none: true, groups: [], sitemaps: [] };
}
