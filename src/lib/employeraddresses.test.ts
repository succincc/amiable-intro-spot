/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";

import { fakeDb } from "./fakedb.testkit";
import {
  answerEmployerAddress,
  checkAddress,
  employerKey,
  plausibleEmployer,
  readEmployerAddresses,
} from "./employeraddresses.server";

// Made-up employers and addresses only.
const asked = () => ({
  id: 1,
  user_id: "u1",
  employer_key: "fixture goods",
  employer: "Fixture Goods LLC",
  branch_key: "toms river|NJ",
  role_city: "Toms River",
  role_state: "NJ",
  role_title: "Owner",
  status: "asked",
  street: null,
  street2: null,
  city: null,
  region: null,
  postal_code: null,
  source: null,
  reason: "2 published locations in the town on the person's history",
  options: [
    {
      id: "o1",
      street: "12 Harbor Rd",
      city: "Toms River",
      state: "NJ",
      zip: "08754",
      source: "employer_site",
    },
    {
      id: "o2",
      street: "90 Mill St",
      city: "Toms River",
      state: "NJ",
      zip: "08753",
      source: "employer_site",
    },
  ],
  updated_at: "2026-12-01T01:00:00Z",
});
const resolved = () => ({
  ...asked(),
  id: 2,
  employer_key: "other works",
  employer: "Other Works Inc",
  status: "resolved",
  street: "5 Other Ave",
  city: "Trenton",
  region: "NJ",
  postal_code: "08608",
  source: "employer_site",
  options: [],
  updated_at: "2026-12-01T02:00:00Z",
});

describe("previous employers' addresses: the review", () => {
  it("lists the ones waiting for the person first, with the locations offered", async () => {
    const db = fakeDb({ employer_addresses: [resolved(), asked()] });
    const got = await readEmployerAddresses(db);
    expect(got.available).toBe(true);
    expect(got.waiting).toBe(1);
    expect(got.items.map((i) => i.status)).toEqual(["asked", "resolved"]);
    expect(got.items[0]!.options.map((o) => o.id)).toEqual(["o1", "o2"]);
    expect(got.items[0]!.current).toBeNull();
    expect(got.items[1]!.current?.street).toBe("5 Other Ave");
  });

  it("before the migration, the list is empty and saving says it is not on yet", async () => {
    const db = fakeDb({}, { missing: ["employer_addresses"] });
    expect(await readEmployerAddresses(db)).toEqual({ available: false, items: [], waiting: 0 });
    const r = await answerEmployerAddress(db, { id: "1", choose: "o1" });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/not switched on/);
  });

  it("an offered location chosen is confirmed with where it came from", async () => {
    const db = fakeDb({ employer_addresses: [asked()] });
    expect(await answerEmployerAddress(db, { id: "1", choose: "o2" })).toEqual({ ok: true });
    const row = (db.tables as any).employer_addresses[0];
    expect([row.status, row.street, row.city, row.region, row.postal_code, row.source]).toEqual([
      "confirmed",
      "90 Mill St",
      "Toms River",
      "NJ",
      "08753",
      "employer_site",
    ]);
    expect(row.confirmed_at).toBeTruthy();
  });

  it("a location that was not offered is refused; nothing is saved", async () => {
    const db = fakeDb({ employer_addresses: [asked()] });
    const r = await answerEmployerAddress(db, { id: "1", choose: "o9" });
    expect(r.ok).toBe(false);
    expect((db.tables as any).employer_addresses[0].status).toBe("asked");
    expect(db.writes.filter((w) => w.op === "update")).toHaveLength(0);
  });

  it("the person's own address is checked for its shape and saved as theirs", async () => {
    const db = fakeDb({ employer_addresses: [asked()] });
    expect(
      (
        await answerEmployerAddress(db, {
          id: "1",
          own: { street: "PO Box 4", city: "Toms River", state: "NJ", zip: "08753" },
        })
      ).ok,
    ).toBe(false);
    expect(
      (
        await answerEmployerAddress(db, {
          id: "1",
          own: { street: "Main Street", city: "Toms River", state: "NJ", zip: "08753" },
        })
      ).ok,
    ).toBe(false);
    expect(
      (
        await answerEmployerAddress(db, {
          id: "1",
          own: { street: "7 Bay Ave", city: "Toms River", state: "New Jersey", zip: "08753" },
        })
      ).ok,
    ).toBe(false);
    expect(
      await answerEmployerAddress(db, {
        id: "1",
        own: {
          street: "7 Bay Ave",
          street2: "Suite 2",
          city: "Toms River",
          state: "nj",
          zip: "08753",
        },
      }),
    ).toEqual({ ok: true });
    const row = (db.tables as any).employer_addresses[0];
    expect([row.status, row.street, row.street2, row.region, row.source]).toEqual([
      "confirmed",
      "7 Bay Ave",
      "Suite 2",
      "NJ",
      "person",
    ]);
  });

  it("declining clears any address and is never typed; a resolved one can be corrected", async () => {
    const db = fakeDb({ employer_addresses: [asked(), resolved()] });
    expect(await answerEmployerAddress(db, { id: "1", decline: true })).toEqual({ ok: true });
    expect(
      await answerEmployerAddress(db, {
        id: "2",
        own: { street: "6 Other Ave", city: "Trenton", state: "NJ", zip: "08608" },
      }),
    ).toEqual({ ok: true });
    const [a, b] = (db.tables as any).employer_addresses;
    expect([a.status, a.street, a.confirmed_at]).toEqual(["declined", null, null]);
    expect([b.status, b.street, b.source]).toEqual(["confirmed", "6 Other Ave", "person"]);
  });

  it("checkAddress: what a typed address must be", () => {
    expect(checkAddress({ street: "1 A St", city: "X", state: "NJ", zip: "08540" }).ok).toBe(true);
    expect(checkAddress({ street: "1 A St", city: "", state: "NJ", zip: "08540" }).ok).toBe(false);
    expect(checkAddress({ street: "1 A St", city: "X", state: "ZZ", zip: "08540" }).ok).toBe(false);
    expect(checkAddress({ street: "1 A St", city: "X", state: "NJ", zip: "8540" }).ok).toBe(false);
  });
});

