import { describe, expect, it } from "vitest";

import { checkCredentials, heldCredentials, requiredCredentials } from "@/lib/credgate";
import {
  buildCatalog,
  effectiveTitles,
  fingerprint,
  manualRole,
  mergeCatalog,
  reconcileTargeted,
  setStatus,
  type EligibleRole,
} from "@/lib/eligible";
import { addManualRole, getEligible, setMode, setRoleStatus } from "@/lib/eligible.server";
import { localScore } from "@/lib/score.server";
// @ts-expect-error plain JavaScript fixtures
import { fakeDb } from "../../loadtest/roles/fakedb.mjs";
// @ts-expect-error plain JavaScript fixtures
import { FIXTURES } from "../../loadtest/roles/fixtures.mjs";

const NOW = new Date("2026-12-01T00:00:00Z");
type Fixture = {
  key: string;
  resume: string;
  profile: Record<string, unknown>;
  search: Record<string, unknown>;
  mustInclude: string[];
  mustExclude: string[];
};
const fx = (k: string) => (FIXTURES as Fixture[]).find((f) => f.key === k) as Fixture;

describe("Eligible Roles catalog (fictional people)", () => {
  for (const f of FIXTURES as Fixture[]) {
    it(`${f.key}: includes what fits, never a role behind a missing credential or below the floor`, () => {
      const c = buildCatalog(f, NOW);
      const titles = c.roles.map((r) => r.title);
      expect(f.mustInclude.filter((t) => !titles.includes(t))).toEqual([]);
      expect(f.mustExclude.filter((t) => titles.includes(t))).toEqual([]);
      const held = heldCredentials(f.resume, String(f.profile?.["education_level"] ?? ""));
      expect(
        c.roles.filter((r) => !checkCredentials(r.title, held).meets).map((r) => r.title),
      ).toEqual([]);
      if (c.minPay !== null)
        expect(c.roles.filter((r) => r.pay && r.pay.hi < (c.minPay as number))).toEqual([]);
      for (const r of c.roles) {
        expect(r.reason.length).toBeGreaterThan(20);
        expect(r.evidence.length).toBeGreaterThan(0);
        // Every evidence line is the person's own resume line, quoted.
        for (const e of r.evidence)
          expect(f.resume.replace(/\s+/g, " ")).toContain(
            e.replace(/^Education on file: .*/, "").slice(0, 40),
          );
      }
      expect(titles.length).toBeGreaterThanOrEqual(15);
      expect(titles.length).toBeLessThanOrEqual(60);
    });
  }

  it("the cashier who managed a store and owned a business, $70k minimum: no ordinary cashier roles, and why each was withheld", () => {
    const c = buildCatalog(fx("cashier-manager-owner-70k"), NOW);
    expect(c.floor).toBe("pay");
    const why = new Map(c.withheld.map((w) => [w.title, w.why]));
    expect(why.get("Cashier")).toMatch(/below your minimum of \$70k/);
    expect(why.get("Staff Accountant") ?? why.get("Certified Public Accountant")).toMatch(
      /needs|below/,
    );
  });

  it("without a minimum on file, the seniority floor keeps cashier roles out for the same person", () => {
    const c = buildCatalog(fx("cashier-manager-owner-no-minimum"), NOW);
    expect(c.floor).toBe("seniority");
    expect(c.roles.map((r) => r.title)).not.toContain("Cashier");
  });

  it("the credential gate: a nursing title needs the license; a Nurse Manager job title alone is not a license", () => {
    expect(requiredCredentials("Registered Nurse")).toContain("rn_license");
    expect(requiredCredentials("Software Engineer")).toEqual([]);
    expect(heldCredentials("Nurse Manager | Example Clinic | 2019 - 2022").has("rn_license")).toBe(
      false,
    );
    expect(heldCredentials("Registered Nurse (RN) License, active").has("rn_license")).toBe(true);
    expect(heldCredentials("Boston, MA 02110").has("masters")).toBe(false);
    expect(manualRole("Registered Nurse", { resume: "Cashier at a store" }).role).toBeNull();
    expect(manualRole("Store Manager", { resume: "Cashier at a store" }).role?.status).toBe(
      "manual",
    );
  });
});

