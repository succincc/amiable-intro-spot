/**
 * labeltail.mjs: a question as the form asks it, without the control's own machine names after it.
 *
 * The applier reads a field's label as everything that names it (apply.mjs readLabel): the label's words, then
 * the control's name and id. A list asking "Have you previously been employed or contracted by X, or any of its
 * affiliates?" whose control is named "prior" is read as "...affiliates? prior prior", and its stop note carries
 * the same. Readers that take anything after the question mark for a follow-up instruction (priorfamily.mjs)
 * then leave the question to the person although the record settles it: the posting is released by the pass on
 * the clean wording and parked again by the applier on the form (e2e 46764767219; the realistic form fixture).
 *
 * withoutMachineTail removes that tail only where it cannot be words meant for a person: at most six tokens
 * after the last question mark, each one a machine name (an underscore, a digit, a bracket, a dot or a hyphen in
 * it, or camelCase) or a token said twice (a name and an id that are the same word). Anything else after the
 * question ("If yes, please explain") stays, and is read as before. Pure.
 */
const MACHINE = /[_\d[\].-]|[a-z][A-Z]/;

export function withoutMachineTail(label) {
  const raw = String(label ?? "");
  const at = raw.lastIndexOf("?");
  if (at < 0) return raw;
  const tail = raw.slice(at + 1).trim();
  if (!tail) return raw;
  const tokens = tail.split(/\s+/);
  if (tokens.length > 6) return raw;
  const count = (t) => tokens.filter((x) => x.toLowerCase() === t.toLowerCase()).length;
  if (!tokens.every((t) => /^[\w[\].-]+$/.test(t) && (MACHINE.test(t) || count(t) >= 2))) return raw;
  return raw.slice(0, at + 1);
}
