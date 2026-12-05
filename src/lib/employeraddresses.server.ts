/* eslint-disable @typescript-eslint/no-explicit-any */
// The person's previous employers' street addresses (employerhistory.mjs,
// migration 20261203110000_employer_addresses.sql): what the review shows and
// what the person's answer saves.
//
// Some applications (Paylocity first) ask each previous employer's street
// address. The engine stores, per employer and town of the person's own
// history, either an address it settled from the person's own town
// ("resolved") or a question for the person ("asked", with the employer's
// published locations offered). Here the person answers once:
//   - chooses one of the offered locations   -> confirmed (source kept)
//   - types the address themselves           -> confirmed (source "person")
//   - says not to give one                   -> declined (never typed)
//   - corrects a resolved one                -> confirmed with what they typed
// Only confirmed and resolved rows are ever typed into a form.
//
// Read and written with the person's own session only (own rows). Before the
// migration is applied the table is not there: the list is empty and saving
// says so, and the engine leaves every such address to the person.

export type EmployerAddressOption = {
  id: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  source: string;
};
export type EmployerAddressItem = {
  id: string;
  employer: string;
  role_title: string | null;
  role_city: string | null;
  role_state: string | null;
  status: "asked" | "resolved" | "confirmed" | "declined";
  reason: string | null;
  options: EmployerAddressOption[];
  current: {
    street: string;
    street2: string | null;
    city: string;
    state: string;
    zip: string | null;
    source: string | null;
  } | null;
};
export type EmployerAddresses = {
  available: boolean;
  items: EmployerAddressItem[];
  waiting: number;
};

export const STATES = new Set(
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR".split(
    " ",
  ),
);

const missingTable = (e: any) =>
  /does not exist|schema cache|PGRST20[05]|42P01/i.test(String(e?.message ?? e?.code ?? ""));

