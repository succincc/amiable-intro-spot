// asr/life2 (the owner's decision: equal functionality, not equal authority). The owner administers
// accounts (approve, revoke, remove, reset, counts) and does not read a member's private content:
// applications, answers, mail, credentials, resumes. The database's part is migration
// 20261212110000 and loadtest/owner-least-privilege.test.sql. This is the panel's part: nothing in
// the panel hands the owner's session a way to another person's rows.
//
// The remaining gap, by design until the engine has its own login: a request made with the owner's
// token AND the x-act-as header is the engine's path. So the one thing the panel must never do is
// send that header on a signed-in session, or honour it without the engine's key. That is what is
// checked here, over every source file, so the next change cannot add one unseen.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..");
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$|testkit/.test(n) ? [p] : [];
  });
const all = files(SRC).map((p) => ({ path: relative(SRC, p), text: readFileSync(p, "utf8") }));
const noComments = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("the panel never hands the owner's session another person's rows", () => {
  it("the act-as header and the place-in-line header are read in one place, and sent by nothing that runs in a browser", () => {
    const naming = all.filter((f) => /x-act-as|x-person/.test(noComments(f.text))).map((f) => f.path).sort();
    // scope.server.ts reads them (personFor), for routes that have already proved the engine's key.
    // The Google callback names only the person sealed into its own connect state, bound to the browser that started it.
    expect(naming).toEqual(["lib/scope.server.ts", "routes/api/public/google/callback.ts"]);
    const callback = all.find((f) => f.path === "routes/api/public/google/callback.ts")!.text;
    expect(callback).toMatch(/const named = \(await stateBound\(state, request\.headers\.get\("cookie"\)\)\) \? await readState\(state\) : null;/);
    // Nothing under the signed-in routes, the components, the hooks or the browser's client names another person.
    for (const f of all.filter((x) => /^(routes\/_authenticated|components|hooks|integrations)\//.test(x.path))) {
      expect(f.text, f.path).not.toMatch(/x-act-as|x-person|personFor\(/);
    }
  });

  it("every route that works for a named person proves the engine's key first", () => {
    const routes = all.filter((f) => /^routes\/api\//.test(f.path) && /personFor\(/.test(noComments(f.text)) && f.path !== "routes/api/public/google/callback.ts");
    expect(routes.length).toBeGreaterThanOrEqual(6);
    for (const f of routes) {
      const t = noComments(f.text);
      const key = t.indexOf("if (!engineKeyOk(request.headers)) return unauthorized();");
      expect(key, `${f.path}: the engine's key is checked`).toBeGreaterThan(-1);
      expect(key, `${f.path}: before anybody is named`).toBeLessThan(t.indexOf("personFor("));
    }
  });

  it("the owner's page reads the list of people, the overview's accounts and counts, and nothing else of anybody's", () => {
    const admin = noComments(all.find((f) => f.path === "routes/_authenticated/admin.tsx")!.text);
    expect([...new Set([...admin.matchAll(/\.from\("([a-z_]+)"/g)].map((m) => m[1]))]).toEqual(["members"]);
    expect([...new Set([...admin.matchAll(/\.rpc\("([a-z_]+)"/g)].map((m) => m[1]))].sort()).toEqual(["admin_overview"]);
    // The reset (owner, 5 Dec 2026) is a server function: admin_reset_member in the database, counts only back.
    expect([...new Set([...admin.matchAll(/useServerFn\(([A-Za-z]+)\)/g)].map((m) => m[1]))].sort()).toEqual(["decideMember", "provisionReport", "removeMember", "resetMember"]);
    expect(admin).not.toMatch(/\.storage\b|archive_rows|resume_text|refresh_token|password/);
  });

  it("the owner's server functions administer and count; none reads a person's content with the server's client", () => {
    const content = /\.from\("(jobs|emails|answers|profile|experience|site_accounts|google_tokens|call_keys|assessments|outreach|application_evidence|candidate_knowledge|answer_picks)"\)\s*\.select\(/;
    for (const name of ["lib/members.functions.ts", "lib/provision.functions.ts"]) {
      const t = noComments(all.find((f) => f.path === name)!.text);
      expect(t, name).not.toMatch(content);
      // Every handler asks, as the signed-in person, whether they are the owner, before the server's client is touched.
      for (const h of t.split("createServerFn({").slice(1)) {
        const asked = h.indexOf('rpc("is_app_owner")');
        const served = h.indexOf("client.server");
        expect(asked, name).toBeGreaterThan(-1);
        if (served > -1) expect(asked, name).toBeLessThan(served);
      }
    }
    // Keys of their own are counted, never read.
    const provision = noComments(all.find((f) => f.path === "lib/provision.functions.ts")!.text);
    expect(provision).toMatch(/from\("user_keys"\)\.select\("user_id", \{ count: "exact", head: true \}\)/);
  });

  it("the browser reaches only the signed-in person's own folder of the file store, and never the archive", () => {
    const uses = all.filter((f) => /\.storage\s*\.\s*from\(|storage\.from\(/.test(noComments(f.text))).map((f) => f.path).sort();
    // The upload (the person's own folder) and the owner's removal of a person (the server's key, behind the owner's check).
    // GENESIS (GEN-PANEL): and the owner's short-lived links to the screenshots members attach to a problem report,
    // made with the owner's own session (storage RLS) in a handler that has asked is_app_owner first, from the
    // "support" bucket only.
    // GENESIS (GEN-PANEL): a problem report's screenshot, uploaded to the member's own folder of the "support" bucket.
    // Vanguard reconciliation: the representative attaches the person's own uploaded resume, read with the server's
    // key from the person's own profile row and only inside their own folder (proven below).
    // The exact resume file that went with one of the person's applications (sentfile.server.ts): the person's own
    // session (never the server's key), a path derived from their own row and only inside their own folder (proven below).
    expect(uses).toEqual(["components/mission-control/report-problem.tsx", "components/mission-control/resume-upload.tsx", "lib/memberpurge.server.ts", "lib/representative.server.ts", "lib/sentfile.server.ts", "lib/support.functions.ts"]);
    const sent = noComments(all.find((f) => f.path === "lib/sentfile.server.ts")!.text);
    expect(sent).not.toMatch(/client\.server|service_role|SERVICE_ROLE|x-act-as/);
    expect([...sent.matchAll(/storage\s*\.\s*from\(([^)]*)\)\s*\.\s*(\w+)/g)].map((m) => `${m[1]}.${m[2]}`).sort()).toEqual(['"artifacts".createSignedUrl', '"artifacts".download', '"artifacts".list']);
    expect(sent).toMatch(/const me = String\(ownerOf\(db\) \?\? ""\)\.toLowerCase\(\);/);
    expect(sent).toMatch(/const candidates = candidatePaths\(me, jobId, row\.file_sha256, row\.file_kind\);/);
    expect(sent.indexOf('String(row.user_id ?? "").toLowerCase() !== me')).toBeGreaterThan(-1);
    expect(sent.indexOf('String(row.user_id ?? "").toLowerCase() !== me')).toBeLessThan(sent.indexOf("db.storage"));
    const sentPaths = noComments(all.find((f) => f.path === "lib/sentfile.ts")!.text);
    expect(sentPaths).toMatch(/return `u\/\$\{p\}\/sent\/\$\{j\}\/\$\{s\}\.\$\{e\}`;/);
    expect(sentPaths).toMatch(/out\.push\(split\(`u\/\$\{p\}\/resume\/\$\{s\}\.\$\{ext\}`, ext\)\)/);
    const rep = noComments(all.find((f) => f.path === "lib/representative.server.ts")!.text);
    expect([...rep.matchAll(/\.storage\s*\.\s*from\(([^)]*)\)\s*\.\s*(\w+)/g)].map((m) => `${m[1]}.${m[2]}`)).toEqual(['"artifacts".download']);
    expect(rep).toMatch(/!path\.startsWith\(`u\/\$\{owner\}\/resume\/`\)/);
    expect(rep.indexOf('.select("user_id, resume_file_path, resume_file_name").eq("id", 1)')).toBeGreaterThan(-1);
    expect(rep.indexOf("!path.startsWith(")).toBeLessThan(rep.indexOf(".storage"));
    const report = noComments(all.find((f) => f.path === "components/mission-control/report-problem.tsx")!.text);
    expect(report).toMatch(/const me = \(await supabase\.auth\.getUser\(\)\)\.data\.user\?\.id;/);
    expect(report).toMatch(/const path = `\$\{me\}\/\$\{crypto\.randomUUID\(\)\}\.\$\{ext\}`;/);
    expect([...report.matchAll(/\.storage\s*\.\s*from\(([^)]*)\)\s*\.\s*(\w+)/g)].map((m) => `${m[1]}.${m[2]}`)).toEqual(['"support".upload']);
    const support = noComments(all.find((f) => f.path === "lib/support.functions.ts")!.text);
    expect([...support.matchAll(/\.storage\s*\.\s*from\(([^)]*)\)\s*\.\s*(\w+)/g)].map((m) => `${m[1]}.${m[2]}`)).toEqual(['"support".createSignedUrl']);
    const listing = support.slice(support.indexOf("export const listReports"), support.indexOf("export const", support.indexOf("export const listReports") + 10));
    expect(listing.indexOf("await isOwner(sb)")).toBeGreaterThan(-1);
    expect(listing.indexOf("await isOwner(sb)")).toBeLessThan(listing.indexOf(".storage"));
    expect(support).not.toMatch(/client\.server/);
    const upload = all.find((f) => f.path === "components/mission-control/resume-upload.tsx")!.text;
    expect(upload).toMatch(/const path = `u\/\$\{me\}\/resume\/\$\{sha256\}\.\$\{ext\}`;/);
    expect(upload).toMatch(/const me = \(await supabase\.auth\.getUser\(\)\)\.data\.user\?\.id;/);
    for (const f of all) expect(noComments(f.text), f.path).not.toMatch(/from\("archive"\)/);
  });
});
