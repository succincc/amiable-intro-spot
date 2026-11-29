import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { BOARD_DOMAINS, BOARD_SIGN_IN_REFUSED, hostOnly, isBoardHost } from "./boardhosts";

// @ts-expect-error — untyped root engine ESM module
const route = await import("../../boardroute.mjs");

const fixture = JSON.parse(
  readFileSync(new URL("../../loadtest/board-hosts.json", import.meta.url), "utf8"),
) as {
  board: string[];
  not_board: string[];
};

describe("job board hosts: a board's sign-in is never stored", () => {
  it("is the engine's own list of board domains, entry for entry", () => {
    expect([...BOARD_DOMAINS]).toEqual(route.ALL_BOARD_DOMAINS);
  });

  it("knows a board's host however it was written, and no look-alike", () => {
    for (const h of fixture.board) expect([h, isBoardHost(h)]).toEqual([h, true]);
    for (const h of fixture.not_board) expect([h, isBoardHost(h)]).toEqual([h, false]);
  });

  it("agrees with the engine on every host of the fixture", () => {
    for (const h of [...fixture.board, ...fixture.not_board])
      expect([h, isBoardHost(h)]).toEqual([h, route.boardOfHost(h) !== null]);
  });

  it("compares the host alone", () => {
    expect(hostOnly("HTTPS://user@Secure.Indeed.com:443/auth?x=1")).toBe("secure.indeed.com");
    expect(hostOnly("")).toBe("");
    expect(isBoardHost(null)).toBe(false);
  });

  it("the panel's own save refuses a board host before anything is sealed or written, and takes no session", () => {
    const src = readFileSync(new URL("./site-accounts.functions.ts", import.meta.url), "utf8");
    const save = src.slice(
      src.indexOf("export const saveSiteAccount"),
      src.indexOf("export const removeSiteAccount"),
    );
    expect(
      save.indexOf(
        "if (isBoardHost(host)) return { ok: false as const, message: BOARD_SIGN_IN_REFUSED }",
      ),
    ).toBeGreaterThan(0);
    expect(save.indexOf("isBoardHost(host)")).toBeLessThan(save.indexOf("await seal("));
    expect(save.indexOf("isBoardHost(host)")).toBeLessThan(save.indexOf(".upsert("));
    expect(/session_state|data\.session/.test(src)).toBe(false);
    expect(BOARD_SIGN_IN_REFUSED).toMatch(/never stored/);
  });

  it("the panel's server starts no search of a job board and says none was started", () => {
    const src = readFileSync(new URL("./engine.functions.ts", import.meta.url), "utf8");
    expect(
      /discover-boards|dispatchBoardDiscovery|cloud discovery|connected job boards/.test(src),
    ).toBe(false);
  });

  it("a board sign-in left from before is never opened or listed", () => {
    const src = readFileSync(new URL("./site-accounts.functions.ts", import.meta.url), "utf8");
    const list = src.slice(
      src.indexOf("export const listSiteAccounts"),
      src.indexOf("export const saveSiteAccount"),
    );
    expect(list.indexOf("if (isBoardHost(r.host)) continue;")).toBeGreaterThan(0);
    expect(list.indexOf("if (isBoardHost(r.host)) continue;")).toBeLessThan(
      list.indexOf("openOrNull(r.password"),
    );
  });
});
