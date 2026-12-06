import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { STATE_CODES, addressesFrom, censusAddresses, placeFromZip, townOnly, townsFrom, withNumber, zipsFrom } from "@/lib/places";

const UA = "ApplyNow (job search assistant)";

/**
 * The towns a few typed letters could be. Asked of Photon, the open map's
 * own search-as-you-type service; free, no key. Asked from the server so
 * that the letters a person types are not sent from their own browser.
 */
export const searchTowns = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { q: string }) => d)
  .handler(async ({ data }) => {
    const typed = String(data.q ?? "").slice(0, 80);
    const q = townOnly(typed);
    if (q.length < 3) return { towns: [] };
    // "Springfield, NJ" narrows to that state; the letters after the comma are not sent as part of the name.
    const after = (typed.split(",")[1] ?? "").trim().toLowerCase();
    const wantState = after.length === 2 ? after.toUpperCase() : STATE_CODES[after] ?? null;
    try {
      const url = new URL("https://photon.komoot.io/api/");
      url.searchParams.set("q", q);
      url.searchParams.set("limit", "20");
      url.searchParams.set("lang", "en");
      for (const kind of ["city", "town", "village", "hamlet", "borough"]) url.searchParams.append("osm_tag", `place:${kind}`);
      // Roughly the fifty states, to keep other countries' towns out of the first page.
      url.searchParams.set("bbox", "-179.9,17.5,-64.5,71.6");
      const res = await fetch(url.toString(), { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
      if (!res.ok) return { towns: [] };
      const towns = townsFrom(await res.json(), 20);
      return { towns: (wantState ? towns.filter((t) => t.state === wantState) : towns).slice(0, 7) };
    } catch {
      return { towns: [] };
    }
  });

/** A chosen town's postal codes. Free, no key. */
export const zipsFor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { city: string; state: string }) => d)
  .handler(async ({ data }) => {
    const city = String(data.city ?? "").trim().slice(0, 80);
    const state = String(data.state ?? "").trim().toLowerCase();
    if (!city || !/^[a-z]{2}$/.test(state)) return { zips: [] };
    try {
      const res = await fetch(`https://api.zippopotam.us/us/${state}/${encodeURIComponent(city.toLowerCase())}`, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
      if (!res.ok) return { zips: [] };
      return { zips: zipsFrom(await res.json()).slice(0, 40) };
    } catch {
      return { zips: [] };
    }
  });

/**
 * Street addresses for what the person typed (onboarding, "Where you live"; Tim, 5 Dec: "search the location and
 * fill the rest"). Asked of the same open map search as the towns, from the server, so the typing is not sent from
 * the person's browser; free, no key. U.S. addresses only.
 */
export const searchAddresses = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { q: string }) => d)
  .handler(async ({ data }) => {
    const q = String(data.q ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (q.length < 6 || !/\d/.test(q)) return { addresses: [] };
    // 6 Dec 2026 (a beta tester: "super slow and inaccurate, doesn't even show my address"): the open map holds few
    // house numbers in many U.S. towns. Asked at once, each within 4 seconds: the map's houses; the map's streets
    // with the number as typed; and the U.S. Census Bureau's own address search (free, no key). Houses first.
    const number = (q.match(/^\s*(\d+[a-z]?)\b/i) ?? [])[1] ?? "";
    const photon = async (text: string, layer: string) => {
      const url = new URL("https://photon.komoot.io/api/");
      url.searchParams.set("q", text);
      url.searchParams.set("limit", "10");
      url.searchParams.set("lang", "en");
      url.searchParams.set("layer", layer);
      url.searchParams.set("bbox", "-179.9,17.5,-64.5,71.6");
      const res = await fetch(url.toString(), { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(4000) });
      return res.ok ? res.json() : null;
    };
    const census = async () => {
      if (q.split(/[\s,]+/).filter(Boolean).length < 4) return null;
      const url = new URL("https://geocoding.geo.census.gov/geocoder/locations/onelineaddress");
      url.searchParams.set("address", q);
      url.searchParams.set("benchmark", "Public_AR_Current");
      url.searchParams.set("format", "json");
      const res = await fetch(url.toString(), { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(4000) });
      return res.ok ? res.json() : null;
    };
    const [houses, streets, official] = await Promise.allSettled([
      photon(q, "house"),
      number ? photon(q.replace(/^\s*\d+[a-z]?\s+/i, ""), "street") : Promise.resolve(null),
      census(),
    ]);
    const got = (r: PromiseSettledResult<unknown>) => (r.status === "fulfilled" ? r.value : null);
    const all = [
      ...addressesFrom(got(houses), 6),
      ...censusAddresses(got(official), 3),
      ...withNumber(addressesFrom(got(streets), 6), number),
    ];
    const seen = new Set<string>();
    const addresses = all.filter((a) => { const k = a.label.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 6);
    return { addresses };
  });

/** The town and state of a five-digit postal code. Free, no key. */
export const placeForZip = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { zip: string }) => d)
  .handler(async ({ data }) => {
    const zip = String(data.zip ?? "").trim();
    if (!/^\d{5}$/.test(zip)) return { place: null };
    try {
      const res = await fetch(`https://api.zippopotam.us/us/${zip}`, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(6000) });
      if (!res.ok) return { place: null };
      return { place: placeFromZip(await res.json()) };
    } catch {
      return { place: null };
    }
  });
