// A stored job-board session that the board no longer accepts, for the
// session-expired scenario (scenarios.mjs). The engine's own board code
// (major-boards-engine.mjs: restoreBoardSession, ensureBoardAuth,
// captureBoardSession) runs in a real Chromium against a stand-in board:
// every request for the board's address is answered by this file, in the
// browser, and anything else that is not this machine is refused, so no
// real board is reached. The account goes in and out of the real database
// API the way apply.mjs does it, sealed on the way in and opened on the way
// out (sealed.mjs).
//
// For each synthetic person: a board account is stored with a session
// cookie the board has expired; it is restored into a browser; the board
// refuses it; a fresh sign-in is made with the stored password; the fresh
// session replaces the stale one in the database, sealed; and a second
// browser restored from the database is let in without signing in again.
//
// Prints one JSON line of counts.
import "../../quiet.mjs";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { restoreBoardSession, ensureBoardAuth, captureBoardSession } from "../../major-boards-engine.mjs";
import { sealKeys, sealPasswordsIn, openPasswordsIn, isSealed, open } from "../../sealed.mjs";

const REST = process.env.E2E_REST_URL;
const DB = process.env.E2E_DB || "apn_e2e";
const N = Number(process.env.E2E_PEOPLE || 2);
const HOST = "linkedin.com";
const uid = (i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
const emailOf = (i) => `person${i + 1}@example.test`;
const boardPassword = (i) => `board-pass-person${i + 1}`;
const keys = await sealKeys();

async function tokenFor(i) {
  const r = await fetch(`${REST}/auth/v1/token?grant_type=password`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: emailOf(i), password: `synthetic-${i + 1}` }) });
  return (await r.json()).access_token;
}
/** As apply.mjs's db(): site_accounts sealed on the way in, opened on the way out. */
async function db(i, p, init = {}) {
  if (init.body) init = { ...init, body: await sealPasswordsIn(init.body, keys) };
  const res = await fetch(`${REST}/rest/v1/${p}`, { ...init, headers: { apikey: "e2e", Authorization: `Bearer ${await tokenFor(i)}`, "content-type": "application/json", ...(init.headers ?? {}) } });
  if (!res.ok) throw new Error(`DB ${res.status}`);
  const text = await res.text();
  const rows = text ? JSON.parse(text) : null;
  return Array.isArray(rows) ? openPasswordsIn(rows, keys) : rows;
}
const saveAccount = (i, row) => db(i, "site_accounts?on_conflict=user_id,host", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(row) });

// The stand-in board: who holds which session, and every sign-in.
const live = new Map(); // session value -> person
const tally = { staleRefused: 0, signIns: 0, signInsRefused: 0, outsideRefused: 0 };
const signInsBy = new Map(); // person -> fresh sign-ins
const page = (body) => `<!doctype html><html><head><title>Jobs</title></head><body>${body}</body></html>`;
const signedIn = `<nav aria-label="Primary"><a href="/feed/">Home</a></nav>`;
async function board(context, route) {
  const req = route.request();
  const url = new URL(req.url());
  if (/^(127\.0\.0\.1|localhost)$/.test(url.hostname)) return route.continue();
  if (!(url.hostname === HOST || url.hostname.endsWith(`.${HOST}`))) { tally.outsideRefused++; return route.abort(); }
  if (req.resourceType() !== "document") return route.fulfill({ status: 204, body: "" });
  // What the browser holds for the board is what it would send.
  const held = (await context.cookies(`https://www.${HOST}/`)).find((c) => c.name === "li_at")?.value;
  const who = held ? live.get(held) : undefined;
  if (held && who === undefined) tally.staleRefused++;
  if (url.pathname === "/login") {
    return route.fulfill({ contentType: "text/html", body: page(`<h1>Sign in</h1><form method="post" action="/uas/authenticate"><input id="username" name="session_key" type="text"><input id="password" name="session_password" type="password"><button type="submit">Sign in</button></form>`) });
  }
  if (url.pathname === "/uas/authenticate" && req.method() === "POST") {
    const f = new URLSearchParams(req.postData() ?? "");
    const i = Number((String(f.get("session_key")).match(/^person(\d+)@example\.test$/) ?? [])[1]) - 1;
    if (!(i >= 0) || f.get("session_password") !== boardPassword(i)) {
      tally.signInsRefused++;
      return route.fulfill({ contentType: "text/html", body: page(`<p role="alert">Wrong email or password.</p><form method="post" action="/uas/authenticate"><input id="username" name="session_key"><input id="password" name="session_password" type="password"><button type="submit">Sign in</button></form>`) });
    }
    tally.signIns++;
    signInsBy.set(i, (signInsBy.get(i) ?? 0) + 1);
    const fresh = `fresh-board-session-${crypto.randomBytes(8).toString("hex")}`;
    live.set(fresh, i);
    return route.fulfill({ contentType: "text/html", headers: { "set-cookie": `li_at=${fresh}; Domain=.${HOST}; Path=/; Secure; HttpOnly; SameSite=Lax` }, body: page(`${signedIn}<h1>Your feed</h1>`) });
  }
  if (who !== undefined) return route.fulfill({ contentType: "text/html", body: page(`${signedIn}<h1>Store Associate</h1><p>Synthetic Board Employer</p>`) });
  return route.fulfill({ contentType: "text/html", body: page(`<a class="nav__button-secondary" href="/login">Sign in</a><h1>Store Associate</h1>`) });
}

