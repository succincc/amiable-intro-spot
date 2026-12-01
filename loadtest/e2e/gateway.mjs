// A stand-in for Supabase's front door, for the end-to-end test only: it
// signs synthetic people in (a password checked against the seed, a token
// signed with the test secret, as Supabase issues them) and passes every
// /rest/v1 request to PostgREST unchanged, headers and all. No real
// account, no real database: GATEWAY_USERS names the synthetic people.
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";

const PORT = Number(process.env.GATEWAY_PORT || 54321);
const PGRST = process.env.PGRST_URL || "http://127.0.0.1:3000";
const SECRET = process.env.JWT_SECRET;
const users = JSON.parse(fs.readFileSync(process.env.GATEWAY_USERS, "utf8"));

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
export function token(sub, email) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub, email, role: "authenticated", aud: "authenticated", iat: now, exp: now + 3600 })}`;
  return `${body}.${crypto.createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}

let signIns = 0;
const signInsBy = {};
let proxied = 0;
// As the real edge does when the database behind it is down (fc-resilience,
// loadtest/e2e/outage.mjs): 522, "the edge could not reach the server", for
// the data API and for sign-in (which needs the database), within a moment.
let edge522 = 0;
const upstreamUp = () => fetch(`${PGRST}/`, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false);
const unreachable = (res) => { edge522++; return res.writeHead(522, { "content-type": "text/html" }).end("<title>522: Connection timed out</title>Error code 522"); };
http
  .createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    // A browser on another local port (the panel's dev server) may call it, as it may call Supabase.
    res.setHeader("access-control-allow-origin", req.headers.origin ?? "*");
    res.setHeader("access-control-allow-headers", req.headers["access-control-request-headers"] ?? "*");
    res.setHeader("access-control-allow-methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS");
    res.setHeader("access-control-expose-headers", "content-range, content-profile");
    if (req.method === "OPTIONS") return res.writeHead(204).end();
    try {
      if (req.url.startsWith("/auth/v1/health")) return (await upstreamUp()) ? res.writeHead(200, { "content-type": "application/json" }).end('{"name":"GoTrue"}') : unreachable(res);
      if (req.url.startsWith("/auth/v1/token")) {
        if (!(await upstreamUp())) return unreachable(res);
        const { email, password } = JSON.parse(body.toString() || "{}");
        const u = users.find((x) => x.email === email && x.password === password);
        if (!u) return res.writeHead(400, { "content-type": "application/json" }).end('{"error":"invalid_grant"}');
        signIns++;
        signInsBy[u.email] = (signInsBy[u.email] ?? 0) + 1;
        return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ access_token: token(u.id, u.email), refresh_token: `rt-${u.id}`, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: u.id, email: u.email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date(0).toISOString() } }));
      }
      // The signed-in person, as Supabase's /auth/v1/user answers (the panel's server functions ask it).
      if (req.url.startsWith("/auth/v1/user")) {
        const t = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
        const [h, b, sig] = t.split(".");
        const ok = sig && crypto.createHmac("sha256", SECRET).update(`${h}.${b}`).digest("base64url") === sig;
        const claims = ok ? JSON.parse(Buffer.from(b, "base64url").toString()) : null;
        if (!claims?.sub || claims.exp < Date.now() / 1000) return res.writeHead(401, { "content-type": "application/json" }).end('{"msg":"invalid JWT"}');
        return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: claims.sub, aud: "authenticated", role: "authenticated", email: claims.email, app_metadata: {}, user_metadata: {}, created_at: new Date(0).toISOString() }));
      }
      if (req.url.startsWith("/rest/v1/")) {
        proxied++;
        const headers = { ...req.headers };
        delete headers.host;
        delete headers["content-length"];
        // No token: PostgREST answers as the anonymous role, as Supabase does.
        let r;
        try {
          r = await fetch(`${PGRST}${req.url.slice("/rest/v1".length)}`, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body });
        } catch {
          return unreachable(res);
        }
        const out = Buffer.from(await r.arrayBuffer());
        const h = {};
        r.headers.forEach((v, k) => { if (!["content-encoding", "transfer-encoding", "connection"].includes(k)) h[k] = v; });
        return res.writeHead(r.status, h).end(out);
      }
      if (req.url === "/_stats") return res.writeHead(200).end(JSON.stringify({ signIns, proxied, edge522, signInsBy }));
      res.writeHead(404).end();
    } catch (e) {
      res.writeHead(500).end(String(e?.message ?? e));
    }
  })
  .listen(PORT, () => console.log(`gateway on ${PORT}`));
