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
let proxied = 0;
http
  .createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    try {
      if (req.url.startsWith("/auth/v1/token")) {
        const { email, password } = JSON.parse(body.toString() || "{}");
        const u = users.find((x) => x.email === email && x.password === password);
        if (!u) return res.writeHead(400, { "content-type": "application/json" }).end('{"error":"invalid_grant"}');
        signIns++;
        return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ access_token: token(u.id, u.email), token_type: "bearer", expires_in: 3600, user: { id: u.id, email: u.email } }));
      }
      if (req.url.startsWith("/rest/v1/")) {
        proxied++;
        const headers = { ...req.headers };
        delete headers.host;
        delete headers["content-length"];
        // No token: PostgREST answers as the anonymous role, as Supabase does.
        const r = await fetch(`${PGRST}${req.url.slice("/rest/v1".length)}`, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body });
        const out = Buffer.from(await r.arrayBuffer());
        const h = {};
        r.headers.forEach((v, k) => { if (!["content-encoding", "transfer-encoding", "connection"].includes(k)) h[k] = v; });
        return res.writeHead(r.status, h).end(out);
      }
      if (req.url === "/_stats") return res.writeHead(200).end(JSON.stringify({ signIns, proxied }));
      res.writeHead(404).end();
    } catch (e) {
      res.writeHead(500).end(String(e?.message ?? e));
    }
  })
  .listen(PORT, () => console.log(`gateway on ${PORT}`));
