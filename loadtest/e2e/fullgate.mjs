// A fuller stand-in for Supabase's front door than gateway.mjs, for driving
// the real panel's sign-up, /admin and resume upload on the isolated stack
// only: password and refresh grants, /auth/v1/user, the admin user API the
// panel's server uses (create on an access request, delete on removal, list),
// and the file store (upload, download, list, remove) with every file row
// written to storage.objects AS THE CALLER (role + JWT claims set per request),
// so the store's real row-level policies decide. File bodies live in a local
// folder. No real account, database, or mailbox: test addresses only.
//
//   JWT_SECRET=... GATEWAY_USERS=users.json GATEWAY_PORT=56921 PGRST_URL=http://127.0.0.1:56922 \
//   GATE_DB=mock2_e2e GATE_FILES=/tmp/files node loadtest/e2e/fullgate.mjs
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const PORT = Number(process.env.GATEWAY_PORT || 56921);
const PGRST = process.env.PGRST_URL || "http://127.0.0.1:56922";
const SECRET = process.env.JWT_SECRET;
const DB = process.env.GATE_DB;
const FILES = process.env.GATE_FILES || "/tmp/fullgate-files";
const USERS_FILE = process.env.GATEWAY_USERS;
const users = JSON.parse(fs.readFileSync(USERS_FILE, "utf8"));
const TEST = /@([a-z0-9-]+\.)*(test|example|invalid|localhost)$/i;
fs.mkdirSync(FILES, { recursive: true });

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
export function sign(claims) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ iat: now, exp: now + 3600, ...claims })}`;
  return `${body}.${crypto.createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}