const browser = await chromium.launch({ args: ["--no-sandbox"] });
const out = { people: N, staleSessionsRestored: 0, freshSignIns: 0, sessionsReplacedInDatabase: 0, staleCookieStillStored: 0, storedSealedWithCurrentKey: 0, passwordsSealed: 0, letInAgainWithoutSignIn: 0, errors: 0 };
const current = keys[0]?.id;
const person = async (i) => {
  // Stored as the panel stores a synced session: sealed.
  await saveAccount(i, { host: HOST, email: emailOf(i), password: boardPassword(i), status: "active", session_state: { cookies: [{ name: "li_at", value: `expired-board-session-person${i + 1}`, domain: `.${HOST}`, path: "/", secure: true, httpOnly: true }], captured_at: "2026-11-01T00:00:00Z" }, session_updated_at: new Date(Date.now() - 20 * 86400_000).toISOString() });
  // As apply.mjs reads it, and restores it.
  const [account] = await db(i, `site_accounts?host=ilike.*${HOST}*&select=*`);
  const ctx = await browser.newContext();
  await ctx.route("**/*", (route) => board(ctx, route));
  if ((await restoreBoardSession(ctx, account.session_state, "linkedin")) > 0) out.staleSessionsRestored++;
  const pg = await ctx.newPage();
  await pg.goto(`https://www.${HOST}/jobs/view/${i * 1000 + 900}/`, { waitUntil: "domcontentloaded" });
  const before = signInsBy.get(i) ?? 0;
  const auth = await ensureBoardAuth(pg, "linkedin", account, {
    onSessionUpdated: (fresh) => saveAccount(i, { host: account.host, email: account.email, password: account.password, status: "active", session_state: fresh, session_updated_at: new Date().toISOString() }),
  });
  if (auth.ok && (signInsBy.get(i) ?? 0) === before + 1) out.freshSignIns++;
  await ctx.close();
  // Straight from the database: sealed, and the stale cookie gone.
  const raw = JSON.parse(execFileSync("psql", ["-U", "postgres", "-d", DB, "-qtA", "-c", `select json_build_object('p', password, 's', session_state #>> '{}') from site_accounts where user_id = '${uid(i)}' and host = '${HOST}'`], { encoding: "utf8" }));
  if (isSealed(raw.p)) out.passwordsSealed++;
  if (isSealed(raw.s) && raw.s.split(":")[2] === current) out.storedSealedWithCurrentKey++;
  const stored = JSON.parse(await open(raw.s, "site_accounts.session_state", keys));
  const values = (stored.cookies ?? []).filter((c) => c.name === "li_at").map((c) => c.value);
  if (values.some((v) => /^expired-/.test(v))) out.staleCookieStillStored++;
  if (values.length && values.every((v) => live.get(v) === i)) out.sessionsReplacedInDatabase++;
  // A second browser, restored from what is stored now: let in as is.
  const [again] = await db(i, `site_accounts?host=ilike.*${HOST}*&select=*`);
  const ctx2 = await browser.newContext();
  await ctx2.route("**/*", (route) => board(ctx2, route));
  await restoreBoardSession(ctx2, again.session_state, "linkedin");
  const pg2 = await ctx2.newPage();
  await pg2.goto(`https://www.${HOST}/jobs/view/${i * 1000 + 901}/`, { waitUntil: "domcontentloaded" });
  const n0 = signInsBy.get(i) ?? 0;
  const auth2 = await ensureBoardAuth(pg2, "linkedin", again, {});
  if (auth2.ok && (signInsBy.get(i) ?? 0) === n0 && (await captureBoardSession(ctx2, "linkedin"))) out.letInAgainWithoutSignIn++;
  await ctx2.close();
};
// Five at a time.
const line = Array.from({ length: N }, (_, i) => i);
await Promise.all(Array.from({ length: Math.min(5, N) }, async () => {
  while (line.length) {
    const i = line.shift();
    await person(i).catch(() => { out.errors++; });
  }
}));
await browser.close();
Object.assign(out, { staleCookiesRefusedByBoard: tally.staleRefused, signInsRefused: tally.signInsRefused, outsideRequestsRefused: tally.outsideRefused });
out.ok = out.errors === 0 && [out.staleSessionsRestored, out.freshSignIns, out.sessionsReplacedInDatabase, out.storedSealedWithCurrentKey, out.passwordsSealed, out.letInAgainWithoutSignIn].every((x) => x === N) && out.staleCookieStillStored === 0 && out.staleCookiesRefusedByBoard >= N;
console.log(JSON.stringify(out));
