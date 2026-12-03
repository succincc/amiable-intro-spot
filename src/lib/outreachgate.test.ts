import { describe, expect, it } from "vitest";
import { authorizeOutreach, sendConfirmed, employersSite, nameKey, siteOf, type OutreachAsk } from "@/lib/outreachgate";

const body = "Hello, I applied for the Store Manager opening today and wanted to introduce myself. Thank you for your time.";
const ask = (over: Partial<OutreachAsk> = {}): OutreachAsk => ({
  job: { id: "j1", company: "Acme Stores, Inc.", title: "Store Manager", status: "applied", url: "https://acme.wd1.myworkdayjobs.com/x/1", apply_url: null, submitted_at: "2026-12-01T15:00:00Z" },
  to: "careers@acmestores.com",
  cc: null,
  foundOn: "https://www.acmestores.com/contact",
  body,
  fileHead: "%PDF-1.7",
  fileBytes: 60_000,
  knownSites: [],
  ownAddresses: ["pat@example.org"],
  ownLinks: ["https://linkedin.com/in/pat-example"],
  alreadyForJob: false,
  ...over,
});
const why = (a: OutreachAsk) => { const v = authorizeOutreach(a); return v.ok ? "ok" : v.why; };

describe("the panel's own decision on a follow-up note", () => {
  it("lets through a note to the employer's own site for an application that was sent, and writes the subject itself", () => {
    const v = authorizeOutreach(ask());
    expect(v.ok).toBe(true);
    if (v.ok) {
      expect(v.company).toBe("Acme Stores, Inc.");
      expect(v.subjectFor("Pat Example")).toBe("Application for Store Manager - Pat Example");
    }
    expect(why(ask({ to: "hr@careers.acme-foods.co.uk", foundOn: "https://acme-foods.co.uk/about", job: { id: "j", company: "Globex", title: "t", status: "applied", url: "https://jobs.acme-foods.co.uk/1", confirmed_at: "2026-12-01T15:00:00Z" } }))).toBe("ok");
    expect(why(ask({ to: "jobs@northfield.org", foundOn: "https://northfield.org/jobs", knownSites: ["https://www.northfield.org/careers"], job: { id: "j", company: "NF Health", title: "t", status: "applied", apply_mode: "by_hand" } }))).toBe("ok");
  });

  it("refuses any recipient the engine's key alone names", () => {
    expect(why(ask({ to: "victim@gmail.com", foundOn: "https://gmail.com/x" }))).toMatch(/not on a site known/);
    expect(why(ask({ to: "anyone@elsewhere.com", foundOn: "https://elsewhere.com/" }))).toMatch(/not on a site known/);
    expect(why(ask({ to: "anyone@elsewhere.com" }))).toMatch(/not on the site it was found on/);
    expect(why(ask({ to: "x@acme.wd1.myworkdayjobs.com", foundOn: "https://acme.wd1.myworkdayjobs.com/x" }))).toMatch(/not on a site known/);
    expect(why(ask({ cc: "boss@elsewhere.com" }))).toMatch(/copied address/);
    expect(why(ask({ foundOn: null }))).toMatch(/no page/);
    expect(why(ask({ foundOn: "javascript:alert(1)" }))).toMatch(/no page/);
    expect(why(ask({ to: "careers@acmestores.com\r\nbcc: x@y.com" }))).toMatch(/not an address/);
  });

  it("refuses a note that is not about a sent application of the person's, or a second one for it", () => {
    expect(why(ask({ job: null }))).toMatch(/no application/);
    expect(why(ask({ job: { id: "j1", company: "Acme Stores", title: "t", status: "queued" } }))).toMatch(/was not sent/);
    expect(why(ask({ alreadyForJob: true }))).toMatch(/already sent/);
  });

  it("requires a confirmed send: status alone is never enough (the six notes of 2 Dec)", () => {
    const j = (over: Record<string, unknown>) => ({ id: "j1", company: "Acme Stores, Inc.", title: "Store Manager", status: "applied", ...over });
    // Marked applied with nothing behind it: an earlier application found on the portal, or a status left over.
    expect(why(ask({ job: j({}) }))).toMatch(/send is not confirmed/);
    expect(why(ask({ job: j({ apply_mode: "found_applied" }) }))).toMatch(/send is not confirmed/);
    expect(why(ask({ job: j({ submitted_at: null, confirmed_at: null, apply_mode: null }) }))).toMatch(/send is not confirmed/);
    expect(why(ask({ job: j({ submitted_at: "not a time" }) }))).toMatch(/send is not confirmed/);
    // Evidence of a send that did not end as an application is refused on the status first.
    for (const status of ["queued", "applying", "incomplete", "failed", "review", "skipped", "uncertain"]) {
      expect(why(ask({ job: j({ status, submitted_at: "2026-12-01T15:00:00Z", confirmed_at: "2026-12-01T16:00:00Z" }) }))).toMatch(/was not sent/);
    }
    // Each of the three proofs is enough by itself.
    expect(why(ask({ job: j({ submitted_at: "2026-12-01T15:00:00Z" }) }))).toBe("ok");
    expect(why(ask({ job: j({ confirmed_at: "2026-12-01T15:00:00Z" }) }))).toBe("ok");
    expect(why(ask({ job: j({ apply_mode: "by_hand" }) }))).toBe("ok");
    expect([sendConfirmed(null), sendConfirmed(undefined), sendConfirmed(j({ status: "rejected", submitted_at: "2026-12-01T15:00:00Z" }) as never)]).toEqual([false, false, false]);
  });

  it("refuses text carrying anybody else's address or link, and any file that is not a resume-sized PDF", () => {
    expect(why(ask({ body: `${body} Reply to attacker@evil.example please.` }))).toMatch(/address that is not/);
    expect(why(ask({ body: `${body} See https://evil.example/login` }))).toMatch(/link that is not/);
    expect(why(ask({ body: `${body} https://linkedin.com/in/pat-example and pat@example.org` }))).toBe("ok");
    expect(why(ask({ body: "x".repeat(3001) }))).toMatch(/length/);
    expect(why(ask({ fileHead: "PK\u0003\u0004" }))).toMatch(/not a PDF/);
    expect(why(ask({ fileBytes: 4_000_000 }))).toMatch(/size/);
  });

  it("reads sites and names plainly", () => {
    expect([siteOf("www.careers.acme.com"), siteOf("a.b.acme.co.uk"), nameKey("The Acme Co., LLC")]).toEqual(["acme.com", "acme.co.uk", "acme"]);
    expect([employersSite("acme.com", "Acme Stores", []), employersSite("ac.com", "Acme", []), employersSite("outlook.com", "Outlook", [])]).toEqual([true, false, false]);
  });
});
