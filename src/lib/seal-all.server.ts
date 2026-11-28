// ============================================================================
// seal-all.server.ts — every stored secret, for every person: counted,
// sealed, opened again or re-sealed (api/public/cron/seal). See sealed.ts.
// ============================================================================
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  isSealed,
  open,
  ROW_KEY,
  seal,
  SEALED_COLUMNS,
  sealKeys,
  type SealKey,
} from "@/lib/sealed";

export type SealMode = "report" | "seal" | "unseal" | "reseal";
type Tally = {
  empty: number;
  plain: number;
  current: number;
  previous: number;
  unknown: number;
  written: number;
  failed: number;
};

/** Which key a stored value is sealed with: "current", "previous", "unknown", or "plain"/"empty". */
export function standing(v: unknown, keys: SealKey[]): keyof Tally {
  if (v == null || v === "") return "empty";
  if (!isSealed(v)) return "plain";
  const id = String(v).split(":")[2];
  if (keys[0] && id === keys[0].id) return "current";
  if (keys[1] && id === keys[1].id) return "previous";
  return "unknown";
}

/** The value a mode would store in place of `v`, or undefined to leave it. Proven to round-trip first. */
export async function nextValue(
  v: string | null | undefined,
  where: string,
  mode: SealMode,
  keys: SealKey[],
) {
  if (mode === "report" || v == null || v === "") return undefined;
  if (mode === "seal" && !isSealed(v)) {
    const s = await seal(v, where, keys);
    if (!isSealed(s) || (await open(s, where, keys)) !== v) throw new Error("did not round-trip");
    return s;
  }
  if (mode === "unseal" && isSealed(v)) return await open(v, where, keys);
  if (mode === "reseal" && isSealed(v) && standing(v, keys) !== "current") {
    const plain = await open(v, where, keys);
    const s = await seal(plain, where, keys);
    if ((await open(s, where, keys)) !== plain) throw new Error("did not round-trip");
    return s;
  }
  return undefined;
}

export async function runSeal(admin: any, mode: SealMode) {
  const keys = await sealKeys();
  if (mode !== "report" && !keys.length)
    return { ok: false, mode, error: "SEAL_KEY is not set on the panel's server" };
  if (mode === "reseal" && keys.length < 2)
    return { ok: false, mode, error: "reseal needs SEAL_KEY and SEAL_KEY_PREVIOUS" };
  const columns: Record<string, Tally> = {};
  for (const [table, cols] of Object.entries(SEALED_COLUMNS)) {
    const key = ROW_KEY[table] ?? "user_id";
    // In pages: thirty people's portal sign-ins can pass a thousand rows.
    const rows: any[] = [];
    let error: any = null;
    for (let from = 0; from < 100_000; from += 1000) {
      const page = await admin
        .from(table)
        .select([...new Set([key, "user_id", ...cols])].join(","))
        .range(from, from + 999);
      if (page.error) {
        error = page.error;
        break;
      }
      rows.push(...(page.data ?? []));
      if ((page.data ?? []).length < 1000) break;
    }
    if (error) {
      columns[`${table}`] = {
        empty: 0,
        plain: 0,
        current: 0,
        previous: 0,
        unknown: 0,
        written: 0,
        failed: -1,
      };
      continue;
    }
    for (const col of cols)
      columns[`${table}.${col}`] = {
        empty: 0,
        plain: 0,
        current: 0,
        previous: 0,
        unknown: 0,
        written: 0,
        failed: 0,
      };
    for (const row of rows) {
      const patch: Record<string, string> = {};
      const before: Record<string, unknown> = {};
      for (const col of cols) {
        const where = `${table}.${col}`;
        const t = columns[where]!;
        t[standing(row[col], keys)]++;
        try {
          const next = await nextValue(row[col], where, mode, keys);
          if (next !== undefined) {
            patch[col] = next;
            before[col] = row[col];
          }
        } catch {
          t.failed++;
        }
      }
      if (!Object.keys(patch).length) continue;
      const { error: wrote } = await admin.from(table).update(patch).eq(key, row[key]);
      if (wrote) {
        for (const col of Object.keys(patch)) columns[`${table}.${col}`]!.failed++;
        continue;
      }
      // Read back and open: anything that does not come back as it should is
      // put back as it was.
      const { data: back } = await admin
        .from(table)
        .select(Object.keys(patch).join(","))
        .eq(key, row[key])
        .maybeSingle();
      const restore: Record<string, unknown> = {};
      for (const col of Object.keys(patch)) {
        const where = `${table}.${col}`;
        let good = false;
        try {
          const want = isSealed(before[col])
            ? await open(before[col] as string, where, keys)
            : before[col];
          good = (await open(back?.[col], where, keys)) === want;
        } catch {
          good = false;
        }
        if (good) columns[where]!.written++;
        else {
          restore[col] = before[col];
          columns[where]!.failed++;
        }
      }
      if (Object.keys(restore).length) await admin.from(table).update(restore).eq(key, row[key]);
    }
  }
  const failed = Object.values(columns).reduce((a, t) => a + Math.max(0, t.failed), 0);
  return {
    ok: failed === 0,
    mode,
    key: keys[0]?.id ?? null,
    previous: keys[1]?.id ?? null,
    columns,
  };
}