const token = (u) => sign({ sub: u.id, email: u.email, role: "authenticated", aud: "authenticated" });
function claimsOf(req) {
  const t = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  const [h, b, sig] = t.split(".");
  if (!sig || crypto.createHmac("sha256", SECRET).update(`${h}.${b}`).digest("base64url") !== sig) return null;
  const c = JSON.parse(Buffer.from(b, "base64url").toString());
  return c.exp < Date.now() / 1000 ? null : c;
}
const lit = (s) => (s == null ? "null" : `'${String(s).replace(/'/g, "''")}'`);
function sql(q) {
  const r = spawnSync("psql", ["-U", "postgres", "-d", DB, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" });
  if (r.status !== 0) throw new Error((r.stderr || "").trim().split("\n").at(-1).slice(0, 200));
  return r.stdout.trim();
}
/** A statement run as the caller: role and claims as PostgREST would set them, so storage's policies apply. */
function asCaller(c, q) {
  const role = c?.role === "service_role" ? "service_role" : c?.sub ? "authenticated" : "anon";
  return sql(`begin; set local role ${role}; set local "request.jwt.claims" = ${lit(JSON.stringify(c ?? {}))}; ${q}; commit;`);
}
const userJson = (u) => ({ id: u.id, aud: "authenticated", role: "authenticated", email: u.email, email_confirmed_at: new Date(0).toISOString(), app_metadata: { provider: "email" }, user_metadata: u.meta ?? {}, created_at: u.created_at ?? new Date(0).toISOString(), last_sign_in_at: u.last_sign_in_at ?? null });
const saveUsers = () => fs.writeFileSync(USERS_FILE, JSON.stringify(users));
const session = (u) => ({ access_token: token(u), refresh_token: `rt-${u.id}-${crypto.randomBytes(6).toString("hex")}`, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: userJson(u) });

const stats = { signIns: 0, proxied: 0, created: 0, deleted: 0, uploads: 0, removedFiles: 0, refusedNonTest: 0 };
const json = (res, code, o) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(o));

http
  .createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    res.setHeader("access-control-allow-origin", req.headers.origin ?? "*");
    res.setHeader("access-control-allow-headers", req.headers["access-control-request-headers"] ?? "*");
    res.setHeader("access-control-allow-methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS,HEAD");
    res.setHeader("access-control-expose-headers", "content-range, content-profile");
    if (req.method === "OPTIONS") return res.writeHead(204).end();
    const url = new URL(req.url, "http://x");
    const p = url.pathname;
    try {
      if (p === "/auth/v1/token") {
        const b = JSON.parse(body.toString() || "{}");
        let u;
        if (url.searchParams.get("grant_type") === "refresh_token") u = users.find((x) => String(b.refresh_token ?? "").startsWith(`rt-${x.id}-`) || b.refresh_token === `rt-${x.id}`);
        else u = users.find((x) => x.email === String(b.email ?? "").toLowerCase() && x.password === b.password);
        if (!u) return json(res, 400, { error: "invalid_grant", error_description: "Invalid login credentials", msg: "Invalid login credentials" });
        stats.signIns++;
        u.last_sign_in_at = new Date().toISOString();
        try { sql(`update auth.users set last_sign_in_at = now() where id = ${lit(u.id)}`); } catch { /* column added by the driver; older stacks lack it */ }
        return json(res, 200, session(u));
      }
      if (p === "/auth/v1/logout") return res.writeHead(204).end();
      if (p === "/auth/v1/user") {
        const c = claimsOf(req);
        const u = c && users.find((x) => x.id === c.sub);
        if (!u) return json(res, 401, { msg: "invalid JWT", code: 401 });
        return json(res, 200, userJson(u));
      }
      if (p === "/auth/v1/.well-known/jwks.json") return json(res, 200, { keys: [] });
      if (p.startsWith("/auth/v1/admin/users")) {
        const c = claimsOf(req);
        if (c?.role !== "service_role") return json(res, 403, { msg: "User not allowed" });
        const id = p.slice("/auth/v1/admin/users/".length);
        if (req.method === "POST" && !id) {
          const b = JSON.parse(body.toString() || "{}");
          const email = String(b.email ?? "").toLowerCase();
          if (!TEST.test(email)) { stats.refusedNonTest++; return json(res, 422, { msg: "the test stack makes logins for test addresses only" }); }
          if (users.some((x) => x.email === email)) return json(res, 422, { msg: "A user with this email address has already been registered", code: "email_exists" });
          const u = { id: crypto.randomUUID(), email, password: String(b.password ?? ""), meta: b.user_metadata ?? {}, created_at: new Date().toISOString() };
          sql(`insert into auth.users (id, email, raw_user_meta_data, created_at) values (${lit(u.id)}, ${lit(email)}, ${lit(JSON.stringify(u.meta))}::jsonb, now())`);
          users.push(u);
          saveUsers();
          stats.created++;
          return json(res, 200, userJson(u));
        }
        if (req.method === "DELETE" && id) {
          const i = users.findIndex((x) => x.id === id);
          const n = Number(sql(`with d as (delete from auth.users where id = ${lit(id)} returning 1) select count(*) from d`));
          if (i < 0 && !n) return json(res, 404, { msg: "User not found", code: "user_not_found" });
          if (i >= 0) users.splice(i, 1);
          saveUsers();
          stats.deleted++;
          return json(res, 200, {});
        }
        if (req.method === "GET" && id) { const u = users.find((x) => x.id === id); return u ? json(res, 200, userJson(u)) : json(res, 404, { msg: "User not found" }); }
        if (req.method === "GET") return json(res, 200, { users: users.map(userJson), aud: "authenticated" });
        return json(res, 405, { msg: "not here" });
      }
      if (p.startsWith("/storage/v1/")) {
        const c = claimsOf(req) ?? {};
        const rest = decodeURIComponent(p.slice("/storage/v1/".length));
        // list: POST object/list/<bucket> {prefix, limit, offset}
        let m = /^object\/list\/([^/]+)$/.exec(rest);
        if (m && req.method === "POST") {
          const b = JSON.parse(body.toString() || "{}");
          const prefix = String(b.prefix ?? "").replace(/\/+$/, "");
          const rows = asCaller(c, `select name || '|' || id from storage.objects where bucket_id = ${lit(m[1])} and name like ${lit(prefix ? `${prefix}/%` : "%")}`).split("\n").filter(Boolean);
          const seen = new Map();
          for (const r of rows) {
            const [name, oid] = r.split("|");
            const tail = prefix ? name.slice(prefix.length + 1) : name;
            const [head, ...more] = tail.split("/");
            if (more.length) { if (!seen.has(head)) seen.set(head, { name: head, id: null, metadata: null }); }
            else seen.set(head, { name: head, id: oid, metadata: { size: 0 } });
          }
          return json(res, 200, [...seen.values()].slice(0, Number(b.limit ?? 100)));
        }
        // remove: DELETE object/<bucket> {prefixes}
        m = /^object\/([^/]+)$/.exec(rest);
        if (m && req.method === "DELETE") {
          const b = JSON.parse(body.toString() || "{}");
          const names = (b.prefixes ?? []).map(String);
          if (!names.length) return json(res, 200, []);
          const gone = asCaller(c, `delete from storage.objects where bucket_id = ${lit(m[1])} and name in (${names.map(lit).join(",")}) returning name`).split("\n").filter(Boolean);
          for (const n of gone) fs.rmSync(path.join(FILES, m[1], n), { force: true });
          stats.removedFiles += gone.length;
          return json(res, 200, gone.map((name) => ({ name, bucket_id: m[1] })));
        }
        // upload / download: object/<bucket>/<path> (also object/authenticated/<bucket>/<path>)
        m = /^object\/(?:authenticated\/)?([^/]+)\/(.+)$/.exec(rest);
        if (m) {
          const [, bucket, name] = m;
          if (name.includes("..")) return json(res, 400, { message: "bad path" });
          if (req.method === "POST" || req.method === "PUT") {
            let data = body;
            let type = String(req.headers["content-type"] ?? "application/octet-stream");
            if (/^multipart\/form-data/.test(type)) {
              const boundary = `--${/boundary=(.+)$/.exec(type)[1]}`;
              const raw = body.toString("latin1");
              const part = raw.split(boundary).find((s) => /name="(?:file|)"/.test(s) || /filename=/.test(s)) ?? "";
              const headEnd = part.indexOf("\r\n\r\n");
              const ct = /content-type:\s*([^\r\n]+)/i.exec(part.slice(0, headEnd))?.[1];
              data = Buffer.from(part.slice(headEnd + 4).replace(/\r\n$/, ""), "latin1");
              type = ct ?? "application/octet-stream";
            }
            const upsert = String(req.headers["x-upsert"] ?? "false") === "true";
            const meta = JSON.stringify({ size: data.length, mimetype: type });
            let id;
            try {
              id = asCaller(c, `${upsert ? `delete from storage.objects where bucket_id = ${lit(bucket)} and name = ${lit(name)};` : ""} insert into storage.objects (bucket_id, name, owner, metadata) values (${lit(bucket)}, ${lit(name)}, ${lit(c.sub ?? null)}, ${lit(meta)}::jsonb) returning id`);
            } catch (e) {
              const why = String(e.message);
              if (/duplicate|unique/i.test(why)) return json(res, 409, { statusCode: "409", error: "Duplicate", message: "The resource already exists" });
              return json(res, 403, { statusCode: "403", error: "Unauthorized", message: `new row violates row-level security policy (${why.slice(0, 80)})` });
            }
            fs.mkdirSync(path.dirname(path.join(FILES, bucket, name)), { recursive: true });
            fs.writeFileSync(path.join(FILES, bucket, name), data);
            stats.uploads++;
            return json(res, 200, { Key: `${bucket}/${name}`, Id: id.split("\n").at(-1), path: name, id: id.split("\n").at(-1), fullPath: `${bucket}/${name}` });
          }
          if (req.method === "GET" || req.method === "HEAD") {
            const ok = asCaller(c, `select count(*) from storage.objects where bucket_id = ${lit(bucket)} and name = ${lit(name)}`);
            if (ok.split("\n").at(-1) !== "1") return json(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
            return res.writeHead(200, { "content-type": "application/octet-stream" }).end(fs.readFileSync(path.join(FILES, bucket, name)));
          }
        }
        return json(res, 404, { message: `stand-in has no ${req.method} ${rest}` });
      }
      if (p.startsWith("/rest/v1/")) {
        stats.proxied++;
        const headers = { ...req.headers };
        delete headers.host;
        delete headers["content-length"];
        const r = await fetch(`${PGRST}${req.url.slice("/rest/v1".length)}`, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body });
        const out = Buffer.from(await r.arrayBuffer());
        const h = {};
        r.headers.forEach((v, k) => { if (!["content-encoding", "transfer-encoding", "connection"].includes(k)) h[k] = v; });
        return res.writeHead(r.status, h).end(out);
      }
      if (p === "/_stats") return json(res, 200, stats);
      res.writeHead(404).end();
    } catch (e) {
      json(res, 500, { message: String(e?.message ?? e).slice(0, 300) });
    }
  })
  .listen(PORT, "127.0.0.1", () => console.log(`fullgate on ${PORT}`));
