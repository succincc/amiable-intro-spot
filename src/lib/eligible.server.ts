// ============================================================================
// eligible.server.ts — Eligible Roles with the person's own client: the
// catalog (made from their resume, kept with their approvals and exclusions,
// remade when the resume or the record it reads changes), their search mode,
// and the one write that reaches the engine: search_config.titles, set to
// effectiveTitles(mode, targeted, roles) (eligible.ts).
//
// The engine and the scorer read search_config.titles only, so an approved
// Eligible Role in Eligible or Both mode is searched, scored, tailored and
// applied to exactly like a title the person typed; in Targeted mode (the
// default, and every person without a member_setup row) nothing is written.
// Feature-detected: without migration 20261213140000 every function answers
// { ready: false } and changes nothing.
// ============================================================================

import {
  buildCatalog,
  effectiveTitles,
  fingerprint,
  manualRole,
  mergeCatalog,
  reconcileTargeted,
  SEARCH_MODES,
  setStatus,
  titleKey,
  type EligibleRole,
  type Level,
  type SearchMode,
  type Withheld,
} from "@/lib/eligible";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export type SetupRow = {
  search_mode?: string | null;
  targeted_titles?: string[] | null;
  written_titles?: string[] | null;
  roles?: EligibleRole[] | null;
  roles_fingerprint?: string | null;
  roles_generated_at?: string | null;
  updated_at?: string | null;
};

export type EligibleState = {
  ready: boolean;
  needsResume: boolean;
  mode: SearchMode;
  roles: EligibleRole[];
  withheld: Withheld[];
  level: Level | null;
  floor: "pay" | "seniority" | "none" | null;
  minPay: number | null;
  targeted: string[];
  effective: string[];
  regenerated: boolean;
  generatedAt: string | null;
};

const missingTable = (e: { code?: string; message?: string } | null | undefined) =>
  !!e &&
  (e.code === "42P01" || e.code === "PGRST205" || /member_setup/.test(String(e.message ?? "")));

export async function readSetup(
  db: Db,
): Promise<{ ready: boolean; row: SetupRow | null; missing?: boolean }> {
  const { data, error } = await db.from("member_setup").select("*").maybeSingle();
  if (error) return { ready: false, row: null, missing: missingTable(error) };
  return { ready: true, row: (data ?? null) as SetupRow | null };
}

async function readPerson(db: Db) {
  const { data: profile } = await db
    .from("profile")
    .select("resume_text,education_level,years_experience,salary_min,salary_expectation")
    .eq("id", 1)
    .maybeSingle();
  const { data: search } = await db
    .from("search_config")
    .select("titles,salary_floor,remote_only,employment_types")
    .eq("id", 1)
    .maybeSingle();
  return {
    resume: String(profile?.resume_text ?? ""),
    profile: (profile ?? {}) as Record<string, unknown>,
    search: (search ?? {}) as Record<string, unknown>,
    titles: ((search?.titles ?? []) as unknown[]).map((t) => String(t ?? "")).filter(Boolean),
  };
}

const modeOf = (v: unknown): SearchMode =>
  SEARCH_MODES.includes(v as SearchMode) ? (v as SearchMode) : "targeted";
const asRoles = (v: unknown): EligibleRole[] => (Array.isArray(v) ? (v as EligibleRole[]) : []);
const same = (a: string[], b: string[]) => a.length === b.length && a.every((t, i) => t === b[i]);

/** The person's own titles: search_config.titles in Targeted mode, else the kept ones with any added by hand since. */
export function targetedOf(row: SetupRow | null, current: string[]): string[] {
  return row?.written_titles
    ? reconcileTargeted(row.targeted_titles ?? [], row.written_titles, current, asRoles(row.roles))
    : current;
}

/**
 * Write the titles the mode asks for into search_config.titles (only when
 * they differ), and remember what was written. Targeted puts the person's own
 * titles back. Returns the saved row's title fields.
 */
