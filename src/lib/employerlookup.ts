/**
 * What an employer is, from Wikipedia's public pages (free, no key): one sentence such as "iPlay America is an
 * indoor amusement park and family entertainment center in Freehold Township, New Jersey." It is used only to tell
 * what kind of job a role was (rolelibrary.ts familyOf) and to show the person what was found; nothing from it is
 * written onto a resume. Pure: the server function fetches, these read.
 */

/** The best page title from Wikipedia's open search answer ([query, [titles], [descriptions], [urls]]), or null. */
export function titleFromOpenSearch(answer: unknown, company: string): string | null {
  if (!Array.isArray(answer) || !Array.isArray(answer[1])) return null;
  const titles = (answer[1] as unknown[]).map((t) => String(t ?? "")).filter(Boolean);
  if (!titles.length) return null;
  const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const want = flat(company);
  // The page named as the employer is (iPlay America for "I Play America"), else the first that starts with its name.
  return titles.find((t) => flat(t) === want) ?? titles.find((t) => flat(t).startsWith(want) && want.length >= 4) ?? null;
}

/** The first one or two sentences of a page summary (REST v1 /page/summary), or null where it is not an article. */
export function aboutFromSummary(summary: unknown): string | null {
  const s = summary as { type?: string; extract?: string } | null;
  if (!s || s.type === "disambiguation" || typeof s.extract !== "string") return null;
  const text = s.extract.replace(/\s+/g, " ").trim();
  if (text.length < 20) return null;
  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z])/).slice(0, 2).join(" ");
  return sentences.slice(0, 320);
}
