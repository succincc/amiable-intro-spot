// The US states a posting's location names, however an employer writes it.
//
// The same-state rule read a state only as ", NJ" or a state's full name,
// and set aside as "no state given" what was written "US-NJ-Florham Park",
// "NJ - Florham Park", "Edison NJ Distribution Center", "Florham Park, N.J." or
// "Central New Jersey". Those name their state; this reads it. It never
// supplies one that is not written: a town alone stays without a state.
//
// The same reading as geo.mjs, which places the towns on the runner.

const NAMES: Record<string, string> = {
  alabama: "AL",
  alaska: "AK",
  arizona: "AZ",
  arkansas: "AR",
  california: "CA",
  colorado: "CO",
  connecticut: "CT",
  delaware: "DE",
  florida: "FL",
  georgia: "GA",
  hawaii: "HI",
  idaho: "ID",
  illinois: "IL",
  indiana: "IN",
  iowa: "IA",
  kansas: "KS",
  kentucky: "KY",
  louisiana: "LA",
  maine: "ME",
  maryland: "MD",
  massachusetts: "MA",
  michigan: "MI",
  minnesota: "MN",
  mississippi: "MS",
  missouri: "MO",
  montana: "MT",
  nebraska: "NE",
  nevada: "NV",
  "new hampshire": "NH",
  "new jersey": "NJ",
  "new mexico": "NM",
  "new york": "NY",
  "north carolina": "NC",
  "north dakota": "ND",
  ohio: "OH",
  oklahoma: "OK",
  oregon: "OR",
  pennsylvania: "PA",
  "rhode island": "RI",
  "south carolina": "SC",
  "south dakota": "SD",
  tennessee: "TN",
  texas: "TX",
  utah: "UT",
  vermont: "VT",
  virginia: "VA",
  washington: "WA",
  "west virginia": "WV",
  wisconsin: "WI",
  wyoming: "WY",
  "district of columbia": "DC",
  "puerto rico": "PR",
};
const CODES = new Set(Object.values(NAMES));
const REGIONS: Record<string, string> = {
  "north jersey": "NJ",
  "south jersey": "NJ",
  "central jersey": "NJ",
  "jersey shore": "NJ",
  "long island": "NY",
  "hudson valley": "NY",
  "lehigh valley": "PA",
};

/**
 * Every state the location writes, in the order written. Two-letter codes
 * count only in capitals and standing apart ("NJ" in "US-NJ-Florham Park", not
 * "in" in "Brookline"); "Washington" alone is a state only where nothing
 * makes it the town ("Washington, DC" is DC).
 */
export function statesWritten(raw: string | null | undefined): string[] {
  const s = String(raw ?? "");
  if (!s.trim()) return [];
  const found: Array<[number, string]> = [];
  for (const m of s.matchAll(/(?:^|[^A-Za-z])([A-Z]{2})(?=$|[^A-Za-z])/g)) {
    const code = m[1] ?? "";
    if (!CODES.has(code)) continue;
    const at = m.index! + m[0].length - 2;
    // "OR"/"IN"/"ME" are words as well as states: only beside a separator or the end.
    if (["OR", "IN", "ME", "OK", "HI"].includes(code)) {
      const before = /(^|[,\-:(/|;]\s*)$/.test(s.slice(0, at));
      const after = /^\s*($|[,\-:)/|;]|\d{5})/.test(s.slice(at + 2));
      if (!before && !after) continue;
    }
    found.push([at, code]);
  }
  for (const m of s.matchAll(/\b([A-Z])\.\s?([A-Z])\./g)) {
    const code = `${m[1] ?? ""}${m[2] ?? ""}`;
    if (CODES.has(code) && code !== "US") found.push([m.index!, code]);
  }
  const lower = s.toLowerCase();
  for (const [name, code] of Object.entries(NAMES)) {
    const re = new RegExp(`\\b${name}\\b`, "g");
    for (const m of lower.matchAll(re)) {
      // "Washington, DC" and "New York, NY": a town named as a state, with its state after it.
      const after = s.slice(m.index! + name.length);
      if (/^\s*,?\s*(DC|D\.C\.)\b/.test(after) && code === "WA") continue;
      // "Virginia" inside "West Virginia" is not a second state.
      if (code === "VA" && /\bwest\s+$/.test(lower.slice(0, m.index!))) continue;
      found.push([m.index!, code]);
    }
  }
  for (const [name, code] of Object.entries(REGIONS))
    if (lower.includes(name)) found.push([lower.indexOf(name), code]);
  return [...new Set(found.sort((a, b) => a[0] - b[0]).map(([, c]) => c))];
}

/** A location that names no place: a count of places, or a country. Its places are on the posting. */
export function countOnly(raw: string | null | undefined): boolean {
  return /^\s*(?:multiple|various|several|\d+)\s+locations?\s*$/i.test(String(raw ?? ""));
}

/**
 * Every place a posting names, as one location: its own field first, then
 * the rest of its list, each once. A posting open in an office near home
 * and three far away was read as the first one only and set aside as far.
 */
type PlaceLike = {
  location?: string;
  address?: { postalAddress?: { addressLocality?: string; addressRegion?: string } };
};

export function placesOf(first: unknown, more: unknown): string | undefined {
  const out: string[] = [];
  for (const x of [first, ...(Array.isArray(more) ? more : [])]) {
    const p = (typeof x === "object" && x ? x : {}) as PlaceLike;
    const at = p.address?.postalAddress;
    const t = String(
      typeof x === "string"
        ? x
        : (p.location ?? [at?.addressLocality, at?.addressRegion].filter(Boolean).join(", ")),
    )
      .replace(/\s+/g, " ")
      .trim();
    if (t && !out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t);
  }
  return out.length ? out.slice(0, 8).join("; ") : undefined;
}