async function syncTitles(
  db: Db,
  mode: SearchMode,
  row: SetupRow | null,
  roles: EligibleRole[],
  current: string[],
) {
  const targeted = targetedOf(row, current);
  const effective = effectiveTitles(mode, targeted, roles);
  if (!same(effective, current)) {
    const { error } = await db
      .from("search_config")
      .update({ titles: effective, updated_at: new Date().toISOString() })
      .eq("id", 1);
    if (error) throw new Error(error.message);
  }
  return { targeted, effective, written: mode === "targeted" ? null : effective };
}

/**
 * Save the person's row only if nobody changed it since it was read
 * (compare-and-set on updated_at; insert when there was none): false when
 * another save got there first, and the caller reads again and redoes its
 * change, so an approval made meanwhile is never overwritten.
 */
async function save(
  db: Db,
  fields: Record<string, unknown>,
  prev: SetupRow | null,
): Promise<boolean> {
  const stamp = new Date(
    Math.max(Date.now(), Date.parse(String(prev?.updated_at ?? "")) + 1 || 0),
  ).toISOString();
  if (!prev) {
    const { error } = await db.from("member_setup").insert({ ...fields, updated_at: stamp });
    if (error?.code === "23505") return false;
    if (error) throw new Error(error.message);
    return true;
  }
  let q = db.from("member_setup").update({ ...fields, updated_at: stamp });
  q = prev.updated_at ? q.eq("updated_at", prev.updated_at) : q.is("updated_at", null);
  const { data, error } = await q.select("user_id");
  if (error) throw new Error(error.message);
  return Array.isArray(data) && data.length > 0;
}

const CONFLICT = Symbol("conflict");

/** Run a read-change-save up to three times while another save keeps getting there first. */
async function retrying<T>(run: () => Promise<T | typeof CONFLICT>): Promise<T> {
  for (let i = 0; i < 3; i++) {
    const r = await run();
    if (r !== CONFLICT) return r as T;
  }
  throw new Error(
    "Your roles were changed somewhere else at the same moment; reload and try again.",
  );
}

function stateOf(
  mode: SearchMode,
  roles: EligibleRole[],
  extra: Partial<EligibleState> & { targeted: string[] },
): EligibleState {
  return {
    ready: true,
    needsResume: false,
    mode,
    roles,
    withheld: [],
    level: null,
    floor: null,
    minPay: null,
    effective: effectiveTitles(mode, extra.targeted, roles),
    regenerated: false,
    generatedAt: null,
    ...extra,
  };
}

const NOT_READY: EligibleState = {
  ready: false,
  needsResume: false,
  mode: "targeted",
  roles: [],
  withheld: [],
  level: null,
  floor: null,
  minPay: null,
  targeted: [],
  effective: [],
  regenerated: false,
  generatedAt: null,
};

/**
 * The person's Eligible Roles, remade first when the resume or the fields the
 * catalog reads changed since (their approvals, exclusions and own roles kept).
 * `force` remakes it whatever the fingerprint.
 */
export function getEligible(db: Db, { force = false } = {}): Promise<EligibleState> {
  return retrying(() => getEligibleOnce(db, force));
}

async function getEligibleOnce(db: Db, force: boolean): Promise<EligibleState | typeof CONFLICT> {
  const setup = await readSetup(db);
  if (!setup.ready) return NOT_READY;
  const person = await readPerson(db);
  const row = setup.row;
  const mode = modeOf(row?.search_mode);
  const targeted = targetedOf(row, person.titles);
  if (person.resume.trim().length < 200) {
    return { ...stateOf(mode, asRoles(row?.roles), { targeted }), needsResume: true };
  }
  const fp = fingerprint(person);
  const catalog = buildCatalog(person);
  const fresh = force || !row || row.roles_fingerprint !== fp;
  let roles = asRoles(row?.roles);
  let generatedAt = row?.roles_generated_at ?? null;
  if (fresh) {
    roles = mergeCatalog(roles, catalog.roles);
    generatedAt = new Date().toISOString();
    const fields: Record<string, unknown> = {
      roles,
      roles_fingerprint: fp,
      roles_generated_at: generatedAt,
    };
    // A remade catalog can drop an approved role (the resume no longer shows
    // it): in Eligible or Both mode the engine's list follows.
    if (mode !== "targeted") {
      const t = await syncTitles(db, mode, row, roles, person.titles);
      Object.assign(fields, { targeted_titles: t.targeted, written_titles: t.written });
    }
    if (!(await save(db, fields, row))) return CONFLICT;
  }
  return stateOf(mode, roles, {
    targeted,
    withheld: catalog.withheld,
    level: catalog.level,
    floor: catalog.floor,
    minPay: catalog.minPay,
    regenerated: fresh,
    generatedAt,
  });
}

