import { describe, expect, it } from "vitest";
import { accountsOn, withAccountsChoice, withStanding, ACCOUNTS_OPT_OUT } from "./standing";

// Owner (5 Dec 2026, a major bug): account creation is on for every member unless they turned it off.
describe("accountsOn", () => {
  it("is on for a member who never chose, whatever the old column says", () => {
    expect(accountsOn({})).toBe(true);
    expect(accountsOn({ create_accounts: false })).toBe(true);
    expect(accountsOn({ create_accounts: null, standing_answers: null })).toBe(true);
    expect(accountsOn(null)).toBe(true);
  });
  it("is off only when the member turned it off", () => {
    const off = withAccountsChoice({}, false, "2026-12-05T00:00:00.000Z");
    expect(off[ACCOUNTS_OPT_OUT]).toEqual({ value: "Yes", at: "2026-12-05T00:00:00.000Z" });
    expect(accountsOn({ create_accounts: false, standing_answers: off })).toBe(false);
    expect(accountsOn({ standing_answers: withAccountsChoice(off, true) })).toBe(true);
  });
  it("keeps every other standing answer when switched, and a later answer keeps the switch", () => {
    const given = { how_heard: { value: "LinkedIn", at: "2026-12-01T00:00:00.000Z" } };
    const off = withAccountsChoice(given, false);
    expect(off["how_heard"]).toEqual(given.how_heard);
    const later = withStanding(off, { how_heard: "Indeed" });
    expect(later.ok).toBe(true);
    if (later.ok) expect(accountsOn({ standing_answers: later.answers })).toBe(false);
    expect(withAccountsChoice(off, true)).toEqual(given);
  });
});

describe("recoveryOn", () => {
  it("is on for a member who never chose, off only when they turned it off", async () => {
    const { recoveryOn, withOptOut, RECOVERY_OPT_OUT } = await import("./standing");
    expect(recoveryOn({})).toBe(true);
    expect(recoveryOn({ account_recovery: false })).toBe(true);
    const off = withOptOut({}, RECOVERY_OPT_OUT, false, "2026-12-05T00:00:00.000Z");
    expect(recoveryOn({ account_recovery: false, standing_answers: off })).toBe(false);
    expect(recoveryOn({ account_recovery: true, standing_answers: withOptOut(off, RECOVERY_OPT_OUT, true) })).toBe(true);
    expect(accountsOn({ standing_answers: off })).toBe(true);
  });
});
