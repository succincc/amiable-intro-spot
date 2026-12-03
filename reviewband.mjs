// reviewband.mjs: whose held band is sent without a yes (asr/life, 2 Dec 2026).
//
// Postings scored into the middle band are held for the person's yes (status "review"). The owner's
// standing order sends the owner's unasked; that is the owner's alone today, read from the
// environment in the owner's round (apply.mjs, SEND_REVIEW). Here it is each person's own choice,
// stored on their own row (search_config.send_review, migration 20261211100000), and the same for a
// member as for the owner:
//
//   stored true   -> sent unasked, whoever the person is
//   stored false  -> held, whoever the person is (the owner can switch theirs off)
//   never chosen  -> as before: the owner's standing order stands, a member's band stays held
//
// SEND_REVIEW=false in the environment still holds everybody's (the operator's stop). Nothing here
// changes a bar, a score or a limit, and a database without the column behaves exactly as before.
// Pure but for one read of the person's own row.
//
// STATE: built and tested; NOT in effect. The applier's one condition still reads ownerRound()
// alone; the hunk that asks here instead is in docs/completion/asr-life.md (the applier is another
// agent's file, and offering members the switch is a decision recorded as the owner's).

/** The decision, from what is stored and whose round it is. */
export function sendsReviewBand({ stored, owner, env = process.env } = {}) {
  if (env.SEND_REVIEW === "false") return { send: false, why: "held for everybody by the operator (SEND_REVIEW=false)" };
  if (stored === true) return { send: true, why: "this person's own choice" };
  if (stored === false) return { send: false, why: "this person's own choice" };
  return owner
    ? { send: true, why: "the owner's standing order (never chosen in the panel)" }
    : { send: false, why: "never chosen: held for this person's yes" };
}

/**
 * The person's stored choice: true, false, or undefined where they never chose, the column is not
 * there yet, or the row could not be read (each of which is "as before"). `db` is the round's own
 * reader, already scoped to the person the round is for.
 */
export async function storedReviewChoice(db) {
  try {
    const [row] = (await db("search_config?id=eq.1&select=send_review")) ?? [];
    return row?.send_review === true ? true : row?.send_review === false ? false : undefined;
  } catch {
    return undefined;
  }
}
