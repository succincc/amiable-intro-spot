// The database-efficiency benchmark's front door (fc/dbeff): the end-to-end
// gateway's stand-in sign-in (synthetic people only, a token signed with the
// test secret) in front of PostgREST, counting what each run costs the API:
// requests by method and table, sign-ins (password grants: each is a new
// session in production), refreshes, rows answered and bytes both ways.
// GET /_stats answers the counts; POST /_reset starts them again.
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";

const PORT = Number(process.env.GATEWAY_PORT || 54391);
const PGRST = process.env.PGRST_URL || "http://127.0.0.1:3101";
const SECRET = process.env.JWT_SECRET;
const TTL = Number(process.env.GATE_TOKEN_TTL || 3600);
const users = JSON.parse(fs.readFileSync(process.env.GATEWAY_USERS, "utf8"));

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function token(sub, email) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub, email, role: "authenticated", aud: "authenticated", iat: now, exp: now + TTL, session_id: crypto.randomUUID() })}`;
  return `${body}.${crypto.createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}

const fresh = () => ({ signIns: 0, refreshes: 0, requests: 0, byMethod: {}, byTable: {}, rows: 0, bytesOut: 0, bytesIn: 0, errors: 0 });
let s = fresh();
const refreshTokens = new Map();

function reply(res, u) {
  const rt = `rt-${crypto.randomUUID()}`;
  refreshTokens.set(rt, u);
  return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ access_token: token(u.id, u.email), refresh_token: rt, token_type: "bearer", expires_in: TTL, expires_at: Math.floor(Date.now() / 1000) + TTL, user: { id: u.id, email: u.email, aud: "authenticated", role: "authenticated" } }));
}

http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  try {
    if (req.url === "/_stats") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(s));
    if (req.url === "/_reset") { s = fresh(); return res.writeHead(200).end("{}"); }
    if (req.url.startsWith("/auth/v1/token")) {
      const grant = new URL(req.url, "http://x").searchParams.get("grant_type");
      const j = JSON.parse(body.toString() || "{}");
      if (grant === "refresh_token") {
        const u = refreshTokens.get(j.refresh_token);
        if (!u) return res.writeHead(400, { "content-type": "application/json" }).end('{"error":"invalid_grant"}');
        // Supabase rotates: a refresh token is good once.
        refreshTokens.delete(j.refresh_token);
        s.refreshes++;
        return reply(res, u);
      }
      const u = users.find((x) => x.email === j.email && x.password === j.password);
      if (!u) return res.writeHead(400, { "content-type": "application/json" }).end('{"error":"invalid_grant"}');
      s.signIns++;
      return reply(res, u);
    }
    if (req.url.startsWith("/rest/v1/")) {
      s.requests++;
      const method = req.method;
      s.byMethod[method] = (s.byMethod[method] ?? 0) + 1;
      const table = req.url.slice("/rest/v1/".length).split("?")[0];
      const k = `${method} ${table}`;
      s.byTable[k] = (s.byTable[k] ?? 0) + 1;
      s.bytesIn += body.length;
      const headers = { ...req.headers };
      delete headers.host;
      delete headers["content-length"];
      const r = await fetch(`${PGRST}${req.url.slice("/rest/v1".length)}`, { method, headers, body: ["GET", "HEAD"].includes(method) ? undefined : body });
      const out = Buffer.from(await r.arrayBuffer());
      s.bytesOut += out.length;
      if (r.status >= 400) s.errors++;
      const m = /^(\d+)-(\d+)\//.exec(r.headers.get("content-range") ?? "");
      if (m) s.rows += Number(m[2]) - Number(m[1]) + 1;
      else if (out.length && out[0] === 0x5b) { try { s.rows += JSON.parse(out.toString()).length; } catch { /* not a list */ } }
      const h = {};
      r.headers.forEach((v, key) => { if (!["content-encoding", "transfer-encoding", "connection"].includes(key)) h[key] = v; });
      return res.writeHead(r.status, h).end(out);
    }
    res.writeHead(404).end();
  } catch (e) {
    res.writeHead(500).end(String(e?.message ?? e).slice(0, 200));
  }
}).listen(PORT, "127.0.0.1", () => console.log(`gate on ${PORT}`));
