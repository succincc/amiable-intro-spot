/**
 * The owner's error log (owner, 5 Dec 2026: "document all errors within the last maybe 76 hours ... a rolling data
 * kind of thing ... so we could observe, see any errors, and actually improve"). Every application that stopped in
 * the window, grouped by the kind of stop, with the questions most often left without an answer. Counts and shapes
 * only: an email address, a link, a phone number or any number is masked before anything is grouped or shown, and a
 * member is counted, never named. Pure.
 */

export const ERROR_WINDOW_HOURS = 76;

export type StopRow = {
  user_id?: string | null;
  ats?: string | null;
  status?: string | null;
  help_reason?: string | null;
  last_error?: string | null;
  updated_at?: string | null;
};

export type ErrorGroup = { sig: string; reason: string; n: number; systems: string[]; members: number; last: string | null };
export type ErrorLog = {
  since: string;
  total: number;
  members: number;
  byReason: { reason: string; label: string; n: number }[];
  bySystem: { system: string; n: number }[];
  top: ErrorGroup[];
  blanks: { question: string; n: number }[];
};

/** What a stop's reason means, in words. */
export const REASON_LABEL: Record<string, string> = {
  incomplete: "a required question left without an answer",
  login: "sign-in or registration",
  no_form: "no application form reached",
  error: "this program's own error",
  human_check: "a human check (CAPTCHA)",
  captcha: "a human check (CAPTCHA)",
  apply_yourself: "handed to the member to apply themselves",
  email_verification: "an emailed code or link",
  unconfirmed: "sent, not yet confirmed",
  validation_error: "the form refused a value",
  gone: "the listing has gone",
};

/** A text with nothing personal or variable in it: emails, links, phone numbers and digits masked. Pure. */
export function masked(text: string | null | undefined): string {
  return String(text ?? "")
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
    .replace(/https?:\/\/\S+/g, "[link]")
    .replace(/\+?\d[\d\s().-]{7,}\d/g, "[number]")
    .replace(/question_\d+/gi, "")
    .replace(/\d+/g, "#")
    .replace(/\s+/g, " ")
    .trim();
}

/** The kind of a stop: its note's first sentence, masked, without the marks the engine adds. Pure. */
export function stopSignature(note: string | null | undefined): string {
  const t = masked(String(note ?? "").replace(/\[[^\]]{0,80}\]/g, " "));
  const first = t.split(/(?<=[.!?])\s|(?<=—)\s| — /)[0] ?? "";
  const head = first.length > 110 ? `${first.slice(0, 110)}…` : first;
  return head || "(no note)";
}

/** The questions a stop names as left without an answer ("Stopped before clicking: a; b", "refused ... over: c"). Pure. */
export function blankQuestions(note: string | null | undefined): string[] {
  const t = String(note ?? "");
  const m = t.match(/(?:Stopped before clicking|Stopped on|refused to move past this screen over):\s*([^\n]{1,900})/i);
  if (!m) return [];
  return (m[1] ?? "")
    .split(/;\s+/)
    .map((q) => masked(q).toLowerCase().replace(/\b(type here|select one|select\.{3}|search)\b.*$/i, "").replace(/[*✱]/g, "").trim())
    .map((q) => (q.length > 70 ? `${q.slice(0, 70)}…` : q))
    .filter((q) => q.length >= 4)
    .slice(0, 12);
}

/** The window's stops, grouped (largest first), with the questions most often left blank. Pure. */
export function buildErrorLog(rows: StopRow[], now = new Date(), hours = ERROR_WINDOW_HOURS, limit = 40): ErrorLog {
  const since = new Date(now.getTime() - hours * 3_600_000).toISOString();
  const inWindow = (rows ?? []).filter((r) => String(r?.updated_at ?? "") >= since);
  const people = new Set<string>();
  const reason = new Map<string, number>();
  const system = new Map<string, number>();
  const groups = new Map<string, { sig: string; reason: string; n: number; systems: Set<string>; members: Set<string>; last: string | null }>();
  const blanks = new Map<string, number>();
  for (const r of inWindow) {
    const who = String(r.user_id ?? "");
    if (who) people.add(who);
    const why = String(r.help_reason ?? r.status ?? "other") || "other";
    const sys = String(r.ats ?? "") || "other";
    reason.set(why, (reason.get(why) ?? 0) + 1);
    system.set(sys, (system.get(sys) ?? 0) + 1);
    const sig = stopSignature(r.last_error);
    const key = `${why}|${sig}`;
    const g = groups.get(key) ?? { sig, reason: why, n: 0, systems: new Set<string>(), members: new Set<string>(), last: null };
    g.n++;
    g.systems.add(sys);
    if (who) g.members.add(who);
    if (!g.last || String(r.updated_at ?? "") > g.last) g.last = r.updated_at ?? g.last;
    groups.set(key, g);
    for (const q of new Set(blankQuestions(r.last_error))) blanks.set(q, (blanks.get(q) ?? 0) + 1);
  }
  const byCount = <T extends { n: number }>(a: T, b: T) => b.n - a.n;
  return {
    since,
    total: inWindow.length,
    members: people.size,
    byReason: [...reason].map(([r, n]) => ({ reason: r, label: REASON_LABEL[r] ?? r.replace(/_/g, " "), n })).sort(byCount),
    bySystem: [...system].map(([s, n]) => ({ system: s, n })).sort(byCount),
    top: [...groups.values()]
      .map((g) => ({ sig: g.sig, reason: g.reason, n: g.n, systems: [...g.systems].sort(), members: g.members.size, last: g.last }))
      .sort(byCount)
      .slice(0, limit),
    blanks: [...blanks].map(([question, n]) => ({ question, n })).sort(byCount).slice(0, 30),
  };
}

/** The log as plain text, to paste to whoever fixes it. Pure. */
export function errorLogText(log: ErrorLog): string {
  const lines = [
    `ApplyNow errors since ${log.since.slice(0, 16).replace("T", " ")} UTC: ${log.total} stopped application(s), ${log.members} member(s).`,
    `By reason: ${log.byReason.map((r) => `${r.label} ${r.n}`).join(", ") || "none"}.`,
    `By system: ${log.bySystem.map((s) => `${s.system} ${s.n}`).join(", ") || "none"}.`,
    "",
    "Most frequent stops:",
    ...log.top.map((g) => `- ${g.n}× [${g.reason}; ${g.systems.join("/")}; ${g.members} member(s)] ${g.sig}`),
    "",
    "Questions most often left without an answer:",
    ...log.blanks.map((b) => `- ${b.n}× ${b.question}`),
  ];
  return lines.join("\n");
}
