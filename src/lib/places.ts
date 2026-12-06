// ============================================================================
// places.ts — a town typed, a town chosen.
//
// The profile's town, state and postal code are typed onto every application,
// so a slip in one of them is a slip on all of them. Typing a few letters of
// the town offers the towns it could be; choosing one fills in the town as
// forms write it, its state, and its postal code where the town has only one.
// A town with several is offered its own list rather than a guess.
//
// This is the part with no network in it: reading what the two public
// services answer. Pure, so each part has a test.
// ============================================================================

export const STATE_CODES: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE",
  "district of columbia": "DC", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA",
  kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN",
  mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ",
  "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR",
  pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT",
  vermont: "VT", virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY", "puerto rico": "PR",
};

export type Town = { city: string; state: string; county: string | null; label: string };

/** "Hazlet, NJ" typed into the town box is the town "Hazlet"; the state is not part of its name. */
export function townOnly(typed: string): string {
  return String(typed ?? "").split(",")[0]!.replace(/\s+/g, " ").trim();
}

/** The towns in a place search's answer: United States only, one line per town and state. */
export function townsFrom(geojson: unknown, max = 7): Town[] {
  const features = (geojson as { features?: Array<{ properties?: Record<string, unknown> }> } | null)?.features ?? [];
  const out: Town[] = [];
  const seen = new Set<string>();
  for (const f of features) {
    const p = f?.properties ?? {};
    if (String(p["countrycode"] ?? "").toUpperCase() !== "US") continue;
    if (!/^(city|town|village|hamlet|borough|suburb|municipality|locality)$/.test(String(p["osm_value"] ?? p["type"] ?? ""))) continue;
    const city = String(p["name"] ?? "").trim();
    const state = STATE_CODES[String(p["state"] ?? "").trim().toLowerCase()];
    if (!city || !state) continue;
    const key = `${city.toLowerCase()}|${state}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const county = String(p["county"] ?? "").trim() || null;
    out.push({ city, state, county, label: `${city}, ${state}${county ? ` (${county})` : ""}` });
    if (out.length >= max) break;
  }
  return out;
}

/** A town's postal codes, as the postal lookup answers them: five digits each, in order, no repeats. */
export function zipsFrom(answer: unknown): string[] {
  const places = (answer as { places?: Array<Record<string, unknown>> } | null)?.places ?? [];
  const zips = places.map((p) => String(p["post code"] ?? "").trim()).filter((z) => /^\d{5}$/.test(z));
  return [...new Set(zips)].sort();
}

/** A U.S. street address as the open map's search answers it. */
export type Address = { street: string; city: string; state: string; zip: string; country: "United States"; label: string };

/**
 * Street addresses from Photon's answer (the open map's search): house number and street, the town, the state as its
 * code, the postal code. Only U.S. addresses with a street and a town; no repeats. Pure.
 */
export function addressesFrom(geojson: unknown, max = 6): Address[] {
  const features = (geojson as { features?: Array<{ properties?: Record<string, unknown> }> } | null)?.features ?? [];
  const out: Address[] = [];
  const seen = new Set<string>();
  for (const f of features) {
    const p = f?.properties ?? {};
    if (String(p["countrycode"] ?? "").toUpperCase() !== "US") continue;
    const road = String(p["street"] ?? (p["osm_key"] === "highway" ? p["name"] : "") ?? "").trim();
    const number = String(p["housenumber"] ?? "").trim();
    const city = String(p["city"] ?? p["town"] ?? p["village"] ?? p["locality"] ?? p["district"] ?? "").trim();
    const state = STATE_CODES[String(p["state"] ?? "").trim().toLowerCase()] ?? "";
    const zip = (String(p["postcode"] ?? "").match(/\d{5}/) ?? [""])[0];
    if (!road || !city || !state) continue;
    const street = number ? `${number} ${road}` : road;
    const key = `${street}|${city}|${state}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ street, city, state, zip, country: "United States", label: `${street}, ${city}, ${state}${zip ? ` ${zip}` : ""}` });
    if (out.length >= max) break;
  }
  return out;
}

/** Streets found without a house number, given the number the person typed ("52" on "Langeveld Drive"). Pure. */
export function withNumber(streets: Address[], number: string): Address[] {
  if (!number) return [];
  return streets
    .filter((a) => !/^\d/.test(a.street))
    .map((a) => {
      const street = `${number} ${a.street}`;
      return { ...a, street, label: `${street}, ${a.city}, ${a.state}${a.zip ? ` ${a.zip}` : ""}` };
    });
}

const title = (s: string) => s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());

/** The U.S. Census Bureau's address matches ("52 X DR, TOWN, NJ, 07728") as addresses. Pure. */
export function censusAddresses(answer: unknown, max = 3): Address[] {
  const matches = (answer as { result?: { addressMatches?: Array<{ matchedAddress?: string }> } } | null)?.result?.addressMatches ?? [];
  const out: Address[] = [];
  for (const m of matches) {
    const parts = String(m?.matchedAddress ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    if (parts.length < 4) continue;
    const [street, city, state, zip] = [title(parts[0]!), title(parts[1]!), parts[2]!.toUpperCase(), (parts[3]!.match(/\d{5}/) ?? [""])[0]];
    if (!/^[A-Z]{2}$/.test(state)) continue;
    out.push({ street, city, state, zip, country: "United States", label: `${street}, ${city}, ${state}${zip ? ` ${zip}` : ""}` });
    if (out.length >= max) break;
  }
  return out;
}

/** A state as its two-letter code ("nj", "New Jersey", "N.J." to "NJ"); what is not a state, as typed. Pure. */
export function stateCode(typed: string): string {
  const t = String(typed ?? "").trim();
  const bare = t.replace(/\./g, "").toUpperCase();
  if (/^[A-Z]{2}$/.test(bare) && Object.values(STATE_CODES).includes(bare)) return bare;
  return STATE_CODES[t.toLowerCase()] ?? t;
}

/** The town and state of a five-digit postal code, as the postal lookup answers it, or null. Pure. */
export function placeFromZip(answer: unknown): { city: string; state: string } | null {
  const place = (answer as { places?: Array<Record<string, unknown>> } | null)?.places?.[0];
  const city = String(place?.["place name"] ?? "").trim();
  const state = String(place?.["state abbreviation"] ?? "").trim().toUpperCase();
  return city && /^[A-Z]{2}$/.test(state) ? { city, state } : null;
}
