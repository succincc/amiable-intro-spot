// ============================================================================
// foundation.server.ts: "Confirm these once" (agent QZERO, owner's directive of 3 Dec 2026).
//
// The one-time statements, facts, standing answers and preferences the person's last Resolve All pass still waits on,
// each with the applications answering it releases, most first. The engine computes it in the pass (foundation.mjs,
// counted without writing anything) and keeps it in resolve_passes.detail.foundation; this reads the newest pass that
// has it, for the person's own rows (RLS). An item the person has answered since that pass is marked, never dropped
// (the next pass, which the save starts, applies it). The same list is the onboarding checklist for a new member: with
// no pass yet it is empty, and onboarding asks the facts it always asks. Nothing here answers or saves.
// ============================================================================

import { answeredAt } from "@/lib/resolveall.server";
import { SELFID, SELFID_CATEGORIES } from "@/lib/selfid";
import { confirmedHistory } from "@/lib/questionnaire";
import { STANDING, type StandingKey, standingAskable } from "@/lib/standing";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export type FoundationItem = {
  /** The pass's own id: "statement:<id>", "fact:<field>", "standing:<key>", "availability:profile", "selfid:<cat>", "profile:<field>". */
  ask: string;
  label: string;
  /** Parked applications that ask it. */
  postings: number;
  /** Applications answering it releases: tried in the pass where an answer could be tried, else those it alone holds. */
  releases: number;
  /** Whether `releases` was measured by trying an answer in the pass (true) or counted from what it alone holds. */
  measured: boolean;
  /** The pass read only part of its postings within its time budget: `releases` is a floor ("at least"). */
  atLeast: boolean;
  answeredSincePass: boolean;
  /** Question Zero 2.0: one of the universal facts every member confirms once, listed before any pass asks it. */
  universal?: boolean;
};

export type FoundationState = { ready: boolean; at: string | null; items: FoundationItem[] };

type KeptRow = {
  ask?: unknown;
  label?: unknown;
  postings?: unknown;
  alone?: unknown;
  releasable?: unknown;
  partial?: unknown;
};

/** Pure: the kept rows as the panel shows them, most released first. */
export function foundationItems(
  kept: unknown,
  answered: Map<string, number> = new Map(),
  passAt = "",
): FoundationItem[] {
  const rows = Array.isArray(kept) ? (kept as KeptRow[]) : [];
  const at = Date.parse(passAt);
  return rows
    .filter((r) =>
      /^(statement|fact|standing|selfid|profile|availability):[a-z_0-9]+$/.test(
        String(r?.ask ?? ""),
      ),
    )
    // Skew tolerance (cert/ui2): an engine ahead of the panel may list an ask this panel cannot save; it is left
    // out rather than shown as a control that can only fail.
    .filter((r) => panelCanSave(String(r?.ask ?? "")))
    .map((r) => {
      const measured =
        r.releasable !== null &&
        r.releasable !== undefined &&
        Number.isFinite(Number(r.releasable));
      const when = answered.get(String(r.ask));
      return {
        ask: String(r.ask),
        label: String(r.label ?? "").slice(0, 300),
        postings: Number(r.postings) || 0,
        releases: measured ? Number(r.releasable) || 0 : Number(r.alone) || 0,
        measured,
        atLeast: !measured || r.partial === true,
        answeredSincePass: when !== undefined && (!Number.isFinite(at) || when > at),
      };
    })
    .sort(
      (a, b) =>
        Number(b.ask === "standing:unlisted_employers") -
          Number(a.ask === "standing:unlisted_employers") ||
        b.releases - a.releases ||
        b.postings - a.postings,
    );
}

/**
 * Question Zero 2.0: the facts every member confirms once (each settles a family of questions on every employer's
 * form): listed for a new member before any pass, and for everyone until given. Labels are the person's.
 */