const clean = (s: unknown, max: number) =>
  String(s ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/** An address the person typed, checked for its shape; an error message where it is not a full US street address. */
export function checkAddress(a: any):
  | {
      ok: true;
      value: {
        street: string;
        street2: string | null;
        city: string;
        region: string;
        postal_code: string;
      };
    }
  | { ok: false; error: string } {
  const street = clean(a?.street, 120);
  const street2 = clean(a?.street2, 60) || null;
  const city = clean(a?.city, 60);
  const region = clean(a?.state, 30).toUpperCase();
  const postal_code = clean(a?.zip, 10);
  if (!/^\d+[A-Za-z]?(?:-\d+)?\s+\S+/.test(street))
    return {
      ok: false,
      error: "The street should start with the building number, e.g. 200 Main St.",
    };
  if (/\bp\.?\s*o\.?\s*box\b/i.test(street))
    return { ok: false, error: "A PO box is not a workplace address." };
  if (!city) return { ok: false, error: "The town or city is needed." };
  if (!STATES.has(region))
    return { ok: false, error: "The state should be its two-letter code, e.g. NJ." };
  if (!/^\d{5}(-\d{4})?$/.test(postal_code))
    return { ok: false, error: "The ZIP code should be 5 digits." };
  return { ok: true, value: { street, street2, city, region, postal_code } };
}

const flat = (s: unknown) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** An employer's name as the engine keys it (employerhistory.mjs employerKey): "The Acme Co., Inc." -> "acme". */
export function employerKey(name: unknown): string {
  return String(name ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[’']/g, "")
    .replace(
      /\b(inc|incorporated|llc|l\.l\.c|llp|lp|ltd|limited|corp|corporation|co|company|plc|pc|pllc|the|holdings?|group)\b\.?/gi,
      " ",
    )
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 120);
}

/**
 * Whether words can be an employer at all (employerhistory.mjs plausibleEmployer): not empty, not a placeholder
 * ("(employer not read)"), not a bullet, not the end of a sentence ("operational efficiency."), not a sentence
 * carried over (lowercase first, more than three words). A resume read badly once put such words in the experience
 * bank, and the person was asked to type an address for each.
 */
export function plausibleEmployer(name: unknown): boolean {
  const s = clean(name, 200);
  if (!s || !employerKey(s)) return false;
  if (/^\(.*\)$/.test(s) || /\bnot read\b/i.test(s)) return false;
  if (/^[-•*·▪●◦–—]/.test(s)) return false;
  if (
    /[.!?;:,]$/.test(s) &&
    !/\b(inc|co|corp|ltd|llc|plc|lp|llp|pc|pa|pllc|jr|sr|st|bros|dept|assn|intl|u\.s|n\.a|l\.l\.c|p\.c|p\.a)\.$/i.test(
      s,
    )
  )
    return false;
  const words = s.split(" ");
  if (/^[a-z]/.test(s) && !/^[a-z]+[A-Z]/.test(s) && words.length > 3) return false;
  return words.length <= 10;
}

/** The town of a role's location as the person gave it ("Edison, NJ", "200 Main St, Edison, NJ 08817"), flattened; "" for none or remote. */
const townOf = (location: unknown) => {
  const s = clean(location, 160);
  if (!s || /\bremote\b/i.test(s)) return "";
  const parts = s.split(",").map((x) => x.trim());
  return parts.length >= 2 ? flat(parts[parts.length - 2]) : "";
};

/**
 * Whether a stored row is still the person's to see. Never one for words that cannot be an employer. Where the
 * experience bank holds roles, a question ("asked") only while a role of theirs still names that employer in that
 * town: an employer since corrected, or a role whose town has been read since it was asked "no town on the person's
 * history", is researched again by the engine (employerhistory.mjs storedRowFor) and the old question is not put.
 */
export function stillShown(
  row: any,
  bank: Array<{ company?: unknown; location?: unknown }> | null,
): boolean {
  if (!plausibleEmployer(row?.employer)) return false;
  if (row?.status !== "asked" || !bank?.length) return true;
  const key = row.employer_key ? String(row.employer_key) : employerKey(row.employer);
  const roles = bank.filter((r) => plausibleEmployer(r.company) && employerKey(r.company) === key);
  return roles.some((r) => townOf(r.location) === flat(row.role_city));
}

const asItem = (r: any): EmployerAddressItem => ({
  id: String(r.id),
  employer: String(r.employer ?? ""),
  role_title: r.role_title ?? null,
  role_city: r.role_city ?? null,
  role_state: r.role_state ?? null,
  status: r.status,
  reason: r.reason ?? null,
  options: Array.isArray(r.options)
    ? r.options.slice(0, 12).map((o: any) => ({
        id: String(o?.id ?? ""),
        street: String(o?.street ?? ""),
        city: String(o?.city ?? ""),
        state: String(o?.state ?? ""),
        zip: String(o?.zip ?? ""),
        source: String(o?.source ?? ""),
      }))
    : [],
  current:
    r.street && r.city && r.region
      ? {
          street: r.street,
          street2: r.street2 ?? null,
          city: r.city,
          state: r.region,
          zip: r.postal_code ?? null,
          source: r.source ?? null,
        }
      : null,
});

/** The person's previous employers' addresses: the ones waiting for them first. */
export async function readEmployerAddresses(supabase: any): Promise<EmployerAddresses> {
  const { data, error } = await supabase
    .from("employer_addresses")
    .select(
      "id,employer_key,employer,role_title,role_city,role_state,status,reason,options,street,street2,city,region,postal_code,source,updated_at",
    )
    .order("updated_at", { ascending: false })
    .limit(200);
  if (error) {
    if (missingTable(error)) return { available: false, items: [], waiting: 0 };
    throw new Error("The employer addresses could not be read.");
  }
  // The person's roles as they stand now (the experience bank), so a question about an employer or a town since
  // corrected is not put; where they cannot be read, every row with an employer's name is shown as before.
  const roles = await supabase
    .from("experience")
    .select("company,location")
    .limit(200)
    .then(
      (r: any) => (r?.error ? null : (r?.data ?? null)),
      () => null,
    );
  const rank = { asked: 0, resolved: 1, confirmed: 2, declined: 3 } as Record<string, number>;
  const items = (data ?? [])
    .filter((r: any) => stillShown(r, roles))
    .map(asItem)
    .sort(
      (a: EmployerAddressItem, b: EmployerAddressItem) =>
        (rank[a.status] ?? 9) - (rank[b.status] ?? 9),
    );
  return {
    available: true,
    items,
    waiting: items.filter((i: EmployerAddressItem) => i.status === "asked").length,
  };
}

export type AnswerInput =
  | { id: string; choose: string }
  | {
      id: string;
      own: { street: string; street2?: string | null; city: string; state: string; zip: string };
    }
  | { id: string; decline: true };

/** The person's answer to one item: an offered location chosen, their own address typed, or none given. */
export async function answerEmployerAddress(
  supabase: any,
  input: AnswerInput,
): Promise<{ ok: boolean; error?: string }> {
  const id = clean((input as any)?.id, 40);
  if (!id) return { ok: false, error: "Which employer is this for?" };
  const { data: row, error } = await supabase
    .from("employer_addresses")
    .select("id,status,options")
    .eq("id", /^\d+$/.test(id) ? Number(id) : id)
    .maybeSingle();
  if (error)
    return {
      ok: false,
      error: missingTable(error)
        ? "Saving employer addresses is not switched on yet."
        : "The address could not be read.",
    };
  if (!row) return { ok: false, error: "That employer is no longer on your list." };
  let patch: Record<string, unknown>;
  if ("decline" in input && input.decline === true) {
    patch = {
      status: "declined",
      street: null,
      street2: null,
      city: null,
      region: null,
      postal_code: null,
      source: null,
    };
  } else if ("choose" in input) {
    const o = (Array.isArray(row.options) ? row.options : []).find(
      (x: any) => String(x?.id) === String(input.choose),
    );
    if (!o) return { ok: false, error: "That location is not one of those offered." };
    const checked = checkAddress(o);
    if (!checked.ok) return { ok: false, error: checked.error };
    patch = {
      status: "confirmed",
      ...checked.value,
      source: ["employer_site", "business_record"].includes(o.source) ? o.source : "person",
    };
  } else if ("own" in input) {
    const checked = checkAddress(input.own);
    if (!checked.ok) return { ok: false, error: checked.error };
    patch = { status: "confirmed", ...checked.value, source: "person" };
  } else {
    return { ok: false, error: "Nothing was chosen." };
  }
  const now = new Date().toISOString();
  const { error: upErr } = await supabase
    .from("employer_addresses")
    .update({
      ...patch,
      confirmed_at: patch["status"] === "confirmed" ? now : null,
      updated_at: now,
    })
    .eq("id", row.id);
  return upErr ? { ok: false, error: "The address could not be saved." } : { ok: true };
}