// acc-parse: a resume read badly put the ends of wrapped bullets and a placeholder in the experience bank as
// employers, and the review asked the person to type an address for each ("monthly performance reports.",
// "operational efficiency.", "(employer not read)", each "researched: no published address found and no town on
// the person's history"). Made-up employers only.
describe("previous employers' addresses: only real employers, as the person's history now has them", () => {
  const question = (
    id: number,
    employer: string,
    city: string | null = null,
    state: string | null = null,
  ) => ({
    ...asked(),
    id,
    employer_key: employerKey(employer),
    employer,
    branch_key: city && state ? `${city.toLowerCase()}|${state}` : "",
    role_city: city,
    role_state: state,
    reason:
      "researched 2026-12-04 (4): no published address found and no town on the person's history",
    options: [],
  });

  it("never asks about words that cannot be an employer", async () => {
    const db = fakeDb({
      employer_addresses: [
        question(11, "monthly performance reports."),
        question(12, "operational efficiency."),
        question(13, "(employer not read)"),
        question(14, "• Managed the front desk"),
        question(15, "Atlantic Business Services", "Edison", "NJ"),
      ],
    });
    const got = await readEmployerAddresses(db);
    expect(got.items.map((i) => i.employer)).toEqual(["Atlantic Business Services"]);
    expect(got.waiting).toBe(1);
    expect(
      ["Fictional Freight Co.", "eBay", "Smith & Jones, P.C.", "Atlantic Business Services"].map(
        plausibleEmployer,
      ),
    ).toEqual([true, true, true, true]);
    expect(
      [
        "operational efficiency.",
        "monthly performance reports.",
        "(employer not read)",
        "",
        "- Led a team",
        "managed accounts for the region",
      ].map(plausibleEmployer),
    ).toEqual([false, false, false, false, false, false]);
  });

  it("does not put a question about an employer or a town the experience bank has since corrected", async () => {
    const db = fakeDb({
      experience: [
        {
          company: "Atlantic Business Services",
          title: "Operations Manager",
          location: "Edison, NJ",
        },
        { company: "Garden State Logistics", title: "Account Manager", location: "Newark, NJ" },
        { company: "Shore Point Insurance", title: "Representative", location: null },
      ],
      employer_addresses: [
        // Asked when the role had no town; its town has been read since: researched again for it, not asked.
        question(21, "Atlantic Business Services"),
        // Asked for the town the role has: still the person's.
        question(22, "Garden State Logistics", "Newark", "NJ"),
        // An employer the history no longer names (corrected in the bank).
        question(23, "Garden State"),
        // Still no town on the role: still asked.
        question(24, "Shore Point Insurance"),
        // Settled ones stay whatever the bank says.
        { ...resolved(), id: 25 },
      ],
    });
    const got = await readEmployerAddresses(db);
    expect(got.items.map((i) => [i.employer, i.status])).toEqual([
      ["Garden State Logistics", "asked"],
      ["Shore Point Insurance", "asked"],
      ["Other Works Inc", "resolved"],
    ]);
    expect(got.waiting).toBe(2);
  });
});