// Owner's decision of 5 Dec 2026: the employment history statements (the employers not on the resume, where relatives
// and contacts work, and so whether the resume lists every employer) are assumed for every member ("none", "unsure")
// and are no longer asked here; they are shown, and changed, in Profile (standing.ts STANDING_DEFAULTS).
// Linda's report (5 Dec 2026): the screening questions nearly every application asks (transportation, a driver's
// license, English, lifting, a drug screen...) and the voluntary self-identification choices came up only after
// onboarding, as discovery found forms asking them, some twice. Every one of them is now asked here, once, for every
// member before any pass: onboarding's "questions every application asks" step, and "Confirm these once" after.
/** The screening questions with no owner's default, in the order onboarding asks them (standing.ts STANDING). */
export const UNIVERSAL_STANDING: StandingKey[] = [
  "reliable_transportation",
  "drivers_license",
  "english",
  "essential_functions",
  "lift_pounds",
  "drug_screen",
  "background_check",
  "text_messages",
  "contact_employer",
  // Owner, 6 Dec 2026 ("0 questions that pause an application"): Greenhouse education blocks that require a start or
  // end month and year stopped two beta testers' applications 18 times; asked once, unless the resume states them.
  "school_dates",
  // Owner, 6 Dec 2026: a member who declines gender (or never chose) is stopped wherever a form requires one and gives
  // no way to decline; their own pick for those forms only, asked once (not of a member who gave their own gender).
  "gender_if_required",
];

/**
 * Whether the resume's first line under its Education heading states both a start and an end month and year
 * ("Sep 2006 - May 2010", "09/2006 - 05/2010"): then the school dates are on file and never asked. Pure.
 */
export function schoolDatesOnResume(resumeText: unknown): boolean {
  const lines = String(resumeText ?? "")
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim());
  const at = lines.findIndex((l) => /^education( and training| & training)?\s*:?$/i.test(l));
  if (at < 0) return false;
  const first = lines.slice(at + 1).find((l) => l && !/^[-•*]/.test(l)) ?? "";
  const dated = first.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(19|20)\d{2}\b|\b(0?[1-9]|1[0-2])\/(19|20)\d{2}\b/gi);
  return (dated?.length ?? 0) >= 2;
}

export const UNIVERSAL_FOUNDATION: { ask: string; label: string }[] = [
  ...UNIVERSAL_STANDING.map((k) => ({ ask: `standing:${k}`, label: STANDING[k].label })),
  // Owner, 5 Dec 2026: "Desired start date ... default to buttons like immediately, two weeks, one month, other";
  // the applier writes the date it comes to from the day of the application (apply.mjs startDateFrom).
  { ask: "fact:earliest_start", label: "When could you start a new job?" },
  // Owner, 6 Dec 2026 ("if you find any common questions that would usually be dished to users like citizenship ...
  // make that part of onboarding"): what two beta testers' applications stopped on most, once, at setup.
  { ask: "profile:citizenship", label: "Your citizenship (answers every citizenship and work-status list without asking)" },
  { ask: "availability:profile", label: "When you can work: shifts, weekends, travel, full or part time" },
  { ask: "fact:willing_to_relocate", label: "Would you relocate for a job?" },
  { ask: "statement:licences_complete", label: "Your resume lists every licence and certification you hold" },
  {
    ask: "profile:date_of_birth",
    label:
      "Your date of birth (optional; kept private; never typed into a form: used only to answer age questions yes or no, or by age range)",
  },
  ...SELFID_CATEGORIES.map((c) => ({
    ask: `selfid:${c}`,
    // Under the card's "Voluntary self-identification" heading (foundation-card.tsx): the category's name alone.
    label: SELFID[c].label,
  })),
];

const SELFID_FIELDS = SELFID_CATEGORIES.map((c) => SELFID[c].field).filter((f): f is string => !!f);

/**
 * The self-identification categories the person has made a choice for (selfid.ts selfIdPrefs, read from what
 * answeredAt and the profile hold): their review record or a confirmed column, else a column they changed from its
 * default. Pure.
 */
