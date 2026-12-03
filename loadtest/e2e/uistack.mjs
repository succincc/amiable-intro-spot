// The isolated stack the panel's browser tests drive (rolesui.mjs started it
// inline; smoke-ui.mjs and startcert.mjs share it from here): a fresh
// database from cmp_tpl2 plus supabase/migrations, PostgREST, fullgate.mjs
// (the gateway with sign-in), and the REAL panel (vite dev of this checkout).
// Fictional people only. The panel's server runs under netguard.mjs (every
// address off this machine refused), and each browser context aborts every
// request that is not to 127.0.0.1, so nothing real is reached.
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, "../..");
export const SECRET = "e2e-only-secret-not-a-real-one-0123456789abcdef";
export const NETGUARD = path.join(HERE, "netguard.mjs");

export const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
export const jwt = (claims) => {
  const b = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ iat: 1, exp: 4102444800, ...claims })}`;
  return `${b}.${crypto.createHmac("sha256", SECRET).update(b).digest("base64url")}`;
};
export const ANON = jwt({ role: "anon" });
export const SERVICE = jwt({ role: "service_role" });

export const sh = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 << 20, ...opts });
  if (r.status !== 0) throw new Error(`${cmd}: ${(r.stderr || r.stdout).slice(0, 400)}`);
  return r.stdout;
};

const until = async (fn, ms, what) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await fn().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${what} did not come up`);
};

/**
 * Start the stack. `people` are { id, email, password, name }; `owner` is one
 * of them; `members` (the rest, or a subset) are approved members.
 */
export async function startUiStack({ db, base, out, people, owner, members }) {
  const [GATE, PGRST, PANEL_P] = [base, base + 1, base + 5];
  const PANEL = `http://127.0.0.1:${PANEL_P}`;
  const REST = `http://127.0.0.1:${GATE}`;
  const procs = [];
  const psql = (q) => sh("psql", ["-U", "postgres", "-d", db, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", q]).trim();
  const start = (name, cmd, args, env) => {
    const fd = fs.openSync(path.join(out, `${name}.log`), "a");
    const p = spawn(cmd, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore", fd, fd] });
    procs.push(p);
    return p;
  };
  process.on("exit", () => {
    for (const p of procs) try { p.kill("SIGKILL"); } catch { /* gone */ }
  });

  sh("psql", ["-U", "postgres", "-d", "postgres", "-q", "-c", `drop database if exists ${db} with (force)`, "-c", `create database ${db} template cmp_tpl2`]);
  const migrations = fs.readdirSync(path.join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql") && f.slice(0, 14) >= "20261129110000").sort();
  for (const f of migrations) sh("psql", ["-U", "postgres", "-d", db, "-q", "-v", "ON_ERROR_STOP=1", "-f", path.join(ROOT, "supabase/migrations", f)]);
  psql("alter table auth.users add column if not exists last_sign_in_at timestamptz");
  psql(`insert into auth.users (id, email) values ${people.map((p) => `(${lit(p.id)}, ${lit(p.email)})`).join(", ")}; insert into public.app_owner (user_id) values (${lit(owner.id)})`);
  if (members.length) psql(`insert into public.members (user_id, email, full_name, status) values ${members.map((p) => `(${lit(p.id)}, ${lit(p.email)}, ${lit(p.name)}, 'approved')`).join(", ")}`);
  fs.writeFileSync(path.join(out, "users.json"), JSON.stringify(people.map(({ id, email, password }) => ({ id, email, password }))));
  fs.writeFileSync(path.join(out, "pgrst.conf"), `db-uri = "postgres://authenticator:loadtest-only@/${db}?host=${process.env.PGHOST || "/var/tmp/apn-pg"}&port=${process.env.PGPORT || 5433}"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${SECRET}"\nserver-port = ${PGRST}\ndb-pool = 10\n`);
  start("postgrest", process.env.POSTGREST_BIN || "postgrest", [path.join(out, "pgrst.conf")]);
  start("fullgate", process.execPath, [path.join(HERE, "fullgate.mjs")], { JWT_SECRET: SECRET, GATEWAY_USERS: path.join(out, "users.json"), GATEWAY_PORT: String(GATE), PGRST_URL: `http://127.0.0.1:${PGRST}`, GATE_DB: db, GATE_FILES: path.join(out, "files") });
  start("panel", process.execPath, [path.join(ROOT, "node_modules/vite/bin/vite.js"), "dev", "--host", "127.0.0.1", "--port", String(PANEL_P), "--strictPort"], {
    VITE_SUPABASE_URL: REST, VITE_SUPABASE_PUBLISHABLE_KEY: ANON, SUPABASE_URL: REST, SUPABASE_PUBLISHABLE_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE,
    APN_TEST_STACK: "1", SEAL_KEY: "", GITHUB_TOKEN: "", ENGINE_API_KEY: "",
    // The panel's server functions reach nothing off this machine (Google, GitHub, model providers).
    NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${NETGUARD}`.trim(),
    E2E_NET_LOG: path.join(out, "panel-net.jsonl"),
  });
  await until(() => fetch(`${REST}/rest/v1/`).then((r) => r.status < 500), 30000, "gateway");
  await until(() => fetch(`${PANEL}/`).then((r) => r.status < 500), 240000, "panel");

  const browser = await chromium.launch({ headless: true });
  async function context(width, later = false) {
    const ctx = await browser.newContext({ viewport: { width, height: width < 500 ? 812 : 900 } });
    if (later) await ctx.addInitScript(() => sessionStorage.setItem("applynow-onboarding-later", "1"));
    await ctx.route(/^https?:\/\//, (route) => (/^(127\.0\.0\.1|localhost)$/.test(new URL(route.request().url()).hostname) ? route.continue() : route.abort()));
    const page = await ctx.newPage();
    page.errs = [];
    page.on("pageerror", (e) => page.errs.push(`pageerror: ${String(e.message).slice(0, 200)}`));
    page.on("console", (m) => {
      if (m.type() !== "error") return;
      const t = m.text();
      // A request aborted by the loopback-only guard is not the panel's error.
      if (/ERR_FAILED|net::ERR_ABORTED/.test(t)) return;
      // The isolated stack has no realtime server (Supabase realtime websocket).
      if (/WebSocket connection to 'ws:\/\/127\.0\.0\.1:\d+\/realtime/.test(t)) return;
      // Vite dev re-optimizing dependencies mid-run (a dev-server reload, never in a build): kept apart.
      if (/Failed to fetch dynamically imported module|status of 404 \(Not Found\)|Outdated Optimize Dep/.test(t)) { page.devNotes = (page.devNotes ?? 0) + 1; return; }
      page.errs.push(`console: ${t.slice(0, 200)}`);
    });
    return page;
  }
  async function signIn(who, width, later = false) {
    const page = await context(width, later);
    await page.goto(`${PANEL}/`, { waitUntil: "domcontentloaded", timeout: 180000 });
    await page.waitForSelector('input[type="email"]', { timeout: 180000 });
    await page.fill('input[type="email"]', who.email);
    await page.fill('input[type="password"]', who.password);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(6000);
    return page;
  }
  const visit = async (page, route, wait = 6000) => {
    page.errs.length = 0;
    await page.goto(`${PANEL}${route}`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.waitForTimeout(wait);
  };
  return {
    PANEL, REST, GATE, browser, psql, context, signIn, visit,
    shot: (page, name) => page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true }).catch(() => {}),
    body: (page) => page.innerText("body").catch(() => ""),
    async stop() {
      await browser.close().catch(() => {});
      for (const p of procs) try { p.kill("SIGKILL"); } catch { /* gone */ }
    },
  };
}