describe("the person's choices and the mode", () => {
  const roles = buildCatalog(fx("cashier-manager-owner-70k"), NOW).roles;
  it("approvals, exclusions and own roles survive a regeneration; an excluded role never comes back", () => {
    let mine = setStatus(roles, "Operations Manager", "approved");
    mine = setStatus(mine, "Sales Manager", "excluded");
    mine = [...mine, manualRole("Franchise Owner Liaison", { resume: "" }).role as EligibleRole];
    const merged = mergeCatalog(
      mine,
      roles.filter((r) => r.title !== "Sales Manager"),
    );
    const by = new Map(merged.map((r) => [r.title, r.status]));
    expect(by.get("Operations Manager")).toBe("approved");
    expect(by.get("Sales Manager")).toBe("excluded");
    expect(by.get("Franchise Owner Liaison")).toBe("manual");
  });
  it("effectiveTitles: Targeted is the person's list unchanged; Eligible the approved roles; Both the two, once each", () => {
    const mine = setStatus(roles, "Operations Manager", "approved");
    expect(effectiveTitles("targeted", ["Store Manager"], mine)).toEqual(["Store Manager"]);
    expect(effectiveTitles(null, ["Store Manager"], mine)).toEqual(["Store Manager"]);
    expect(effectiveTitles("eligible", ["Store Manager"], mine)).toEqual(["Operations Manager"]);
    expect(effectiveTitles("both", ["Store Manager", "operations manager"], mine)).toEqual([
      "Store Manager",
      "operations manager",
    ]);
    expect(effectiveTitles("eligible", ["Store Manager"], roles)).toEqual(["Store Manager"]);
  });
  it("a title added by hand in Settings while Eligible is on becomes one of the person's own", () => {
    const mine = setStatus(roles, "Operations Manager", "approved");
    expect(
      reconcileTargeted(
        ["Store Manager"],
        ["Store Manager", "Operations Manager"],
        ["Store Manager", "Operations Manager", "Buyer"],
        mine,
      ),
    ).toEqual(["Store Manager", "Buyer"]);
    expect(
      reconcileTargeted(
        ["Store Manager", "Clerk"],
        ["Store Manager", "Clerk"],
        ["Store Manager"],
        mine,
      ),
    ).toEqual(["Store Manager"]);
  });
  it("the fingerprint moves with the resume and the minimum, not with anything else", () => {
    const f = fx("clinical-rn");
    const a = fingerprint(f);
    expect(fingerprint({ ...f, profile: { ...f.profile, phone: "555" } })).toBe(a);
    expect(fingerprint({ ...f, resume: `${f.resume}\nCPR certified` })).not.toBe(a);
    expect(fingerprint({ ...f, profile: { ...f.profile, salary_min: 90000 } })).not.toBe(a);
  });
});

describe("approved Eligible Roles reach the engine's title list and the scorer", () => {
  const f = fx("cashier-manager-owner-70k");
  const base = () =>
    fakeDb({
      profile: { resume_text: f.resume, ...f.profile },
      search: { titles: ["Store Manager"], ...f.search },
    });

  it("Targeted (the default): opening Eligible Roles writes nothing the engine reads", async () => {
    const db = base();
    const s = await getEligible(db);
    expect(s.ready).toBe(true);
    expect(s.mode).toBe("targeted");
    expect(s.roles.length).toBeGreaterThan(15);
    expect(db.writes.filter((w: { t: string }) => w.t === "search_config")).toEqual([]);
    expect(db.tables.search_config.titles).toEqual(["Store Manager"]);
    await setRoleStatus(db, "Operations Manager", "approved");
    expect(db.tables.search_config.titles).toEqual(["Store Manager"]);
  });

  it("Eligible: an approved role is in search_config.titles (what discovery and the scorer read); Targeted puts the person's own back", async () => {
    const db = base();
    await getEligible(db);
    await setRoleStatus(db, "Operations Manager", "approved");
    await setMode(db, "eligible");
    expect(db.tables.search_config.titles).toEqual(["Operations Manager"]);
    const job = { title: "Operations Manager - Grocery", description: "Lead store operations" };
    expect(localScore(f.resume, job, db.tables.search_config.titles).reason).toMatch(
      /title matches a target/,
    );
    expect(localScore(f.resume, job, ["Barista"]).reason).not.toMatch(/title matches a target/);
    await setMode(db, "both");
    expect(db.tables.search_config.titles).toEqual(["Store Manager", "Operations Manager"]);
    await addManualRole(db, "Grocery Operations Lead");
    expect(db.tables.search_config.titles).toEqual([
      "Store Manager",
      "Operations Manager",
      "Grocery Operations Lead",
    ]);
    await setRoleStatus(db, "Operations Manager", "excluded");
    expect(db.tables.search_config.titles).toEqual(["Store Manager", "Grocery Operations Lead"]);
    await setMode(db, "targeted");
    expect(db.tables.search_config.titles).toEqual(["Store Manager"]);
  });

  it("a changed resume remakes the catalog and keeps the person's approvals", async () => {
    const db = base();
    await getEligible(db);
    await setRoleStatus(db, "General Manager", "approved");
    const first = db.tables.member_setup.roles_fingerprint;
    db.tables.profile.resume_text = `${f.resume}\n- Led a remodel project with contractors on time and on budget`;
    const s = await getEligible(db);
    expect(s.regenerated).toBe(true);
    expect(db.tables.member_setup.roles_fingerprint).not.toBe(first);
    expect(s.roles.find((r) => r.title === "General Manager")?.status).toBe("approved");
    expect((await getEligible(db)).regenerated).toBe(false);
  });

  it("without migration 20261213140000: not set up, and nothing is written", async () => {
    const db = fakeDb({
      profile: { resume_text: f.resume },
      search: { titles: ["Store Manager"] },
      setup: false,
    });
    expect((await getEligible(db)).ready).toBe(false);
    expect((await setMode(db, "eligible")).ok).toBe(false);
    expect(db.writes).toEqual([]);
  });
});