export function selfIdChosen(profile: Record<string, unknown> | null, answered: Map<string, number>): Set<string> {
  const out = new Set<string>();
  for (const c of SELFID_CATEGORIES) {
    const spec = SELFID[c];
    const ask = `selfid:${c}`;
    if (answered.has(ask) || (spec.field && answered.has(`fact:${spec.field}`))) out.add(ask);
    else if (spec.field) {
      const v = String(profile?.[spec.field] ?? "").trim();
      if (v && v !== spec.default) out.add(ask);
    }
  }
  return out;
}

/**
 * Whether an item is asked at all (owner's decisions of 5 Dec 2026): never a standing answer the owner's default gives
 * (standing.ts STANDING_DEFAULTS), nor the age while a date of birth is on file, nor the complete-history statement or
 * the relatives statement where the history and the relatives are read from the person's answers or the defaults. Pure.
 */
export function foundationAsked(
  ask: string,
  { dobOnFile = false, historySettled = true }: { dobOnFile?: boolean; historySettled?: boolean } = {},
): boolean {
  const [kind, key = ""] = ask.split(":");
  if (kind === "standing") return standingAskable(key as StandingKey, { dobOnFile });
  if (ask === "statement:relatives") return false;
  if (ask === "statement:resume_complete") return !historySettled;
  return true;
}

/** Whether this panel has a working save for an ask: a standing key it knows, a self-identification category it
 *  knows; every other kind (statement, fact, profile, availability) is saved by its own known path. */
export function panelCanSave(ask: string): boolean {
  const [kind, key = ""] = ask.split(":");
  if (kind === "standing") return key in STANDING;
  if (kind === "selfid") return key in SELFID;
  return ["statement", "fact", "profile", "availability"].includes(String(kind));
}

/**
 * Pure: the universal facts not on the pass's list and not yet given, after the pass's own (releases unknown: 0, at
 * least). The self-identification choices only where the applier follows them (`selfId`), as the review asks them.
 */
export function withUniversal(
  items: FoundationItem[],
  answered: Map<string, number>,
  dobOnFile: boolean,
  {
    selfId = true,
    chosen = new Set<string>(),
    startOnFile = false,
    askOthers = false,
    onFile = new Set<string>(),
  }: { selfId?: boolean; chosen?: Set<string>; startOnFile?: boolean; askOthers?: boolean; onFile?: Set<string> } = {},
): FoundationItem[] {
  const have = new Set(items.map((i) => i.ask));
  const more = UNIVERSAL_FOUNDATION.filter(
    (u) =>
      panelCanSave(u.ask) &&
      !have.has(u.ask) &&
      !answered.has(u.ask) &&
      !chosen.has(u.ask) &&
      !(u.ask.startsWith("selfid:") && !selfId) &&
      !(u.ask === "profile:date_of_birth" && dobOnFile) &&
      !(u.ask === "fact:earliest_start" && startOnFile) &&
      // Said already (on the profile): never asked twice.
      !onFile.has(u.ask),
  ).map((u) => ({
    ask: u.ask,
    label: u.label,
    postings: 0,
    releases: 0,
    measured: false,
    atLeast: true,
    answeredSincePass: false,
    universal: true,
  }));
  // Owner's rule of 5 Dec 2026: "previously worked here" is No unless the résumé names the employer. A member who said
  // their résumé does NOT list every employer is asked, once, for the others, so none of them is ever answered No.
  const others = "standing:unlisted_employers";
  if (askOthers && !have.has(others) && !answered.has(others) && !more.some((m) => m.ask === others)) {
    more.unshift({ ask: others, label: "Employers you have worked for that are NOT on your resume", postings: 0, releases: 0, measured: false, atLeast: true, answeredSincePass: false, universal: true });
  }
  return [...items, ...more];
}

