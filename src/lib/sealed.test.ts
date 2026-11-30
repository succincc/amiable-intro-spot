import { describe, expect, it } from "vitest";
import { isSealed, open, openOrNull, seal, SealError, sealKeys } from "./sealed";

const ENGINE = "../../sealed.mjs";
const keyB64 = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));

describe("secrets sealed at rest", () => {
  it("seals and opens a value, and the sealed text holds no part of it", async () => {
    const keys = await sealKeys({ SEAL_KEY: keyB64() });
    const secret = "1//0refresh-token-example-ÄÖÜ-✓";
    const s = await seal(secret, "google_tokens.refresh_token", keys);
    expect(isSealed(s)).toBe(true);
    expect(s).not.toContain("refresh-token");
    expect(await open(s, "google_tokens.refresh_token", keys)).toBe(secret);
  });
  it("each sealing is different (a fresh IV), each opens", async () => {
    const keys = await sealKeys({ SEAL_KEY: keyB64() });
    const a = await seal("same", "user_keys.gemini_key", keys);
    const b = await seal("same", "user_keys.gemini_key", keys);
    expect(a).not.toBe(b);
    expect(await open(a, "user_keys.gemini_key", keys)).toBe("same");
    expect(await open(b, "user_keys.gemini_key", keys)).toBe("same");
  });
  it("a plain value passes through: read-both", async () => {
    const keys = await sealKeys({ SEAL_KEY: keyB64() });
    expect(await open("plain-old-value", "user_keys.gemini_key", keys)).toBe("plain-old-value");
    expect(await open(null, "user_keys.gemini_key", keys)).toBe(null);
  });
  it("with no key held, nothing is sealed and nothing breaks", async () => {
    expect(await seal("value", "user_keys.gemini_key", [])).toBe("value");
    expect(await seal("", "user_keys.gemini_key", [])).toBe("");
  });
  it("a value moved to another column does not open", async () => {
    const keys = await sealKeys({ SEAL_KEY: keyB64() });
    const s = await seal("x", "user_keys.gemini_key", keys);
    await expect(open(s, "user_keys.groq_key", keys)).rejects.toBeInstanceOf(SealError);
  });
  it("an altered value does not open", async () => {
    const keys = await sealKeys({ SEAL_KEY: keyB64() });
    const s = await seal("x", "call_keys.voice_key", keys);
    // A character whose every bit counts (the last ones of base64 can carry
    // unused bits, so changing them sometimes changed nothing: a flaky test).
    const at = s.length - 6;
    const bent = `${s.slice(0, at)}${s[at] === "A" ? "B" : "A"}${s.slice(at + 1)}`;
    await expect(open(bent, "call_keys.voice_key", keys)).rejects.toBeInstanceOf(SealError);
  });
  it("a key the server does not hold is said, not guessed", async () => {
    const s = await seal("x", "call_keys.voice_key", await sealKeys({ SEAL_KEY: keyB64() }));
    const other = await sealKeys({ SEAL_KEY: keyB64() });
    await expect(open(s, "call_keys.voice_key", other)).rejects.toThrow(/does not hold/);
    expect(await openOrNull(s, "call_keys.voice_key", other)).toBe(null);
  });
  it("after a rotation the previous key still opens old values; new ones use the new key", async () => {
    const oldK = keyB64();
    const newK = keyB64();
    const before = await seal("x", "user_keys.gemini_key", await sealKeys({ SEAL_KEY: oldK }));
    const after = await sealKeys({ SEAL_KEY: newK, SEAL_KEY_PREVIOUS: oldK });
    expect(await open(before, "user_keys.gemini_key", after)).toBe("x");
    const resealed = await seal(
      await open(before, "user_keys.gemini_key", after),
      "user_keys.gemini_key",
      after,
    );
    expect(resealed.split(":")[2]).toBe(after[0]?.id);
  });
  it("a key of the wrong length is refused", async () => {
    await expect(sealKeys({ SEAL_KEY: btoa("short") })).rejects.toBeInstanceOf(SealError);
  });
  it("the engine's sealed.mjs and the panel open each other's values", async () => {
    const engine = await import(/* @vite-ignore */ ENGINE);
    const k = keyB64();
    const panelKeys = await sealKeys({ SEAL_KEY: k });
    const engineKeys = await engine.sealKeys({ SEAL_KEY: k });
    expect(engineKeys[0].id).toBe(panelKeys[0]?.id);
    const byPanel = await seal("from the panel", "user_keys.gemini_key", panelKeys);
    expect(await engine.open(byPanel, "user_keys.gemini_key", engineKeys)).toBe("from the panel");
    const byEngine = await engine.seal("from the engine", "user_keys.gemini_key", engineKeys);
    expect(await open(byEngine, "user_keys.gemini_key", panelKeys)).toBe("from the engine");
    expect(engine.isSealed(byPanel) && isSealed(byEngine)).toBe(true);
  });
});