describe("review fixes", () => {
  it("a credential named for someone else, or still in progress, is not held", () => {
    expect(heldCredentials("Reported vitals to the RN on shift").has("rn_license")).toBe(false);
    expect(heldCredentials("Prepared files for the CPA each quarter").has("cpa")).toBe(false);
    expect(
      heldCredentials("Pursuing Bachelor of Science in Biology, expected 2027").has("bachelors"),
    ).toBe(false);
    expect(heldCredentials("", "Some college, working toward a bachelor's").has("bachelors")).toBe(
      false,
    );
    expect(heldCredentials("Class A Commercial Driver License, clean record").has("cdl")).toBe(
      true,
    );
  });
  it("assistant, apprentice and technology titles do not need the profession's license", () => {
    expect(requiredCredentials("Software Architect")).toEqual([]);
    expect(requiredCredentials("Solutions Architect")).toEqual([]);
    expect(requiredCredentials("Architect")).toContain("architect_license");
    expect(requiredCredentials("Physician Assistant")).not.toContain("md_do");
    expect(requiredCredentials("Teacher Assistant")).toEqual([]);
    expect(requiredCredentials("Electrician Apprentice")).toEqual([]);
    expect(requiredCredentials("Nurse Recruiter")).toEqual([]);
  });
  it("an approval made while another save was in flight is kept (compare-and-set, then redo)", async () => {
    const f = fx("cashier-manager-owner-70k");
    const db = fakeDb({
      profile: { resume_text: f.resume, ...f.profile },
      search: { titles: ["Store Manager"] },
    });
    await getEligible(db);
    await setMode(db, "eligible");
    // Another device approves between this save's read and its write.
    const realFrom = db.from;
    let once = true;
    db.from = (t: string) => {
      const q = realFrom(t);
      if (t === "member_setup" && once) {
        const update = q.update;
        q.update = (v: Record<string, unknown>) => {
          if (once) {
            once = false;
            const rolesNow = (db.tables.member_setup.roles as EligibleRole[]).map((r) =>
              r.title === "Buyer" ? { ...r, status: "approved" as const } : r,
            );
            db.tables.member_setup = {
              ...db.tables.member_setup,
              roles: rolesNow,
              updated_at: "2099-01-01T00:00:00.000Z",
            };
          }
          return update(v);
        };
      }
      return q;
    };
    await setRoleStatus(db, "Operations Manager", "approved");
    const roles = db.tables.member_setup.roles as EligibleRole[];
    expect(roles.find((r) => r.title === "Buyer")?.status).toBe("approved");
    expect(roles.find((r) => r.title === "Operations Manager")?.status).toBe("approved");
    expect(db.tables.search_config.titles).toEqual(["Operations Manager", "Buyer"]);
  });
  it("'all' only approves; any other status for all is refused", async () => {
    const f = fx("clinical-rn");
    const db = fakeDb({ profile: { resume_text: f.resume, ...f.profile }, search: { titles: [] } });
    await getEligible(db);
    expect((await setRoleStatus(db, "all", "excluded")).ok).toBe(false);
    expect((await setRoleStatus(db, "all", "approved")).ok).toBe(true);
  });
});