/** The search mode: Targeted (default), Eligible or Both. Writes the engine's title list. */
export async function setMode(
  db: Db,
  mode: SearchMode,
): Promise<{ ok: boolean; message?: string; effective?: string[] }> {
  if (!SEARCH_MODES.includes(mode)) return { ok: false, message: "Unknown search mode." };
  return retrying(async () => {
    const setup = await readSetup(db);
    if (!setup.ready)
      return { ok: false, message: "Eligible Roles are not set up on this database yet." };
    const person = await readPerson(db);
    const roles = asRoles(setup.row?.roles);
    const t = await syncTitles(db, mode, setup.row, roles, person.titles);
    const fields = { search_mode: mode, targeted_titles: t.targeted, written_titles: t.written };
    if (!(await save(db, fields, setup.row))) return CONFLICT;
    return { ok: true, effective: t.effective };
  });
}

async function changeRoles(
  db: Db,
  change: (
    roles: EligibleRole[],
    person: Awaited<ReturnType<typeof readPerson>>,
  ) => EligibleRole[] | string,
) {
  return retrying(() => changeRolesOnce(db, change));
}

async function changeRolesOnce(
  db: Db,
  change: (
    roles: EligibleRole[],
    person: Awaited<ReturnType<typeof readPerson>>,
  ) => EligibleRole[] | string,
) {
  const setup = await readSetup(db);
  if (!setup.ready)
    return { ok: false as const, message: "Eligible Roles are not set up on this database yet." };
  const person = await readPerson(db);
  const next = change(asRoles(setup.row?.roles), person);
  if (typeof next === "string") return { ok: false as const, message: next };
  const mode = modeOf(setup.row?.search_mode);
  const fields: Record<string, unknown> = { roles: next };
  let effective = effectiveTitles(mode, person.titles, next);
  if (mode !== "targeted") {
    const t = await syncTitles(db, mode, setup.row, next, person.titles);
    Object.assign(fields, { targeted_titles: t.targeted, written_titles: t.written });
    effective = t.effective;
  }
  if (!(await save(db, fields, setup.row))) return CONFLICT;
  return { ok: true as const, roles: next, effective };
}

/** Approve, exclude or put back one role (by key or title); "all" approves every suggested role. */
export function setRoleStatus(db: Db, key: string, status: "approved" | "excluded" | "suggested") {
  return changeRoles(db, (roles) => {
    if (key === "all" && status !== "approved")
      return "Only approving every suggested role at once is offered.";
    if (key === "all")
      return roles.map((r) =>
        r.status === "suggested" && status === "approved"
          ? { ...r, status: "approved" as const }
          : r,
      );
    if (!roles.some((r) => r.key === key || r.key === titleKey(key)))
      return "That role is not in your list.";
    return setStatus(roles, key, status);
  });
}

/** A role the person typed, approved by them (refused where it needs a credential the resume does not show). */
export function addManualRole(db: Db, title: string) {
  return changeRoles(db, (roles, person) => {
    const { role, why } = manualRole(title, person);
    if (!role) return why ?? "No title to add.";
    const existing = roles.find((r) => r.key === role.key);
    if (existing)
      return roles.map((r) =>
        r.key === role.key ? { ...r, status: r.source === "manual" ? "manual" : "approved" } : r,
      );
    return [...roles, role];
  });
}

/** Remove a role the person added themselves. */
export function removeManualRole(db: Db, key: string) {
  return changeRoles(db, (roles) => {
    const k = titleKey(key);
    if (!roles.some((r) => r.key === k && r.source === "manual"))
      return "Only a role you added can be removed; exclude a suggested one instead.";
    return roles.filter((r) => !(r.key === k && r.source === "manual"));
  });
}
