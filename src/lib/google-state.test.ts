// The consent state is tied to the browser that pressed connect (fc/sec):
// google.server.ts signState / readState / stateBound, the real functions,
// with a made-up client secret. No network.
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { connectCookieFrom, connectNonce, readState, signState, stateBound } from "@/lib/google.server";

const uid = "11111111-2222-4333-8444-555555555555";
const before = process.env["GOOGLE_CLIENT_SECRET"];
beforeEach(() => {
  process.env["GOOGLE_CLIENT_SECRET"] = "test-only-client-secret";
});
afterEach(() => {
  if (before === undefined) delete process.env["GOOGLE_CLIENT_SECRET"];
  else process.env["GOOGLE_CLIENT_SECRET"] = before;
});

describe("consent state bound to the connecting browser", () => {
  it("a bound state reads back as its person and passes only with its own cookie", async () => {
    const nonce = connectNonce();
    const state = await signState(uid, Date.now(), nonce);
    expect(state.split(".")).toHaveLength(4);
    expect(await readState(state)).toBe(uid);
    expect(await stateBound(state, `x=1; apn_gconnect=${nonce}`, {})).toBe(true);
    expect(await stateBound(state, null, {})).toBe(false);
    expect(await stateBound(state, `apn_gconnect=${connectNonce()}`, {})).toBe(false);
    expect(await stateBound(state, `apn_gconnectx=${nonce}`, {})).toBe(false);
  });

  it("an unbound (old) state is refused by the binding check, unless it is turned off", async () => {
    const old = await signState(uid);
    expect(await readState(old)).toBe(uid);
    expect(await stateBound(old, `apn_gconnect=${connectNonce()}`, {})).toBe(false);
    expect(await stateBound(old, null, { GMAIL_STATE_COOKIE: "off" })).toBe(true);
  });

  it("the binding cannot be moved: another person's id, a changed binding or a stale time break the seal", async () => {
    const nonce = connectNonce();
    const state = await signState(uid, Date.now(), nonce);
    const [, until, bind, mark] = state.split(".");
    const other = "99999999-2222-4333-8444-555555555555";
    expect(await readState(`${other}.${until}.${bind}.${mark}`)).toBeNull();
    expect(await readState(`${uid}.${until}.${"A".repeat(22)}.${mark}`)).toBeNull();
    expect(await readState(`${uid}.${until}.${mark}`)).toBeNull();
    expect(await readState(await signState(uid, Date.now() - 21 * 60_000, nonce))).toBeNull();
    expect(connectCookieFrom("a=b; apn_gconnect=v1 ; c=d")).toBe("v1");
    expect(connectCookieFrom("")).toBeNull();
  });
});
