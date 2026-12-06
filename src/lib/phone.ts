// ============================================================================
// phone.ts: whether a phone number on file is one a U.S. employer's form takes.
// One beta tester's every Workday application stopped on "Enter a phone number
// in the valid format: The number is not valid for this region" (6 Dec 2026):
// the number on file had an area code and exchange starting with 0 or 1, which
// no U.S. number has. The engine's own reading is apply.mjs nanpShape; this is
// the panel's, so onboarding and Profile say so when the number is typed.
// ============================================================================

/**
 * What is wrong with a U.S. phone number, in plain words, or null when it is a
 * dialable U.S. number (ten digits, or eleven starting with 1; the area code and
 * the exchange each start 2-9; the area code is not N11; not a 555-01xx
 * fiction). Empty is null here: whether one is required is asked elsewhere.
 * A number written with another country's code (+44 ...) is not judged. Pure.
 */
export function phoneProblem(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  if (/^\+(?!1\b|1\s|1-|1\(|1\d)/.test(s)) return null;
  const d = s.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (d.length !== 10) return "Enter your 10-digit U.S. phone number, area code first.";
  if (!/^[2-9]/.test(d)) return "That area code isn't a real U.S. one (area codes never start with 0 or 1). Check the number.";
  if (/^[2-9]11/.test(d)) return "That area code isn't a real U.S. one (it can't be 211, 311 ... 911). Check the number.";
  if (!/^[2-9]/.test(d.slice(3))) return "That number isn't a real U.S. one (the 3 digits after the area code never start with 0 or 1). Check the number.";
  if (d.slice(3, 6) === "555" && /^01/.test(d.slice(6))) return "555-01xx numbers are reserved for films and examples. Enter your own number.";
  return null;
}
