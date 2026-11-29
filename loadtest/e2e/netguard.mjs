// Loaded ahead of the engine (NODE_OPTIONS=--import) in the certification
// scenarios: every model provider answers 429, as an exhausted free quota
// does, and every address that is not this machine is refused. Nothing real
// is reached whatever key the run carries.
//
// Each call is noted, one JSON line in E2E_NET_LOG: whose process asked
// (AP_ACT_AS, or the owner), which provider, a short hash of the key it
// carried (never the key), and the synthetic employer named in what was
// sent, so the scenario can tell whose allowance a call would have spent.
import crypto from "node:crypto";
import fs from "node:fs";

const MODEL_HOSTS = /(^|\.)(generativelanguage\.googleapis\.com|api\.groq\.com|openrouter\.ai|api\.openai\.com|api\.anthropic\.com)$/i;
const LOCAL = /^(127\.0\.0\.1|localhost|\[::1\]|::1)$/i;
const LOG = process.env.E2E_NET_LOG || "";
const real = globalThis.fetch;

const keyOf = (headers) => {
  const h = new Headers(headers ?? {});
  const k = h.get("x-goog-api-key") || (h.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return k ? crypto.createHash("sha256").update(k).digest("hex").slice(0, 8) : "";
};
const note = (o) => {
  if (!LOG) return;
  try { fs.appendFileSync(LOG, `${JSON.stringify({ who: process.env.AP_ACT_AS || "owner", at: Date.now(), ...o })}\n`); } catch { /* a note is never the point */ }
};

globalThis.fetch = async function guarded(input, init = {}) {
  const url = new URL(typeof input === "string" || input instanceof URL ? String(input) : input.url);
  if (LOCAL.test(url.hostname)) return real(input, init);
  if (MODEL_HOSTS.test(url.hostname)) {
    const headers = init.headers ?? (input instanceof Request ? input.headers : undefined);
    const body = typeof init.body === "string" ? init.body : "";
    const about = (body.match(/Synthetic Employer (\d+)/) ?? [])[1] ?? null;
    note({ kind: "model", host: url.hostname, key: keyOf(headers), about });
    return new Response(JSON.stringify({ error: { code: 429, message: "Resource has been exhausted (e.g. check quota).", status: "RESOURCE_EXHAUSTED" } }), {
      status: 429,
      headers: { "content-type": "application/json" },
    });
  }
  note({ kind: "refused", host: url.hostname });
  throw new TypeError(`fetch failed (e2e: ${url.hostname} is not on this machine)`);
};
