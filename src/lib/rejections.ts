// ============================================================================
// rejections.ts — the person's rejections, counted for the panel.
//
// From their own rows only: rejection mail (category rejection; kind
// position_closed when the employer withdrew the job), their applications,
// and the moves recorded on job_events. A rejection's time is when the
// employer's message arrived; where an application was closed by hand or by
// the reconciler with no message, when it was moved. Pure: no database.
// ============================================================================

export type RejectionMail = {
  job_id?: string | null;
  kind?: string | null;
  received_at?: string | null;
  category?: string | null;
};
export type RejectionJob = {
  id: string;
  company?: string | null;
  title?: string | null;
  status?: string | null;
  applied_at?: string | null;
};
export type RejectionEvent = { job_id: string; kind: string; at: string };

export type RejectionItem = {
  job_id: string;
  company: string | null;
  title: string | null;
  at: string;
  kind: "rejection" | "position_closed";
  afterInterview: boolean;
  daysAfterApplying: number | null;
};

export type RejectionStats = {
  total: number;
  afterInterview: number;
  positionsClosed: number;
  last7: number;
  last30: number;
  /** Rejection messages filed under no application (several at that employer, none named). */
  unplaced: number;
  medianDaysAfterApplying: number | null;
  /** Monday-starting weeks, oldest first, the last eight. */
  byWeek: Array<{ week: string; n: number }>;
  recent: RejectionItem[];
};

const ms = (iso?: string | null) => {
  const x = Date.parse(String(iso ?? ""));
  return Number.isFinite(x) ? x : NaN;
};

export function rejectionStats(input: {
  jobs: RejectionJob[];
  mail: RejectionMail[];
  events?: RejectionEvent[];
  now?: Date;
}): RejectionStats {
  const now = (input.now ?? new Date()).getTime();
  const events = input.events ?? [];
  const no = input.mail.filter((m) => (m.category ?? "rejection") === "rejection");
  const firstMail = new Map<string, RejectionMail>();
  for (const m of no) {
    if (!m.job_id) continue;
    const was = firstMail.get(m.job_id);
    if (!was || ms(m.received_at) < ms(was.received_at)) firstMail.set(m.job_id, m);
  }
  const moved = new Map<string, string>();
  for (const e of events)
    if (e.kind === "rejected" && (!moved.has(e.job_id) || ms(e.at) < ms(moved.get(e.job_id))))
      moved.set(e.job_id, e.at);
  const interviewed = new Map<string, number>();
  for (const e of events)
    if (e.kind === "interview")
      interviewed.set(e.job_id, Math.min(interviewed.get(e.job_id) ?? Infinity, ms(e.at)));

  const items: RejectionItem[] = [];
  for (const j of input.jobs) {
    if (j.status !== "rejected" && !firstMail.has(j.id)) continue;
    // An application the employer turned down but that stands at offer or interview since is not counted as rejected.
    if (j.status === "offer" || j.status === "interview") continue;
    const mail = firstMail.get(j.id);
    const at = mail?.received_at ?? moved.get(j.id) ?? null;
    if (!at) continue;
    const sent = ms(j.applied_at);
    items.push({
      job_id: j.id,
      company: j.company ?? null,
      title: j.title ?? null,
      at,
      kind: mail?.kind === "position_closed" ? "position_closed" : "rejection",
      afterInterview: (interviewed.get(j.id) ?? Infinity) < ms(at),
      daysAfterApplying:
        Number.isFinite(sent) && ms(at) >= sent
          ? Math.round(((ms(at) - sent) / 86_400_000) * 10) / 10
          : null,
    });
  }
  items.sort((a, b) => ms(b.at) - ms(a.at));
  const days = items
    .map((i) => i.daysAfterApplying)
    .filter((d): d is number => d !== null)
    .sort((a, b) => a - b);
  const monday = (t: number) => {
    const d = new Date(t);
    const back = (d.getUTCDay() + 6) % 7;
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back))
      .toISOString()
      .slice(0, 10);
  };
  const weeks: Array<{ week: string; n: number }> = [];
  for (let k = 7; k >= 0; k--) weeks.push({ week: monday(now - k * 7 * 86_400_000), n: 0 });
  for (const i of items) {
    const w = weeks.find((x) => x.week === monday(ms(i.at)));
    if (w) w.n++;
  }
  return {
    total: items.length,
    afterInterview: items.filter((i) => i.afterInterview).length,
    positionsClosed: items.filter((i) => i.kind === "position_closed").length,
    last7: items.filter((i) => now - ms(i.at) <= 7 * 86_400_000).length,
    last30: items.filter((i) => now - ms(i.at) <= 30 * 86_400_000).length,
    unplaced: no.filter((m) => !m.job_id).length,
    medianDaysAfterApplying: days.length ? days[Math.floor(days.length / 2)]! : null,
    byWeek: weeks,
    recent: items.slice(0, 20),
  };
}
