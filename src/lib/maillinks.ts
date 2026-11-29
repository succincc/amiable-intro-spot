// ============================================================================
// maillinks.ts — the links of an HTML email, kept beside its text.
//
// An employer's "Complete your questionnaire" or "Pick a time" is a button:
// its words are in the message and its address is in the markup. Read as
// text, the address was lost, and with it the only way to say where the
// person (or, for a factual form, the form engine) should go: two of six
// assessment invitations on record had no link at all.
//
// The addresses are now kept, at the END of the stored text under a line of
// their own, each with the words the button carried. What a message is, and
// which application it is about, are still read from its words alone
// (`withoutLinks`): an address names sites and companies in passing, and
// neither the classifier nor the matcher is to be swayed by them.
//
// Pure, relative imports only.
// ============================================================================

export const LINKS_MARK = "\n\n[Links in this message]\n";

/** A message's own words, without the links kept beneath them. */
export function withoutLinks(body: string | null | undefined): string {
  const t = String(body ?? "");
  const at = t.indexOf(LINKS_MARK);
  return at < 0 ? t : t.slice(0, at);
}

const decode = (s: string) =>
  s
    .replace(/&amp;/gi, "&")
    .replace(/&#x2F;/gi, "/")
    .replace(/&#x3D;|&#61;/gi, "=")
    .replace(/&#38;/g, "&")
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");

/** Links nobody follows to answer an employer: leaving a list, a policy, a picture, a social page. */
const NOT_AN_ACTION = /unsubscribe|opt-?out|email-?preferences|manage-?preferences|privacy|terms(?:-of|\b)|cookie|\.(?:png|jpe?g|gif|svg|ico|css|woff2?)(?:[?#]|$)|(?:^|\.)(?:facebook|twitter|instagram|youtube|tiktok|pinterest)\.com|(?:^|\/\/)(?:www\.)?x\.com\/|linkedin\.com\/(?:company|school|showcase)|apps\.apple\.com|play\.google\.com/i;

/** The links of an HTML message a reader could act on, with the words each carried; in order, each address once. */
export function htmlLinks(html: string | null | undefined, max = 12): Array<{ label: string; url: string }> {
  const out: Array<{ label: string; url: string }> = [];
  const seen = new Set<string>();
  const re = /<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a\s*>/gi;
  for (const m of String(html ?? "").matchAll(re)) {
    const url = decode(String(m[1] ?? m[2] ?? m[3] ?? "")).trim();
    if (!/^https?:\/\//i.test(url) || url.length > 1500 || /\s/.test(url)) continue;
    if (NOT_AN_ACTION.test(url)) continue;
    if (seen.has(url)) continue;
    const label = decode(String(m[4] ?? "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 80);
    if (NOT_AN_ACTION.test(label) && !/assess|interview|schedul|questionnaire|complete|start|begin|confirm/i.test(label)) continue;
    seen.add(url);
    out.push({ label: label || "link", url });
    if (out.length >= max) break;
  }
  return out;
}

/** The text with the HTML's links beneath it, each once and none the text already shows. */
export function withLinks(text: string, html: string | null | undefined): string {
  const body = String(text ?? "");
  const links = htmlLinks(html).filter((l) => !body.includes(l.url));
  if (!links.length) return body;
  return `${body.replace(/\s+$/, "")}${LINKS_MARK}${links.map((l) => `${l.label}: ${l.url}`).join("\n")}`;
}
