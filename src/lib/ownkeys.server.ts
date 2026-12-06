// ============================================================================
// ownkeys.server.ts: the member's own first Gemini key and first Groq key, for the panel's few model calls (a redraft,
// a reply to an email). The older single columns where set, else the first of that provider in the member's list
// (keylist.ts, user_keys.more_keys), so a member who saved their keys only in "My keys" is served on their own keys
// here too (owner, 6 Dec 2026: the member's keys before the shared ones). The engine asks every key in turn
// (keychain.mjs); these calls ask one.
// ============================================================================
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function ownFirstKeys(supabase: any): Promise<{ gemini: string; groq: string }> {
  try {
    const { data: own } = await supabase.from("user_keys").select("gemini_key, groq_key, more_keys").limit(1).maybeSingle();
    const { openOrNull } = await import("@/lib/sealed");
    const { parseKeys } = await import("@/lib/keylist");
    const list = parseKeys(await openOrNull(own?.more_keys ?? null, "user_keys.more_keys"));
    let gemini = String((await openOrNull(own?.gemini_key, "user_keys.gemini_key")) ?? "").trim();
    if (!/^[A-Za-z0-9_.-]{20,160}$/.test(gemini)) gemini = list.find((k) => k.provider === "gemini")?.key ?? "";
    let groq = String((await openOrNull(own?.groq_key, "user_keys.groq_key")) ?? "").trim();
    if (!/^gsk_[A-Za-z0-9]{20,120}$/.test(groq)) groq = list.find((k) => k.provider === "groq")?.key ?? "";
    return { gemini, groq };
  } catch {
    // A column newer than this database, or nothing saved.
    return { gemini: "", groq: "" };
  }
}
