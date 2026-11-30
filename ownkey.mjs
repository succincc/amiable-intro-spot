// A person's own key to the writing model, where they have saved one.
//
// The runner's shared key is the fallback. A person who has pasted their own
// in Settings has their resumes and answers written on their own free
// allowance instead; the key is put where the rest of the code already
// looks for one, and is never printed.

// Stored sealed where SEAL_KEY is set (sealed.mjs): opened here with the
// runner's copy of the key; one that cannot be opened counts as none saved.
import { openOrNull } from "./sealed.mjs";
// provision.mjs: a provider on the person's own key is theirs alone and is
// never held to the shared pool's per-person share.
import { markOwn } from "./provision.mjs";

/** Takes the script's own way of asking the database. Says only whether a key was found. */
export async function useOwnKey(db) {
  // The second key, for when the first has no allowance left: asked for on
  // its own, since the column is newer than some databases.
  try {
    const rows = await db("user_keys?select=groq_key&limit=1");
    const second = String((await openOrNull(rows?.[0]?.groq_key, "user_keys.groq_key")) ?? "").trim();
    if (/^gsk_[A-Za-z0-9]{20,120}$/.test(second)) {
      process.env.GROQ_API_KEY = second;
      markOwn("groq");
    }
  } catch {
    /* no such column yet, or nothing saved: the shared one, if any, stands */
  }
  try {
    const rows = await db("user_keys?select=gemini_key&limit=1");
    const key = String((await openOrNull(rows?.[0]?.gemini_key, "user_keys.gemini_key")) ?? "").trim();
    if (/^[A-Za-z0-9_-]{20,80}$/.test(key)) {
      process.env.GEMINI_API_KEY = key;
      markOwn("gemini");
      return true;
    }
  } catch {
    /* the table is newer than this database, or nothing is saved: the shared key stands */
  }
  return false;
}
