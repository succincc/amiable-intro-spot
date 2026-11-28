// Passwords for portal accounts: the usual rules, within what a portal says
// it takes. Pure; apply.mjs tells the log nets each one it makes.
import crypto from "node:crypto";

/** Whether a password meets the usual rules, within a portal's length and symbols. */
export function passwordFits(pw, max = 64, symbols = null) {
  const s = String(pw ?? "");
  if (s.length < 16 || s.length > max) return false;
  if (!(/[a-z]/.test(s) && /[A-Z]/.test(s) && /\d/.test(s) && /[^A-Za-z0-9]/.test(s))) return false;
  return symbols ? [...s.replace(/[A-Za-z0-9]/g, "")].every((c) => symbols.includes(c)) : true;
}

export function makePassword(length = 20, symbol = "!@#$%^&*") {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digit = "23456789";
  const all = upper + lower + digit + symbol;
  const pick = (set) => set[crypto.randomInt(set.length)];
  // One of each class first, because portals reject anything missing one.
  const chars = [pick(upper), pick(lower), pick(digit), pick(symbol)];
  while (chars.length < length) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
