/**
 * When a posting was put up, as its own page says.
 *
 * The owner's rule is that a posting is applied to only if it was put up
 * within the freshness window (fresh.mjs). A posting whose list gave no date
 * cannot be shown to meet it, and outside Workday such postings were simply
 * never taken from the queue: fifteen qualified postings sat as "waiting
 * its turn" with no turn coming. The date is usually on the posting's own
 * page, in one of three forms: the structured data search engines read
 * (JobPosting.datePosted), a meta tag with the same name, or the words
 * "Posted 3 days ago" / "Posted on November 20, 2026" / "Date posted:
 * 11/20/2026". This reads those and nothing else. A page that says none of
 * them gives no date, and the posting stays as it was.
 */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function iso(d) {
  return d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
}

function jsonLdDates(html) {
  const out = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    let data;
    try { data = JSON.parse(m[1].trim().replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, "")); } catch { continue; }
    const walk = (node, depth = 0) => {
      if (!node || depth > 4) return;
      if (Array.isArray(node)) return node.forEach((n) => walk(n, depth + 1));
      if (typeof node !== "object") return;
      if ([].concat(node["@type"] ?? []).map(String).includes("JobPosting") && node.datePosted) out.push(String(node.datePosted));
      if (node["@graph"]) walk(node["@graph"], depth + 1);
    };
    walk(data);
  }
  return out;
}

/**
 * @param html  the posting page as fetched
 * @param now   ms, for "N days ago"
 * @returns { at: ISO string, how: "structured data" | "meta tag" | "the page's words" } or null
 */
export function postedFrom(html, now = Date.now()) {
  const page = String(html ?? "");
  for (const d of jsonLdDates(page)) {
    const at = iso(new Date(d));
    if (at && new Date(at).getTime() <= now + 86_400_000) return { at, how: "structured data" };
  }
  const meta = page.match(/<meta[^>]+(?:itemprop|property|name)=["'](?:datePosted|article:published_time|job:posted_date)["'][^>]+content=["']([^"']+)["']/i)
    ?? page.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:itemprop|property|name)=["'](?:datePosted|article:published_time)["']/i);
  if (meta) {
    const at = iso(new Date(meta[1]));
    if (at) return { at, how: "meta tag" };
  }
  const text = page.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").toLowerCase();
  const day = 86_400_000;
  let m = text.match(/\b(?:posted|date posted|posting date|published)\s*:?\s*(today|just now|yesterday|(\d{1,3})\+?\s*(day|days|hour|hours|week|weeks|month|months)\s+ago)\b/);
  if (m) {
    const n = Number(m[2] ?? 0);
    const unit = m[3] ?? "";
    const back = /today|just now/.test(m[1]) ? 0 : m[1] === "yesterday" ? day : /hour/.test(unit) ? n * 3_600_000 : /week/.test(unit) ? n * 7 * day : /month/.test(unit) ? n * 30 * day : n * day;
    return { at: new Date(now - back).toISOString(), how: "the page's words" };
  }
  m = text.match(/\b(?:posted(?: on)?|date posted|posting date|published(?: on)?)\s*:?\s*([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/);
  if (m && MONTHS.includes(m[1].slice(0, 3))) {
    const at = iso(new Date(Date.UTC(Number(m[3]), MONTHS.indexOf(m[1].slice(0, 3)), Number(m[2]))));
    if (at) return { at, how: "the page's words" };
  }
  m = text.match(/\b(?:posted(?: on)?|date posted|posting date|published(?: on)?)\s*:?\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (m) {
    const at = iso(new Date(Date.UTC(Number(m[3]), Number(m[1]) - 1, Number(m[2]))));
    if (at) return { at, how: "the page's words" };
  }
  m = text.match(/\b(?:posted(?: on)?|date posted|posting date|published(?: on)?)\s*:?\s*(\d{4})-(\d{2})-(\d{2})\b/);
  if (m) {
    const at = iso(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))));
    if (at) return { at, how: "the page's words" };
  }
  return null;
}
