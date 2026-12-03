import { describe, expect, it } from "vitest";

import { requestPass, saveStanding } from "./resolveall.server";
import { SELFID, SELFID_DECLINE, selfIdSave, type SelfIdCategory } from "./selfid";
import { STANDING, STANDING_KEYS, withStanding, type StandingKey } from "./standing";

// cert/ui2 (owner, live site: "Couldn't save" on every answer). Each answer kind Confirm these once and the
// Questions page offer is saved and reported as saved, and starting the pass after a save can never turn a kept
// answer into a failure.

/** A profile row in memory, through the client calls saveStanding makes. */
function fakeProfileDb() {
  let standing: Record<string, unknown> = {};
  const db = {
    from: () => ({
      select: () => ({
        limit: () => ({
          maybeSingle: async () => ({ data: { standing_answers: standing }, error: null }),
        }),
      }),
      update: (row: { standing_answers: Record<string, unknown> }) => ({
        eq: async () => {
          standing = row.standing_answers;
          return { error: null };
        },
      }),
    }),
    get standing() {
      return standing;
    },
  };
  return db;
}

const sample = (key: StandingKey): string => {
  const kind = STANDING[key].kind;
  if (kind === "yesno" || kind === "ack") return "Yes";
  if (kind === "number") return "3";
  return "None that I know of";
};

describe("every answer kind saves", () => {
  it("each standing question, including the lists (relatives, past relatives, contacts)", async () => {
    for (const key of STANDING_KEYS) {
      const db = fakeProfileDb();
      const r = await saveStanding(db as never, { answers: { [key]: sample(key) } });
      expect(r, key).toEqual({ ok: true });
      expect((db.standing as Record<string, { value: string }>)[key]?.value, key).toBeTruthy();
    }
    for (const key of [
      "relative_employers",
      "relative_former_employers",
      "contact_employers",
    ] as const) {
      expect(withStanding({}, { [key]: "Acme Corp, Globex" }).ok, key).toBe(true);
      expect(withStanding({}, { [key]: "Not sure" }).ok, key).toBe(true);
    }
  });

  it("each self-identification choice, and declining, for every category", () => {
    for (const cat of Object.keys(SELFID) as SelfIdCategory[]) {
      for (const choice of SELFID[cat].choices)
        expect(selfIdSave(cat, choice), `${cat}: ${choice}`).not.toBeNull();
      expect(selfIdSave(cat, SELFID_DECLINE)?.mark, cat).toBe("decline");
    }
    // Typed in another case, the same choice.
    expect(selfIdSave("gender", "male")?.mark).toBe("own:Male");
  });

  it("starting the pass after a save never throws, whatever fails on the way", async () => {
    const saved = {
      GITHUB_TOKEN: process.env["GITHUB_TOKEN"],
      GITHUB_REPO: process.env["GITHUB_REPO"],
    };
    process.env["GITHUB_TOKEN"] = "dummy-not-a-token";
    process.env["GITHUB_REPO"] = "example/repo";
    try {
      const throwing = {
        rpc: () => {
          throw new Error("database unreachable");
        },
        from: () => {
          throw new Error("database unreachable");
        },
      };
      await expect(
        requestPass(
          throwing as never,
          { sub: "00000000-0000-4000-8000-000000000001" },
          { fromSave: true },
        ),
      ).resolves.toBe(false);
      const active = {
        rpc: async () => ({ data: true, error: null }),
        from: () => {
          throw new Error("resolve_passes missing");
        },
      };
      await expect(
        requestPass(
          active as never,
          { sub: "00000000-0000-4000-8000-000000000002" },
          {
            fromSave: true,
            fetchFn: (() => {
              throw new Error("network down");
            }) as never,
          },
        ),
      ).resolves.toBe(false);
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});

describe("skew tolerance: Confirm these once never shows an ask this panel cannot save", () => {
  it("drops unknown standing keys and self-identification categories from the pass's list", async () => {
    const { foundationItems, panelCanSave } = await import("./foundation.server");
    const kept = [
      { ask: "standing:contact_employers", label: "Contacts", postings: 3, alone: 1 },
      { ask: "standing:a_key_from_a_newer_engine", label: "New", postings: 9, alone: 9 },
      { ask: "selfid:gender", label: "Gender", postings: 2, alone: 2 },
      { ask: "selfid:a_new_category", label: "New category", postings: 2, alone: 2 },
      { ask: "profile:citizenship", label: "Citizenship", postings: 2, alone: 2 },
    ];
    const asks = foundationItems(kept).map((i) => i.ask);
    expect(asks).toEqual(
      expect.arrayContaining([
        "standing:contact_employers",
        "selfid:gender",
        "profile:citizenship",
      ]),
    );
    expect(asks).not.toContain("standing:a_key_from_a_newer_engine");
    expect(asks).not.toContain("selfid:a_new_category");
    expect(panelCanSave("standing:contact_employers")).toBe(true);
    expect(panelCanSave("weird:thing")).toBe(false);
  });
});
