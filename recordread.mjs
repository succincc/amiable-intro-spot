/**
 * recordread.mjs: a read of the person's record that fails is a failure, never an empty record (owner, 3 Dec 2026).
 *
 * The round and the pass answer from what the person saved: the review's marks (their confirmed facts and
 * statements), their answers, their roles. Each was read with "on an error, carry on with nothing":
 *
 *   review_marks unreadable   -> "nothing is held": every default fact nobody confirmed was answered as though confirmed
 *   the gate's probe failing   -> the same, on one refused request
 *   answers / roles unreadable -> an empty record: the person asked again what they had answered, and prior employment
 *                                 deduced from a work history that was not read
 *
 * An answer the person saved was then "missing", and a question was set out as theirs to answer. Here:
 *   notThere(e)     the relation, column or function is not in this database yet (a migration not applied): the
 *                   one case that IS "nothing there", as before
 *   mustRead(read)  the rows, tried twice: { rows } | { rows: null, missing: true } | { rows: null, failed: true, why }
 *   RecordReadError what the pass throws, naming what could not be read (never its contents)
 *   readFailedLine  the one line a round or a pass prints: what failed, that nothing was applied or released, and that
 *                   nothing was set out as the person's
 * Pure apart from the read it is given.
 */
export const notThere = (e) => /PGRST20[245]|42P01|42703|42883|DB 404\b|does not exist|schema cache|Could not find the/i.test(String(e?.message ?? e ?? ""));

export class RecordReadError extends Error {
  constructor(what, why = "") {
    super(`the person's record could not be read (${[].concat(what).join(", ")})`);
    this.name = "RecordReadError";
    this.what = [].concat(what);
    this.why = String(why ?? "").replace(/\s+/g, " ").slice(0, 80);
  }
}

/** One read the engine cannot do without, tried `tries` times. Never throws. */
export async function mustRead(read, { tries = 2, wait = 300 } = {}) {
  let why = "";
  for (let i = 0; i < tries; i++) {
    try {
      const rows = await read();
      return { rows: rows ?? [], failed: false, missing: false };
    } catch (e) {
      if (notThere(e)) return { rows: null, failed: false, missing: true };
      why = String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 80);
      if (i + 1 < tries && wait) await new Promise((r) => setTimeout(r, wait));
    }
  }
  return { rows: null, failed: true, missing: false, why };
}

/** The line a round prints when it stops on a failed read (names of what failed only). */
export const readFailedLine = (what, did = "nothing is applied this round") =>
  `record read failed: ${[].concat(what).join(", ")} could not be read; ${did}, and nothing is set out as the person's to answer (an internal error, tried again next time).`;
