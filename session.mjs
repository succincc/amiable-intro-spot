/**
 * session.mjs: one database sign-in per round instead of one per script per
 * person (fc/dbeff; Lovable counted 241 sessions in 36 minutes on 1 Dec 2026).
 *
 * Every engine script signs in with the owner's address and password and
 * acts for a person through the x-act-as header, so every one of them made
 * the same session afresh. forusers.mjs now signs in once, keeps that
 * session in its own memory, refreshes it itself before it runs short, and
 * hands each script it starts the access token in an environment variable
 * of that child (AP_SESSION: never written to a file, never printed: quiet.mjs
 * secret()). This file, preloaded into the child (`node --import
 * ./session.mjs`), answers the script's own password sign-in with that
 * session while it has more than SESSION_MARGIN_S left. The refresh token
 * stays with forusers alone: a child is given a stand-in, and a child that
 * asks to refresh with it (or whose session runs short) signs in for itself
 * once, keeps that in its own memory, and answers its later sign-ins with it.
 * Two processes therefore never use the same refresh token (Supabase revokes
 * a session whose refresh token is used twice).
 *
 * Who a script acts for is unchanged: it is the owner's session either way
 * and x-act-as on each request, so every row-level rule holds as before.
 * Without AP_SESSION (a script run on its own, or forusers' session failed)
 * it installs nothing and the script signs in as it always has.
 */
import { signInBody, signInEmail } from "./enginecreds.mjs";
import { secret } from "./quiet.mjs";

/** Seconds a handed session must still have left to be used. */
export const SESSION_MARGIN_S = 600;
/** The stand-in a child is given instead of forusers' refresh token. */
export const HANDOFF_REFRESH = "ap-session-handoff";

/** The handed session, from AP_SESSION, or null. */
export function handedSession(env = process.env) {
  try {
    const s = JSON.parse(env.AP_SESSION || "null");
    return s && typeof s.access_token === "string" && Number.isFinite(Number(s.expires_at)) ? s : null;
  } catch {
    return null;
  }
}

/** Seconds left on a session ({ expires_at } in seconds). */
export const secondsLeft = (s, now = Date.now()) => (s ? Number(s.expires_at) - Math.floor(now / 1000) : -1);

/** What a child is handed of a sign-in's reply: everything but the refresh token. */
export function handoffOf(reply, now = Date.now()) {
  if (!reply?.access_token) return null;
  const expiresAt = Number(reply.expires_at) || Math.floor(now / 1000) + Number(reply.expires_in || 3600);
  return { access_token: reply.access_token, token_type: reply.token_type || "bearer", expires_at: expiresAt, user: reply.user ?? null };
}

/** The reply a script's sign-in gets from a kept session. */
export function replyFrom(s, now = Date.now()) {
  return { access_token: s.access_token, token_type: s.token_type || "bearer", expires_in: secondsLeft(s, now), expires_at: Number(s.expires_at), refresh_token: s.refresh_token || HANDOFF_REFRESH, user: s.user ?? null };
}

/**
 * Installs the fetch wrapper. `counts` says what it did, for the round's
 * line (sign-ins made, answered from the kept session).
 */
export function installSession({ env = process.env, target = globalThis } = {}) {
  const real = target.fetch;
  const base = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  if (!real || !base || target.__apSession) return null;
  const counts = { handed: 0, kept: 0, signIns: 0, refreshes: 0 };
  let kept = handedSession(env);
  // A session handed for another login (the engine's, to a job that keeps the owner's: enginecreds.mjs OWNER_RIGHTS) is not this script's.
  if (kept?.user?.email && String(kept.user.email).toLowerCase() !== String(signInEmail(env) ?? "").toLowerCase()) kept = null;
  if (kept) secret(kept.access_token);
  // Read once, then gone from this process's environment: nothing it starts
  // (a browser, a helper) inherits the token.
  delete env.AP_SESSION;
  const tokenUrl = `${base}/auth/v1/token?grant_type=`;
  const usable = () => kept && secondsLeft(kept) > SESSION_MARGIN_S;
  const asResponse = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  const signIn = async (init) => {
    const res = await real(`${tokenUrl}password`, { method: "POST", headers: init?.headers, body: signInBody(env) });
    counts.signIns++;
    if (!res.ok) return res;
    const body = await res.json();
    kept = { ...handoffOf(body), refresh_token: body.refresh_token };
    secret(kept.access_token, kept.refresh_token);
    return asResponse(body);
  };
  target.fetch = async function sessionFetch(input, init) {
    const url = typeof input === "string" ? input : input?.url ?? String(input);
    if (!url.startsWith(tokenUrl)) return real(input, init);
    const grant = url.slice(tokenUrl.length).split("&")[0];
    let body = {};
    try { body = JSON.parse(String(init?.body ?? "{}")); } catch { body = {}; }
    if (grant === "password" && body.email && body.email === signInEmail(env)) {
      if (usable()) { counts[kept.refresh_token ? "kept" : "handed"]++; return asResponse(replyFrom(kept)); }
      return signIn(init);
    }
    if (grant === "refresh_token" && body.refresh_token === HANDOFF_REFRESH) {
      // A child's own session from here on: one sign-in, kept.
      if (usable() && kept.refresh_token) { counts.kept++; return asResponse(replyFrom(kept)); }
      return signIn(init);
    }
    const res = await real(input, init);
    if (grant === "refresh_token" && res.ok && kept?.refresh_token && body.refresh_token === kept.refresh_token) {
      // The child refreshed its own session: keep the new one.
      const j = await res.clone().json().catch(() => null);
      if (j?.access_token) { kept = { ...handoffOf(j), refresh_token: j.refresh_token }; secret(kept.access_token, kept.refresh_token); counts.refreshes++; }
    }
    return res;
  };
  target.__apSession = counts;
  return counts;
}

// Installed only in a script forusers handed a session to (forusers itself
// imports this file for handoffOf and holds its own session).
if (process.env.AP_SESSION_REUSE !== "0" && process.env.AP_SESSION) installSession();
