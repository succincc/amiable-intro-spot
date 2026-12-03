// asr/life3 (security assessment of 3 Dec): an address a program may fetch from untrusted text (an OpenStreetMap
// record's website tag, an employer page's links, a redirect) only where it names a public site by name: http(s),
// no credentials, a dotted name that is not a bare number (no IP literal in any spelling: dotted, hex, bracketed v6),
// and no name that means something only inside a network. The same rule as discover.mjs publicAddress, kept
// standalone so a light module can use it without loading discovery. Pure.
export function publicAddress(raw) {
  let u;
  try { u = new URL(String(raw ?? "")); } catch { return false; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return false;
  const h = u.hostname.toLowerCase();
  if (!h.includes(".") || h.endsWith(".")) return false;
  if (/^\[|^[0-9.]+$|^0x/i.test(h)) return false;
  return !/(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain|home\.arpa)$/.test(h);
}

/**
 * fetch(url) following at most `hops` redirects itself, each one checked with publicAddress before it is asked
 * (an employer's page sending the program to this machine or a private network is never followed). Returns the
 * last Response with `finalUrl`, or null where an address was refused.
 */
export async function fetchPublic(url, init = {}, { hops = 4, fetchFn = fetch } = {}) {
  let at = String(url);
  for (let i = 0; i <= hops; i++) {
    if (!publicAddress(at)) return null;
    const res = await fetchFn(at, { ...init, redirect: "manual" });
    const loc = res.status >= 300 && res.status < 400 ? res.headers?.get?.("location") : null;
    if (!loc) return Object.assign(res, { finalUrl: at });
    try { at = new URL(loc, at).href; } catch { return null; }
  }
  return null;
}
