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

/**
 * The line of a dialling-code list that is the country itself (Linda's and Tim's Workday applications, 5 Dec 2026:
 * 46 refused "Enter a phone number in the valid format: The number is not valid for this region"). Workday's list is
 * every country, alphabetical, and its search answers "American Samoa (+1)" before "United States of America (+1)";
 * taking the first line, or the first that mentions America, chose another country. Only the line that is the country
 * by its own name (with or without its dialling code) is taken; none is better than another country. Pure.
 */
export function dialCountryIndex(lines, country = "United States of America") {
  const norm = (s) => String(s ?? "").toLowerCase().replace(/\(\s*\+?\d[\d\s-]*\)/g, " ").replace(/[^a-z]+/g, " ").trim();
  const want = norm(country);
  const us = /^(us|usa|u s a|united states|united states of america)$/.test(want);
  const names = us ? ["united states of america", "united states", "usa"] : [want];
  const texts = (lines ?? []).map((l) => norm(typeof l === "string" ? l : l?.text));
  for (const n of names) {
    const i = texts.indexOf(n);
    if (i >= 0) return i;
  }
  return -1;
}