export async function readFoundation(db: Db): Promise<FoundationState> {
  const { data, error } = await db.from("resolve_passes").select("source, at, detail").limit(2);
  if (error) return { ready: false, at: null, items: [] };
  const rows = ((data ?? []) as { at?: string | null; detail?: { foundation?: unknown } | null }[])
    .filter((r) => r?.detail && Array.isArray(r.detail.foundation) && r.at)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const newest = rows[0];
  const [answered, selfId] = await Promise.all([
    answeredAt(db).catch(() => new Map<string, number>()),
    // The self-identification choices: where the applier follows them, or a new member's has not reported yet.
    import("@/lib/review.server").then(({ selfIdAsked }) => selfIdAsked(db)).catch(() => false),
  ]);
  let dobOnFile = false;
  let startOnFile = false;
  let askOthers = false;
  let chosen = new Set<string>();
  const onFile = new Set<string>();
  let profileRead = false;
  // Unread, the owner's default stands (most members said nothing): the history is taken as settled.
  let historySettled = true;
  try {
    const { data: prof } = await db
      .from("profile")
      .select(`date_of_birth, earliest_start, standing_answers, citizenship, willing_to_relocate, work_availability, resume_text, ${SELFID_FIELDS.join(", ")}`)
      .limit(1)
      .maybeSingle();
    const row = (prof ?? null) as ({ date_of_birth?: unknown; earliest_start?: unknown; standing_answers?: unknown } & Record<string, unknown>) | null;
    dobOnFile = Boolean(String(row?.date_of_birth ?? "").trim());
    // A start date the member chose (answeredAt has its confirmation), or one other than the "Immediately" every new
    // profile starts with: on file. The pre-filled default alone is not an answer, so the question is still asked.
    const start = String(row?.earliest_start ?? "").trim();
    startOnFile = Boolean(start) && !/^immediately$/i.test(start);
    chosen = selfIdChosen(row, answered);
    if (String(row?.["citizenship"] ?? "").trim()) onFile.add("profile:citizenship");
    if (String(row?.["willing_to_relocate"] ?? "").trim()) onFile.add("fact:willing_to_relocate");
    const avail = row?.["work_availability"];
    if (avail && typeof avail === "object" && Object.keys(avail as object).length) onFile.add("availability:profile");
    if (schoolDatesOnResume(row?.["resume_text"])) onFile.add("standing:school_dates");
    if (SELFID.gender.choices.some((c) => c.toLowerCase() === String(row?.["gender"] ?? "").trim().toLowerCase())) onFile.add("standing:gender_if_required");
    profileRead = row !== null;
    const { data: marks } = await db
      .from("review_marks")
      .select("item, state, value")
      .eq("item", "statement:resume_complete")
      .eq("state", "confirmed")
      .limit(1);
    const said = String((marks as { value?: unknown }[] | null)?.[0]?.value ?? "").trim();
    const statements: Record<string, string> = /^y/i.test(said)
      ? { resume_complete: "Yes" }
      : /^n/i.test(said)
        ? { resume_complete: "No" }
        : {};
    historySettled = confirmedHistory({ standing_answers: row?.standing_answers ?? null }, statements) !== null;
    const listed = (row?.standing_answers as { unlisted_employers?: { value?: unknown } } | null)?.unlisted_employers?.value;
    askOthers = statements["resume_complete"] === "No" && !String(listed ?? "").trim();
  } catch {
    dobOnFile = false;
  }
  const asked = (items: FoundationItem[]) =>
    items.filter((i) => foundationAsked(i.ask, { dobOnFile, historySettled }));
  // Unread, a self-identification choice may be on file: none is asked rather than one asked twice.
  const opts = { selfId: selfId && profileRead, chosen, startOnFile, askOthers, onFile };
  if (!newest) return { ready: true, at: null, items: asked(withUniversal([], answered, dobOnFile, opts)) };
  return {
    ready: true,
    at: String(newest.at),
    items: asked(
      withUniversal(
        foundationItems(newest.detail?.foundation, answered, String(newest.at)),
        answered,
        dobOnFile,
        opts,
      ),
    ),
  };
}
