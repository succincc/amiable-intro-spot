import { describe, expect, it } from "vitest";

import { addKey, moveKey, parseKeys, removeKey, shownKeys, validKey, MAX_KEYS, type StoredKey } from "./keylist";

// Owner, 6 Dec 2026: any number of the member's own keys per provider, used before the shared ones, in their order.
describe("keylist (the member's own keys)", () => {
  const G1 = "AIzaSyExampleExampleExampleOne1234";
  const G2 = "AIzaSyExampleExampleExampleTwo5678";
  const GQ = "gsk_exampleexampleexampleexample12";

  it("takes several keys of one provider, refuses a malformed or repeated one, and a Cloudflare token only with its account", () => {
    let list: StoredKey[] = [];
    const a = addKey(list, { provider: "gemini", key: G1, label: "free" }, "k1");
    expect(a.ok).toBe(true);
    if (a.ok) list = a.list;
    const b = addKey(list, { provider: "gemini", key: G2, label: "paid" }, "k2");
    expect(b.ok).toBe(true);
    if (b.ok) list = b.list;
    expect(addKey(list, { provider: "gemini", key: G1 }, "k3").ok).toBe(false);
    expect(addKey(list, { provider: "groq", key: "not-a-key" }, "k4").ok).toBe(false);
    expect(addKey(list, { provider: "cloudflare", key: "a".repeat(40) }, "k5").ok).toBe(false);
    expect(addKey(list, { provider: "cloudflare", key: "a".repeat(40), account: "0123456789abcdef0123456789abcdef" }, "k6").ok).toBe(true);
    expect(list.map((k) => k.provider)).toEqual(["gemini", "gemini"]);
  });

  it("shows only the provider, the label and the last four characters, never the key", () => {
    const list: StoredKey[] = [{ id: "k1", provider: "groq", key: GQ, label: "mine", added: "2026-12-06T00:00:00Z" }];
    const shown = shownKeys(list);
    expect(shown).toEqual([{ id: "k1", provider: "groq", label: "mine", tail: "le12", added: "2026-12-06T00:00:00Z" }]);
    expect(JSON.stringify(shown)).not.toContain(GQ);
  });

  it("keeps the order the member sets, removes one, and reads back only well-formed entries", () => {
    const list: StoredKey[] = [
      { id: "a", provider: "gemini", key: G1, added: "x" },
      { id: "b", provider: "gemini", key: G2, added: "x" },
      { id: "c", provider: "groq", key: GQ, added: "x" },
    ];
    expect(moveKey(list, "c", -1).map((k) => k.id)).toEqual(["a", "c", "b"]);
    expect(moveKey(list, "a", -1).map((k) => k.id)).toEqual(["a", "b", "c"]);
    expect(removeKey(list, "b").map((k) => k.id)).toEqual(["a", "c"]);
    expect(parseKeys(JSON.stringify([...list, { id: "d", provider: "groq", key: "bad" }, null])).map((k) => k.id)).toEqual(["a", "b", "c"]);
    expect(parseKeys("not json")).toEqual([]);
    expect(validKey("nvidia", "x".repeat(40))).toBe(false);
  });

  it(`holds at most ${MAX_KEYS} keys`, () => {
    const list: StoredKey[] = Array.from({ length: MAX_KEYS }, (_, i) => ({ id: `k${i}`, provider: "gemini" as const, key: `AIzaSyExampleExampleExample${String(i).padStart(4, "0")}`, added: "x" }));
    expect(addKey(list, { provider: "groq", key: GQ }, "new").ok).toBe(false);
  });
});
