// phone.mjs: the number a form's phone box is given (apply.mjs fieldValue).
//
// Linda's applications on Workday stopped at "Enter a phone number in the valid format: The number is not valid for
// this region" (5 Dec 2026): the form chooses the country's dialling code in its own box (United States of America,
// +1) and then reads the number box as the national number, so a number kept with its country code ("+1 732 …",
// "1-732-…") reads as eleven digits and is refused. A North American number with its country code is given as its
// ten national digits; anything else exactly as the person wrote it (a number of ten digits keeps its own punctuation).
// Pure.

/** The ten national digits of a North American number written with its country code (+1 or 1), else the number as written. */
export function nationalPhone(value) {
  const raw = String(value ?? "").trim();
  const bare = raw.replace(/[\s().\-]/g, "");
  const m = /^(?:\+1|1)(\d{10})$/.exec(bare);
  return m ? m[1] : raw;
}
