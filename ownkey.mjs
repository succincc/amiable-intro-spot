// A person's own keys to the models, where they have saved any (keychain.mjs).
//
// Owner, 6 Dec 2026: the member's own keys first, every one of them, then the shared (communal) keys. Before, a saved
// key replaced the shared one for the whole round, so a member whose own key was spent had nothing left; now the
// shared keys stay where they are and the member's are asked before them (answers.mjs). The keys are never printed.

// Stored sealed where SEAL_KEY is set (sealed.mjs): opened here with the
// runner's copy of the key; one that cannot be opened counts as none saved.
import "./quiet.mjs";
import { openOrNull } from "./sealed.mjs";
import { memberKeysFrom, setMemberKeys, memberKeyCounts } from "./keychain.mjs";

/** Takes the script's own way of asking the database. Says only whether any key of the member's own was found. */
export async function useOwnKey(db) {
  const open = async (col) => {
    try {
      const rows = await db(`user_keys?select=${col}&limit=1`);
      return String((await openOrNull(rows?.[0]?.[col], `user_keys.${col}`)) ?? "").trim() || null;
    } catch {
      // A column newer than this database, or nothing saved.
      return null;
    }
  };
  const [gemini, groq, more] = await Promise.all([open("gemini_key"), open("groq_key"), open("more_keys")]);
  const n = setMemberKeys(memberKeysFrom({ gemini, groq, more }));
  if (n) console.log(`the member's own model keys, asked before the shared ones: ${Object.entries(memberKeyCounts()).map(([p, c]) => `${p} ${c.keys}`).join(", ")}`);
  return n > 0;
}
