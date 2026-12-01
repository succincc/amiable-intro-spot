import { describe, expect, it } from "vitest";
import { judgeCodeMail, pickCode, fromPortal, kindOf, codeIn } from "./vcode";
// @ts-expect-error plain JavaScript modules, no declarations
import { FIXTURES, HELD_OUT, askOf, score } from "../../loadtest/vcode-fixtures.mjs";
// @ts-expect-error plain JavaScript modules, no declarations
import { HELD_OUT_2 } from "../../loadtest/vcode-fixtures2.mjs";
// @ts-expect-error plain JavaScript modules, no declarations
import { awaitCode, noteAccountStep, resetCodes } from "../../vcode.mjs";

type Fx = { id: string; want: { refuse?: string; code?: string; link?: string } };

describe("verification codes: only the engine's own step, only the portal's own mail", () => {
  it("hands back every code and link of the fixtures and refuses every look-alike, stale, human check and phishing-like message", () => {
    const s = score((m: never, a: never, n: number) => judgeCodeMail(m, a, n));
    expect(s.wrong).toEqual([]);
    expect([s.precision, s.recall]).toEqual([1, 1]);
  });

  it("reads the held-out fixtures right (first reading: precision 2/3, recall 2/5; see fc-mail2.md)", () => {
    for (const f of HELD_OUT as Fx[]) {
      const { ask, mail, now } = askOf(f);
      const v = judgeCodeMail(mail, ask, now);
      if (f.want.refuse)
        expect([f.id, v.ok, v.ok ? null : v.why]).toEqual([f.id, false, f.want.refuse]);
      else
        expect([f.id, v.ok ? (v.code ?? v.link) : v.why]).toEqual([
          f.id,
          f.want.code ?? f.want.link,
        ]);
    }
  });

  it("reads the second held-out set right (first reading: precision 7/8, recall 7/8: a phishing reply asking for the password accepted, a code written in two groups cut; see fc-mail2.md)", () => {
    for (const f of HELD_OUT_2 as Fx[]) {
      const { ask, mail, now } = askOf(f);
      const v = judgeCodeMail(mail, ask, now);
      if (f.want.refuse)
        expect([f.id, v.ok, v.ok ? null : v.why]).toEqual([f.id, false, f.want.refuse]);
      else
        expect([f.id, v.ok ? (v.code ?? v.link) : v.why]).toEqual([
          f.id,
          f.want.code ?? f.want.link,
        ]);
    }
  });
  it("tells a sending domain from a look-alike by the address alone, never the display name", () => {
    expect(fromPortal("acme@myworkday.com", "acme.wd5.myworkdayjobs.com")).toBe("yes");
    expect(fromPortal("x@mail.ultipro.com", "recruiting.ultipro.com")).toBe("yes");
    expect(fromPortal("x@myworkday.com.evil.example", "acme.wd5.myworkdayjobs.com")).toBe(
      "lookalike",
    );
    expect(fromPortal("x@xn--wrkday-8ya.com", "acme.wd5.myworkdayjobs.com")).toBe("lookalike");
    expect(fromPortal("Workday <help@gmail.com>", "acme.wd5.myworkdayjobs.com")).toBe("no");
    expect(fromPortal("careers@acme-careers.com", "careers.acme-careers.com")).toBe("yes");
  });

  it("says what kind of mail it is", () => {
    expect(
      kindOf("Verify you are human", "Complete the CAPTCHA to continue your application"),
    ).toBe("human_check");
    expect(
      kindOf(
        "Account notice",
        "Your candidate account will be suspended unless you reply with the code",
      ),
    ).toBe("phishing_like");
    expect(kindOf("Your order", "Your delivery code is 1234")).toBe("unrelated");
    expect(kindOf("Sign in", "Your one-time sign-in code for the careers portal is 123456")).toBe(
      "sign_in_code",
    );
  });

  it("never takes a requisition number, a phone number or a year for a code", () => {
    expect(
      codeIn("Application received", "Requisition 204812. Call 555-201-3344. Starting 2027."),
    ).toBeNull();
  });

  it("does not guess between two different codes that arrived together", () => {
    const t0 = Date.UTC(2026, 11, 2, 9, 0, 0);
    const ask = {
      personId: "p",
      portalDomain: "recruiting.ultipro.com",
      startedAt: t0,
      timeoutMs: 300_000,
      engineStarted: true,
    };
    const m = (id: string, code: string, after: number) => ({
      message_id: id,
      mailbox: "p",
      from_addr: "noreply@ultipro.com",
      subject: "Verification Code",
      body: `Your verification code is ${code}. Enter it to create your candidate account.`,
      received_at: new Date(t0 + after).toISOString(),
      auth_results:
        "mx.google.com; spf=pass (google.com: domain of noreply@ultipro.com designates 192.0.2.10 as permitted sender) smtp.mailfrom=noreply@ultipro.com; dmarc=pass (p=REJECT) header.from=ultipro.com",
    });
    expect(
      pickCode([m("a", "111111", 30_000), m("b", "222222", 31_000)], ask, t0 + 60_000).ok,
    ).toBe(false);
    const later = pickCode([m("a", "111111", 30_000), m("b", "222222", 90_000)], ask, t0 + 100_000);
    expect(later.ok && later.code).toBe("222222");
    expect(pickCode([m("a", "111111", 30_000)], ask, t0 + 60_000, new Set(["a"])).ok).toBe(false);
  });

  it("awaitCode reads nothing for a step the engine did not record, and nothing from a panel that does not judge strictly", async () => {
    resetCodes();
    let asked = 0;
    const deps = {
      ask: async () => {
        asked++;
        return { code: "123456" };
      },
      sleep: async () => {},
      now: () => Date.UTC(2026, 11, 2, 9, 1),
    };
    const t0 = Date.UTC(2026, 11, 2, 9, 0);
    const no = await awaitCode(
      { personId: "p", portalDomain: "recruiting.ultipro.com", startedAt: t0, timeoutMs: 60_000 },
      deps,
    );
    expect([no.ok, no.why, asked]).toEqual([false, "not the engine's own step", 0]);
    noteAccountStep({ personId: "p", portalDomain: "recruiting.ultipro.com", at: t0 });
    const loose = await awaitCode(
      { personId: "p", portalDomain: "recruiting.ultipro.com", startedAt: t0, timeoutMs: 60_000 },
      deps,
    );
    expect([loose.ok, asked]).toEqual([false, 1]);
    // Another person, or another portal: still not the engine's own step.
    expect(
      (
        await awaitCode(
          { personId: "q", portalDomain: "recruiting.ultipro.com", startedAt: t0 },
          deps,
        )
      ).why,
    ).toBe("not the engine's own step");
    expect(
      (
        await awaitCode(
          { personId: "p", portalDomain: "recruiting.paylocity.com", startedAt: t0 },
          deps,
        )
      ).why,
    ).toBe("not the engine's own step");
  });

  it("awaitCode hands back the strict panel's code once, and never the same message twice", async () => {
    resetCodes();
    const t0 = Date.UTC(2026, 11, 2, 9, 0);
    noteAccountStep({ personId: "p", portalDomain: "acme.wd5.myworkdayjobs.com", at: t0 });
    let clock = t0;
    const deps = {
      ask: async () => ({
        strict: true,
        code: "739104",
        link: null,
        message_id: "m1",
        counts: { accepted: 1 },
      }),
      sleep: async (ms: number) => {
        clock += ms;
      },
      now: () => clock,
    };
    const got = await awaitCode(
      {
        personId: "p",
        portalDomain: "acme.wd5.myworkdayjobs.com",
        startedAt: t0,
        timeoutMs: 60_000,
      },
      deps,
    );
    expect([got.ok, got.code]).toEqual([true, "739104"]);
    const again = await awaitCode(
      {
        personId: "p",
        portalDomain: "acme.wd5.myworkdayjobs.com",
        startedAt: t0,
        timeoutMs: 60_000,
      },
      deps,
    );
    expect(again.ok).toBe(false);
  });

  it("takes a code only when Gmail's own check says the portal's domain sent it (S7)", async () => {
    const { senderAuthenticated } = await import("./vcode");
    const portal = "recruiting.ultipro.com";
    expect(senderAuthenticated("mx.google.com; dkim=pass header.i=@ultipro.com; spf=pass smtp.mailfrom=noreply@ultipro.com; dmarc=pass (p=REJECT) header.from=ultipro.com", portal)).toBe(true);
    expect(senderAuthenticated("mx.google.com; spf=pass (google.com: domain of b@mail.ukg.com designates x) smtp.mailfrom=b@mail.ukg.com; dmarc=none header.from=ukg.com", portal)).toBe(true);
    for (const forged of [
      null,
      "",
      "relay.spoof.example; dmarc=pass header.from=ultipro.com",
      "mx.google.com; spf=fail smtp.mailfrom=x@spoof.example; dmarc=fail header.from=ultipro.com",
      "mx.google.com; spf=softfail smtp.mailfrom=noreply@ultipro.com; dmarc=none header.from=ultipro.com",
      "mx.google.com; spf=pass smtp.mailfrom=x@spoof.example; dmarc=pass header.from=spoof.example",
      "mx.google.com; dmarc=pass header.from=ultipro.com.spoof.example",
      "mx.google.com; spf=neutral smtp.mailfrom=noreply@ultipro.com",
    ])
      expect([forged, senderAuthenticated(forged, portal)]).toEqual([forged, false]);
  });
});
