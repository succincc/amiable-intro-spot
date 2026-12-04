/* eslint-disable @typescript-eslint/no-explicit-any */
// The Supabase client is passed in untyped, as in discover.server.ts: this
// runs against columns added by a migration that the generated types do not
// know about until they are regenerated.
// ============================================================================
// email.server.ts — what happens to a message once the Gmail bridge posts it.
//
// Three operations, called from /api/public/email/ingest:
//   ingestMessages      store, classify, match to a job, draft a reply
//   pendingReplies      hand the bridge whatever is cleared to send
//   recordReplyResult   note that a reply went out, or did not
//
// The classification rules themselves live in classify.server.ts. The comment
// at the top of that file explains why their order is the design.
// ============================================================================

import {
  classifyEmail,
  emailKind,
  spreadReceipts,
  sameEmployer,
  matchJob,
  isReplyable,
  replyPolicy,
  draftReply,
  DraftDeferred,
  isColdInquiry,
  rejectionOf,
} from "@/lib/classify.server";
import { placeDecisive } from "@/lib/mailstatus";

// Whether the emails table has its newer "kind" column, learned once.
const HAS_KIND = { no: false };
// Whether it has reply_by (20261129150000), learned once.
const HAS_REPLY_BY = { no: false };
// Whether it has reply_kind and reply_plan (20261129160000), learned once.
const HAS_REPLY_KIND = { no: false };
import { momentOf } from "@/lib/moments";
import { placeReceipt, type SentApp } from "@/lib/receiptmatch";

export type InboundMessage = {
  message_id: string;
  thread_id?: string | null;
  from_addr?: string | null;
  to_addr?: string | null;
  subject?: string | null;
  body?: string | null;
  received_at?: string | null;
};

export async function ingestMessages(supabase: any, messages: InboundMessage[], opts: { handled?: string[] } = {}) {
  const startedAt = Date.now();
  const stats = {
    received: messages.length,
    stored: 0,
    skipped: 0,
    drafted: 0,
    matched: 0,
    errors: 0,
    removed: 0,
  };
  // fc-resilience (mailcatchup.server.ts): the message ids this reading dealt with for good — filed, or left
  // out on purpose (the system's own mail, personal mail) — so a catch-up advances its cursor only past them.
  const handled: string[] = opts.handled ?? [];

  if (messages.length) {
    const { data: profile } = await supabase.from("profile").select("*").limit(1).maybeSingle();

    // Only applications can be receiving a reply. Newest first, so a company
    // applied to twice resolves to the recent one.
    const { data: jobs } = await supabase
      .from("jobs")
      .select("id, company, title, status, applied_at, url, location")
      .in("status", ["applied", "interview", "offer", "rejected", "needs_help"])
      .order("applied_at", { ascending: false, nullsFirst: false })
      .limit(1000);
    // The applications other messages of each conversation are filed under:
    // a rejection in a conversation that already holds one application is
    // that application's (mailstatus.ts placeDecisive).
    const threadIds = [...new Set(messages.map((m) => m?.thread_id).filter(Boolean))] as string[];
    let threadRows: Array<{ message_id: string; thread_id: string; job_id: string }> = [];
    try {
      const { data } = threadIds.length
        ? await supabase.from("emails").select("message_id, thread_id, job_id").in("thread_id", threadIds.slice(0, 200)).not("job_id", "is", null).limit(1000)
        : { data: [] };
      threadRows = (data ?? []) as typeof threadRows;
    } catch {
      threadRows = [];
    }
    // For a receipt the name matcher cannot place (receiptmatch.ts): each
    // recent application's hiring system, and when its Submit was pressed (a
    // held, uncertain one has no applied_at). Read only when such a receipt
    // is there, and apart, so a database without either column still
    // matches by name as before; the free plan's egress is shared by all.
    let receiptApps: SentApp[] | null = null;
    const appsForReceipts = async (): Promise<SentApp[]> => {
      if (receiptApps) return receiptApps;
      receiptApps = [];
      try {
        const recent = new Date(Date.now() - 21 * 24 * 3_600_000).toISOString();
        const { data: timed, error: timedError } = await (supabase.from("jobs") as any)
          .select("id, company, title, ats, applied_at, submitted_at")
          .in("status", ["applied", "interview", "offer", "rejected", "needs_help"])
          .or(`applied_at.gte.${recent},submitted_at.gte.${recent}`)
          .limit(1000);
        if (!timedError && Array.isArray(timed)) receiptApps = timed as SentApp[];
      } catch {
        /* matched by name only, as before */
      }
      return receiptApps;
    };

    // Their own key where they saved one; the shared one only while their
    // autopilot is on (allowance.ts). With neither, an interview request is
    // still answered by the plain reply, written without a model.
    let ownKey = "";
    let ownSecond = "";
    try {
      const { data: own } = await supabase
        .from("user_keys")
        .select("gemini_key, groq_key")
        .limit(1)
        .maybeSingle();
      const { openOrNull } = await import("@/lib/sealed");
      const k = String((await openOrNull(own?.gemini_key, "user_keys.gemini_key")) ?? "").trim();
      if (/^[A-Za-z0-9_-]{20,80}$/.test(k)) ownKey = k;
      const g = String((await openOrNull(own?.groq_key, "user_keys.groq_key")) ?? "").trim();
      if (/^gsk_[A-Za-z0-9]{20,120}$/.test(g)) ownSecond = g;
    } catch {
      ownKey = "";
      ownSecond = "";
    }
    const { keyFor } = await import("@/lib/allowance");
    const apiKey = keyFor(profile, ownKey, process.env["GEMINI_API_KEY"] ?? "");
    // The second free model (Groq), by the same rule: one's own, or the
    // shared one only while autopilot is on.
    const secondKey = keyFor(profile, ownSecond, process.env["GROQ_API_KEY"] ?? "");
    const ownAddress = String(profile?.email ?? "").trim().toLowerCase();
    // The person's own zone where their scheduling preferences name one; Eastern as before otherwise.
    const { personZone } = await import("@/lib/schedprefs.server");
    const zone = await personZone(supabase, profile);
    const startedNow = new Date(startedAt);

    // What do we already have? Every sync re-reads the same few days, so
    // without this the same messages are re-drafted on every run — minutes of
    // sequential Gemini calls, and quota spent recomputing drafts that exist.
    //
    // It also closes a worse hole. recordReplyResult marks a sent reply
    // "sent", but this loop used to overwrite reply_state unconditionally,
    // resetting it to "approved" — and pendingReplies sends everything
    // "approved". With auto-reply on, one recruiter would receive the same
    // message again after every sync. Prior state is now preserved.
    const ids = messages.map((m) => m?.message_id).filter(Boolean);
    const { data: existingRows } = ids.length
      ? await supabase.from("emails").select("message_id, reply_draft, reply_state, reply_error, job_id").in("message_id", ids)
      : { data: [] };
    const prior = new Map<string, { reply_draft: string | null; reply_state: string | null; reply_error: string | null; job_id?: string | null }>(
      (existingRows ?? []).map((r: any) => [r.message_id, r]),
    );

    // Drafting is the only slow step, so it is rationed rather than unbounded.
    // Whatever is left over is drafted on the next sync, which by then reuses
    // everything already done instead of starting over.
    let draftsLeft = 6;

    // Messages that no longer qualify to be stored at all.
    const dropped: string[] = [];
    // Messages to file, gathered so they go in one write.
    const pending: Array<{
      row: Record<string, unknown>;
      kind: string;
      draft: {
        m: InboundMessage;
        category: ReturnType<typeof classifyEmail>["category"];
        job: any;
        policy: string;
        kind?: string;
        confidence?: string;
        onlyAuto?: boolean;
      } | null;
    }> = [];
    // Messages stored without a reply that should have one.
    const toDraft: Array<{
      m: InboundMessage;
      category: ReturnType<typeof classifyEmail>["category"];
      job: any;
      policy: string;
      kind?: string;
      confidence?: string;
      /** Answered only by an automatic reply (replyplan.server.ts), never drafted otherwise. */
      onlyAuto?: boolean;
    }> = [];

    for (const m of messages) {
      if (!m?.message_id) continue;

      const verdict = classifyEmail(m.subject, m.body);

      // Mail from the applicant's own address is not a reply from anyone.
      // A test message sent to oneself matched a Ramp application, and the
      // database trigger that reads categories walked that job to
      // "interview" — a stage no employer had any part in. A receipt has to
      // come from outside, so self-sent mail never matches a job, and with
      // no job_id the trigger leaves the pipeline alone.
      const sender = String(m.from_addr ?? "").trim().toLowerCase();
      const recipient = String(m.to_addr ?? "").trim().toLowerCase();
      const selfSent = Boolean(sender) && (sender === ownAddress || sender === recipient);

      // What this system sends the owner — the summary, an interview brief,
      // a health notice — arrives in the same inbox it reads. It is not mail
      // from an employer and is not filed as any.
      if (selfSent && /^\s*(?:applypilot|applynow):/i.test(String(m.subject ?? ""))) {
        stats.skipped++;
        handled.push(m.message_id);
        if (prior.has(m.message_id)) dropped.push(m.message_id);
        continue;
      }

      let jobId = selfSent ? null : matchJob(m, jobs ?? []);
      // A rejection or a withdrawn job closes the application it is filed
      // under, so it is given one only on firm evidence: its conversation,
      // its requisition number, its title, or the only application at that
      // employer. Several there and none named: it stays with none (shown
      // in the inbox), never on the newest by default (mailstatus.ts).
      let softHeld = false;
      if (!selfSent && verdict.category === "rejection") {
        const inThread = m.thread_id ? threadRows.filter((r) => r.thread_id === m.thread_id && r.message_id !== m.message_id).map((r) => r.job_id) : [];
        jobId = placeDecisive({ ...m, message_id: m.message_id }, (jobs ?? []) as any[], inThread).id;
        // An interview is closed only by a strongly worded rejection; a softer
        // one is left for the person, with no application (mailstatus.ts).
        if (jobId && (jobs ?? []).find((j: any) => j.id === jobId)?.status === "interview" && rejectionOf(m.subject, m.body)?.strong === false) {
          jobId = null;
          softHeld = true;
          (stats as any).rejections_soft_held = ((stats as any).rejections_soft_held ?? 0) + 1;
        }
        if (jobId) (stats as any).rejections_placed = ((stats as any).rejections_placed ?? 0) + 1;
        else (stats as any).rejections_unplaced = ((stats as any).rejections_unplaced ?? 0) + 1;
      }
      // A recruiter's first word about a role is about no application: filed
      // under one, it would move that application to interview.
      if (jobId && verdict.category === "interview" && isColdInquiry(m.subject, m.body)) jobId = null;
      // A receipt the name matcher missed, placed only where exactly one
      // application fits (receiptmatch.ts). It confirms; it never resends.
      if (!jobId && !selfSent && verdict.category === "confirmation") {
        const placed = placeReceipt({ ...m, received_at: m.received_at ?? null }, await appsForReceipts());
        if (placed) {
          jobId = placed.id;
          (stats as any).receipts_placed = ((stats as any).receipts_placed ?? 0) + 1;
        }
      }
      // A message already filed under one application at an employer stays
      // there when read again. The same few days are re-read on every sync,
      // and matchJob knows only the employer: without this, a receipt set
      // right by spreadReceipts below would be put back wrong each time.
      {
        const was = prior.get(m.message_id)?.job_id ?? null;
        // A rejection read again stays with the application it was filed
        // under when nothing firm says otherwise.
        if (!jobId && was && verdict.category === "rejection" && !selfSent && !softHeld) jobId = was;
        if (jobId && was && was !== jobId) {
          const a = (jobs ?? []).find((j: any) => j.id === was);
          const b = (jobs ?? []).find((j: any) => j.id === jobId);
          if (a && b && sameEmployer(a.company, b.company)) jobId = was;
        }
      }

      // PRIVACY, and signal. The bridge reads the whole inbox, because asking
      // someone to hand-label their mail defeats the point of automating any
      // of this. But personal email has no business in this database, so
      // anything that neither matches an application nor looks like
      // recruiting mail is dropped here and never stored. Grocery deals
      // classify as "other" with no job match, and stop at this line.
      if (!jobId && verdict.category === "other") {
        stats.skipped++;
        handled.push(m.message_id);
        // Rules get corrected; rows written under the old ones do not fix
        // themselves. A message stored by a looser classifier — the
        // promotions and prize draws that a bare "expires in 3 days" once
        // filed as action_needed — is removed rather than left in the panel
        // as permanent noise. Anything already replied to is left alone.
        const stored = prior.get(m.message_id);
        if (stored && stored.reply_state !== "sent" && stored.reply_state !== "approved") {
          dropped.push(m.message_id);
        }
        continue;
      }
      if (jobId) stats.matched++;

      const job = (jobs ?? []).find((j: any) => j.id === jobId) ?? null;

      // Start from what is already stored, so a reply that has been sent,
      // approved or failed keeps that state across re-syncs.
      const seen = prior.get(m.message_id);
      const reply_draft: string | null = seen?.reply_draft ?? null;
      const reply_state = seen?.reply_state ?? "none";
      const policy = replyPolicy(verdict.category);

      // Drafting waits until every message has been stored.
      //
      // It used to happen here, in line: up to six model calls, one after
      // another, in the middle of the loop that files the mail. The applier
      // asks for a sync at the end of every run and gives it a minute, and
      // run after run that minute ran out with receipts still unfiled — so
      // applications that had been acknowledged sat marked unconfirmed.
      // Filing is quick and is what the run is waiting for; writing replies
      // is slow and nobody is waiting for it.
      const settledMoment =
        verdict.category === "interview" ? momentOf({ category: "interview", subject: m.subject, body: m.body }, zone, startedNow) : null;
      const wantsDraft =
        // An interview request is answered with or without a model, and an
        // action request or an offer gets a plain draft without one
        // (classify.server.ts plainReply).
        !reply_draft && policy !== "none" && isReplyable(m.from_addr) &&
        (Boolean(apiKey) || Boolean(secondKey) || policy === "auto" || verdict.category === "action_needed" || verdict.category === "offer") &&
        // Once only. The mailbox is read every ten minutes now, and a
        // message whose draft was thrown away, or that the model had nothing
        // to say to, would otherwise be drafted again on every one of them —
        // a discarded reply coming back like a weed, and the day's free
        // allowance spent asking the same question a hundred times.
        reply_state === "none" && !seen?.reply_error &&
        // A link to pick a time is answered by picking one, and a time
        // already settled is not answered by offering others. Both go to
        // the owner instead (moments.server.ts).
        !settledMoment;
      // A time the employer settled is not drafted, but its missing details
      // (format, who) may be asked automatically where the person switched
      // that on (replykind.ts interview_details).
      const onlyAuto =
        !wantsDraft && settledMoment?.kind === "interview_time" && !reply_draft && reply_state === "none" && !seen?.reply_error && isReplyable(m.from_addr);

      const row: Record<string, unknown> = {
          message_id: m.message_id,
          thread_id: m.thread_id ?? null,
          from_addr: m.from_addr ?? null,
          to_addr: m.to_addr ?? null,
          subject: m.subject ?? null,
          snippet: (m.body ?? "").replace(/\s+/g, " ").trim().slice(0, 300),
          body: m.body ?? null,
          received_at: m.received_at ?? new Date().toISOString(),
          category: verdict.category,
          confidence: verdict.confidence,
          classify_why: verdict.why,
          job_id: jobId,
          direction: "in",
          reply_draft,
          reply_state,
          // is_read is deliberately untouched: on a re-delivery of a message
          // already read, marking it unread again would be maddening.
      };
      // Filed together below, in one write rather than one per message.
      pending.push({
        row,
        kind: emailKind(verdict.category, m.subject, m.body),
        draft:
          wantsDraft || onlyAuto
            ? { m, category: verdict.category, job, policy, kind: emailKind(verdict.category, m.subject, m.body), confidence: verdict.confidence, ...(onlyAuto ? { onlyAuto: true } : {}) }
            : null,
      });
    }

    // Every message in one write: thirty messages used to be thirty round
    // trips. Upserting by message id makes a reading that is cut short safe
    // to repeat: what was filed is filed once, with its reply state kept.
    // Where the one write fails, each is filed on its own, as before.
    {
      const put = (r: Record<string, unknown> | Record<string, unknown>[]) =>
        (supabase.from("emails") as any).upsert(r, { onConflict: "message_id", ignoreDuplicates: false });
      // The finer kind is a newer column. Where it is not there yet the mail
      // is filed without it rather than not filed.
      const shaped = (p: (typeof pending)[number]) =>
        HAS_KIND.no ? p.row : { ...p.row, kind: p.kind };
      let { error } = pending.length ? await put(pending.map(shaped)) : { error: null };
      if (error && !HAS_KIND.no && /kind/i.test(String(error.message ?? ""))) {
        HAS_KIND.no = true;
        ({ error } = await put(pending.map(shaped)));
      }
      if (!error) {
        stats.stored += pending.length;
        for (const p of pending) handled.push(String(p.row["message_id"]));
        for (const p of pending) if (p.draft) toDraft.push(p.draft);
      } else {
        for (const p of pending) {
          const { error: one } = await put(shaped(p));
          if (one) stats.errors++;
          else {
            stats.stored++;
            handled.push(String(p.row["message_id"]));
            if (p.draft) toDraft.push(p.draft);
          }
        }
      }
    }

    // Receipts at an employer applied to more than once, each put with the
    // application it answers (spreadReceipts). Moving one runs the trigger
    // that marks its job confirmed. Quick, and never allowed to stop a sync.
    try {
      const { data: receipts } = await (supabase.from("emails") as any)
        .select("message_id, job_id, received_at, subject, snippet")
        .eq("direction", "in").eq("category", "confirmation").not("job_id", "is", null)
        .order("received_at", { ascending: false }).limit(2000);
      const moves = spreadReceipts(
        (jobs ?? []) as any[],
        (receipts ?? []).map((r: any) => ({ message_id: r.message_id, job_id: r.job_id, received_at: r.received_at, text: `${r.subject ?? ""} ${r.snippet ?? ""}` })),
      );
      for (const mv of moves.slice(0, 200)) {
        await supabase.from("emails").update({ job_id: mv.job_id }).eq("message_id", mv.message_id);
      }
      (stats as any).receipts_moved = moves.length;
    } catch {
      /* the next sync tries again */
    }

    // Receipts and requests for action filed before the matchers could place
    // them, read again by the same matchers as a new one (its subject and
    // first words; never the person's own mail), at the first reading of
    // each hour. Production, 30 Nov: 17 receipts held by no application, 15
    // of which the matchers place now; 9 requests for action, 8 of which the
    // name matcher places now (receiptgap.mjs). Only one still held by none
    // is given one; a receipt confirms, it never resends.
    try {
      if (new Date().getUTCMinutes() >= 10) throw new Error("not this reading");
      const recent = new Date(Date.now() - 21 * 24 * 3_600_000).toISOString();
      const { data: loose } = await (supabase.from("emails") as any)
        .select("message_id, from_addr, to_addr, subject, snippet, received_at, category")
        .eq("direction", "in").in("category", ["confirmation", "action_needed"]).is("job_id", null)
        .gte("received_at", recent).order("received_at", { ascending: false }).limit(200);
      let placedLoose = 0;
      for (const r of (loose ?? []) as any[]) {
        const sender = String(r.from_addr ?? "").trim().toLowerCase();
        if (!sender || sender === ownAddress || sender === String(r.to_addr ?? "").trim().toLowerCase()) continue;
        const mail = { from_addr: r.from_addr, subject: r.subject, body: r.snippet ?? "", received_at: r.received_at };
        // A request for action by the name matcher only; a receipt also as receiptmatch.ts places one.
        const to = matchJob(mail, jobs ?? []) ?? (r.category === "confirmation" ? placeReceipt(mail, await appsForReceipts())?.id ?? null : null);
        if (!to) continue;
        const { data: put } = await supabase.from("emails").update({ job_id: to }).eq("message_id", r.message_id).is("job_id", null).select("message_id");
        if (put?.length) placedLoose++;
        if (placedLoose >= 50) break;
      }
      (stats as any).receipts_replaced = placedLoose;
    } catch {
      /* the next sync tries again */
    }

    // Once a day (the first reading after 07:00 UTC): mail already put with
    // its application but read as nothing under older rules, read again
    // whole by today's reader; only a receipt is filed again, as one
    // (production, 30 Nov: 7 of 119 such read as receipts now, 4
    // applications unconfirmed for want of them). Daily, not every reading:
    // whole messages are the free plan's egress.
    try {
      const at = new Date();
      if (at.getUTCHours() === 7 && at.getUTCMinutes() < 10) {
        const recent = new Date(at.getTime() - 30 * 24 * 3_600_000).toISOString();
        const { data: quiet } = await (supabase.from("emails") as any)
          .select("message_id, from_addr, to_addr, subject, body")
          .eq("direction", "in").eq("category", "other").not("job_id", "is", null)
          .gte("received_at", recent).limit(150);
        let reread = 0;
        for (const r of (quiet ?? []) as any[]) {
          const sender = String(r.from_addr ?? "").trim().toLowerCase();
          if (!sender || sender === ownAddress || sender === String(r.to_addr ?? "").trim().toLowerCase()) continue;
          const v = classifyEmail(r.subject, r.body);
          if (v.category !== "confirmation") continue;
          const { data: put } = await supabase.from("emails")
            .update({ category: "confirmation", confidence: v.confidence, classify_why: v.why })
            .eq("message_id", r.message_id).eq("category", "other").select("message_id");
          if (put?.length) reread++;
        }
        (stats as any).receipts_reread = reread;
      }
    } catch {
      /* tomorrow */
    }

    // Specific free times to offer, where the calendar can be read. Asked
    // once, and only when there is an interview request to answer.
    let offered: string | null = null;
    if (toDraft.some((d) => d.category === "interview" && !d.onlyAuto)) {
      try {
        const { timesToOffer } = await import("@/lib/calendar.server");
        offered = await timesToOffer(supabase, profile ?? {});
      } catch {
        offered = null;
      }
    }

    // Now the replies, for as long as there is time: one deadline for the
    // lot, which no model request is allowed to cross. Out of allowance or
    // out of time, the rest wait for the next reading, not marked as failed.
    const draftDeadline = startedAt + 35_000;
    const guard = await import("@/lib/replyguard.server");
    // The person's switches for automatic replies (replyplan.server.ts), read
    // once, and only where there is something to answer.
    const planner = toDraft.length && !HAS_REPLY_KIND.no ? await import("@/lib/replyplan.server") : null;
    const switches = planner ? await planner.loadSwitches(supabase) : { ready: false, switches: null };
    if (planner && !switches.ready) HAS_REPLY_KIND.no = true;
    for (const d of toDraft) {
      if (draftsLeft <= 0 || Date.now() > draftDeadline - 3_000) break;
      // One reply to one word (replyguard.server.ts): not to a message the
      // conversation has answered since, or that a newer one from the same
      // sender overtook, or where a reply may already have gone. Noted as
      // needing none, with why, so it is not asked about again.
      {
        const rows = await guard.threadRows(supabase, d.m.thread_id);
        const v = guard.mayDraft(d.m, rows ?? [], toDraft.map((x) => x.m).filter((x) => x !== d.m));
        if (!v.ok) {
          await supabase.from("emails").update({ reply_error: `no reply needed: ${v.why}` }).eq("message_id", d.m.message_id).is("reply_draft", null);
          (stats as any).not_drafted = ((stats as any).not_drafted ?? 0) + 1;
          continue;
        }
      }
      // One of the few kinds the person lets go without reading it first,
      // with its switch on: written from fixed sentences and approved here.
      // Otherwise the plan says which kind it was and why it waits, and the
      // reply is a draft for the person as before.
      let plan: import("@/lib/replyplan.server").Plan | null = null;
      if (planner && switches.ready) {
        plan = await planner
          .planReply(supabase, {
            email: { ...d.m, category: d.category, kind: d.kind ?? null, confidence: d.confidence ?? null },
            job: d.job,
            profile,
            switches: switches.switches,
            now: new Date(),
          })
          .catch(() => null);
        if (plan?.auto && plan.draft && HAS_REPLY_BY.no === false) {
          const { error } = await supabase
            .from("emails")
            .update({ reply_draft: plan.draft, reply_state: "approved", reply_by: "auto", reply_kind: plan.kind, reply_plan: planner.storedPlan(plan), reply_error: null })
            .eq("message_id", d.m.message_id)
            .is("reply_draft", null);
          if (!error) {
            stats.drafted++;
            (stats as any).automatic = ((stats as any).automatic ?? 0) + 1;
            continue;
          }
          plan = { ...plan, auto: false, why: "the automatic reply could not be recorded" };
        }
      }
      if (d.onlyAuto) continue;
      draftsLeft--;
      let deferred = false;
      // An interview request the person answers themselves still gets times
      // that are right: inside their stated availability, free on their
      // calendar, held for this employer (replyplan.server.ts), where those
      // can be worked out; otherwise the reply below, as before.
      let timed: string | null = null;
      if (planner && plan?.kind === "scheduling" && !plan.auto) {
        const p = await planner
          .planReply(supabase, {
            email: { ...d.m, category: d.category, kind: d.kind ?? null, confidence: d.confidence ?? null },
            job: d.job,
            profile,
            switches: switches.switches,
            now: new Date(),
            forDraft: true,
          })
          .catch(() => null);
        if (p?.draft) {
          timed = p.draft;
          plan = { ...plan, ...(p.mode ? { mode: p.mode } : {}), ...(p.times ? { times: p.times } : {}), ...(p.ref ? { ref: p.ref } : {}) };
        }
      }
      const draft = timed ?? await draftReply({
        deadline: draftDeadline,
        email: d.m,
        category: d.category,
        job: d.job,
        profile: await (async () => {
          if (d.category !== "interview") return profile ?? {};
          // The owner's marked windows first, held per employer so no two
          // are offered the same hour; then the general free times; then
          // whatever the owner wrote in words.
          let mine: string | null = null;
          try {
            const { timesFromWindows } = await import("@/lib/calendar.server");
            mine = await timesFromWindows(supabase, profile ?? {}, {
              text: `${d.m.subject ?? ""}\n${d.m.body ?? ""}`,
              ref: String(d.job?.id ?? d.m.message_id ?? ""),
            });
          } catch {
            mine = null;
          }
          const say = mine ?? offered;
          return say ? { ...(profile ?? {}), availability: say } : (profile ?? {});
        })(),
        apiKey,
        secondKey,
        // The conversation so far, so the reply follows on from it.
        thread: await (await import("@/lib/thread.server")).threadOf(supabase, d.m.thread_id, d.m.message_id),
        // A message that has waited six hours for a model is drafted plainly
        // rather than held for another day's allowance.
        plainIfSpent: Date.now() - Date.parse(String(d.m.received_at ?? "")) >= 6 * 3_600_000,
      }).catch((e: unknown) => {
        if (e instanceof DraftDeferred) deferred = true;
        return null;
      });
      if (deferred) {
        (stats as any).drafts_waiting = toDraft.length - toDraft.indexOf(d);
        break;
      }
      if (!draft) {
        // Noted, so it is not asked for again. It can still be written by
        // hand from the inbox.
        await supabase.from("emails").update({ reply_error: "no draft was written" }).eq("message_id", d.m.message_id).is("reply_draft", null);
        continue;
      }
      // A reply written here, by a model or plainly, is a draft for the
      // person, whatever their switches: it waits to be read. Only the fixed
      // replies of a kind the person switched on are approved without them
      // (above; replyplan.server.ts). An interview reply used to be approved
      // here under auto-reply alone; no longer.
      const auto = false;
      const state = "draft";
      const kinded = planner && switches.ready && plan?.kind ? { reply_kind: plan.kind, reply_plan: planner.storedPlan(plan, draft) } : {};
      const put = (withOrigin: boolean) =>
        supabase
          .from("emails")
          .update({ reply_draft: draft, reply_state: state, ...(withOrigin ? { reply_by: auto ? "auto" : null } : {}), ...kinded })
          .eq("message_id", d.m.message_id);
      // Whether this write named the column is this write's own: another
      // person's reading, side by side, may learn it is missing meanwhile.
      const named = !HAS_REPLY_BY.no;
      let { error } = await put(named);
      if (error && named && /reply_by/i.test(String(error.message ?? ""))) {
        HAS_REPLY_BY.no = true;
        // Before the column (20261129150000), an approval cannot say it was
        // automatic, so the sender could not hold it: it is left a draft.
        ({ error } = await supabase
          .from("emails")
          .update({ reply_draft: draft, reply_state: "draft" })
          .eq("message_id", d.m.message_id));
      }
      if (!error) stats.drafted++;
    }

    if (dropped.length) {
      await supabase.from("emails").delete().in("message_id", dropped);
      stats.removed = dropped.length;
    }
  }

  // Drafts written while their kind was switched off, untouched since, made
  // automatic once the person switches it on (replyplan.server.ts).
  if (!HAS_REPLY_KIND.no && Date.now() - startedAt < 40_000) {
    try {
      const { upgradeDrafts } = await import("@/lib/replyplan.server");
      const up = await upgradeDrafts(supabase, { most: 4 });
      if (up.upgraded) (stats as any).automatic = ((stats as any).automatic ?? 0) + up.upgraded;
    } catch {
      /* never a reason to stop the reading */
    }
  }

  const newest = messages
    .map((m) => m?.received_at)
    .filter(Boolean)
    .sort()
    .pop();

  await supabase
    .from("email_sync")
    .update({
      last_run_at: new Date().toISOString(),
      last_status: stats.errors ? "partial" : "ok",
      last_error: null,
      seen_count: stats.stored,
      ...(newest ? { last_seen_at: newest } : {}),
    })
    .eq("id", 1);

  return { ok: true as const, ...stats };
}

export async function pendingReplies(supabase: any) {
  // The bridge sends what it is handed, so it is handed only what the
  // conversation rules and the switches allow, each claimed first (as
  // sendApprovedReplies claims), so the panel's own sender cannot send the
  // same reply meanwhile. The bridge's reply_result then says sent or failed;
  // a claim it never answers stays "sending" and is never sent again blind.
  // Consumer Gmail allows 100 recipients a day. Staying well under keeps a
  // runaway loop from burning the quota the whole system depends on.
  const { rows, origin, profile, kinded, switches } = await approvedReplies(supabase, 20);
  const replies: Array<{ id: string; message_id: string; reply_draft: string }> = [];
  for (const row of rows) {
    if (!row.message_id) continue;
    if (await heldOrClaimed(supabase, row, profile, origin, kinded ? { switches } : null)) replies.push({ id: row.id, message_id: row.message_id, reply_draft: row.reply_draft });
  }
  return { replies };
}

/** Approved replies, oldest first, with whether the reply_by column was read and whose switches apply. */
async function approvedReplies(supabase: any, limit: number) {
  const ask = (cols: string) =>
    supabase
      .from("emails")
      .select(cols)
      .eq("reply_state", "approved")
      .not("reply_draft", "is", null)
      .order("received_at", { ascending: true })
      .limit(limit);
  const cols = "id, job_id, message_id, thread_id, from_addr, subject, reply_draft, received_at";
  // Whether the column was asked for is this reading's own: another person's
  // reading, side by side, may learn it is missing meanwhile.
  let origin = !HAS_REPLY_BY.no;
  let kinded = origin && !HAS_REPLY_KIND.no;
  const first = await ask(kinded ? `${cols}, reply_by, reply_kind, reply_plan` : origin ? `${cols}, reply_by` : cols);
  let rows = first.data;
  if (first.error && kinded && /reply_kind|reply_plan/i.test(String(first.error.message ?? ""))) {
    HAS_REPLY_KIND.no = true;
    kinded = false;
    const again = await ask(`${cols}, reply_by`);
    rows = again.data;
    first.error = again.error;
  }
  if (first.error && origin && /reply_by/i.test(String(first.error.message ?? ""))) {
    HAS_REPLY_BY.no = true;
    origin = false;
    kinded = false;
    ({ data: rows } = await ask(cols));
  }
  // Whose switches the engine's own approvals are held to (replyguard.server.ts).
  const { data: profile } = rows?.length
    ? await supabase.from("profile").select("autopilot, auto_reply").limit(1).maybeSingle()
    : { data: null };
  // And, once replies have kinds, the person's switch for each kind.
  let switches: Record<string, boolean> | null = null;
  if (kinded && rows?.some((r: any) => r.reply_by === "auto")) {
    const { loadSwitches } = await import("@/lib/replyplan.server");
    switches = (await loadSwitches(supabase)).switches;
  }
  return { rows: (rows ?? []) as any[], origin, profile, kinded, switches };
}

/**
 * The conversation asked about one approved reply (replyguard.server.ts),
 * read again at this moment so one just sent in the same thread is seen:
 * held back to a draft with why, or claimed for sending (moved out of
 * "approved" in the one statement that checks it is still there, so two
 * callers cannot both win it). True only when claimed.
 */
async function heldOrClaimed(
  supabase: any,
  row: any,
  profile: any,
  origin: boolean,
  kinds: { switches: Record<string, boolean> | null } | null = null,
): Promise<boolean> {
  if (!isReplyable(row.from_addr) || !String(row.reply_draft ?? "").trim()) return false;
  const { maySend, threadRows } = await import("@/lib/replyguard.server");
  const thread = await threadRows(supabase, row.thread_id);
  const by = origin ? (row.reply_by ?? null) : undefined;
  let verdict: { ok: true } | { ok: false; why: string } =
    thread === null
      ? { ok: false as const, why: "the conversation could not be read, so it was not sent" }
      : maySend(row, thread, profile, by, kinds ? { kind: row.reply_kind ?? null, switches: kinds.switches, facts: row.reply_plan?.facts } : undefined);
  // The inbox reading stores no sent mail, so a reply the person wrote in
  // Gmail itself is asked of Gmail: labels and dates only. One that has gone
  // holds every reply; one that cannot be told holds the engine's own.
  if (verdict.ok && row.thread_id) {
    let answered: boolean | null = null;
    try {
      const { answeredInGmail } = await import("@/lib/gmail.server");
      answered = typeof answeredInGmail === "function" ? await answeredInGmail(supabase, row.thread_id, row.received_at) : null;
    } catch {
      answered = null;
    }
    if (answered === true) verdict = { ok: false, why: "answered from Gmail since it arrived" };
    else if (answered === null && by === "auto") verdict = { ok: false, why: "whether it was answered from Gmail could not be told, so it was not sent automatically" };
  }
  if (!verdict.ok) {
    // Back to a draft for the person, with why; never sent from here.
    await supabase
      .from("emails")
      .update({ reply_state: "draft", reply_error: `held: ${verdict.why}`, ...(origin ? { reply_by: null } : {}) })
      .eq("id", row.id)
      .eq("reply_state", "approved");
    return false;
  }
  const { data: claimed } = await supabase
    .from("emails")
    .update({ reply_state: "failed", reply_error: "sending" })
    .eq("id", row.id)
    .eq("reply_state", "approved")
    .select("id");
  return Boolean(claimed?.length);
}

/**
 * Send every reply that has been cleared to go, from the owner's own Gmail.
 *
 * Replies used to leave by one road only: a script in the owner's Google
 * account that asked for them every few minutes. Where that script was never
 * set up, or stopped, an approved reply simply stayed approved — an
 * interview request answered on paper and not in fact. The panel holds the
 * mailbox itself now, so it sends them itself, whenever the mailbox is read.
 *
 * Each reply is claimed before it is sent, by moving it out of "approved" in
 * the one statement that also checks it is still there. Two callers — this
 * and the script, or this twice — cannot both win that, so nothing is sent
 * twice; and a send that dies halfway is left marked as failed, to be looked
 * at, never retried blind.
 *
 * And before the claim, the conversation is asked (replyguard.server.ts):
 * a reply to a message answered since, or overtaken by a newer one from the
 * same sender, or in a thread where a send may already have gone, goes back
 * to being a draft with why; so does one the engine approved by itself once
 * the person's autopilot or auto-reply is off. Never two replies to one word.
 */
export async function sendApprovedReplies(supabase: any): Promise<{ sent: number; failed: number; held: number }> {
  const out = { sent: 0, failed: 0, held: 0 };
  // Well under Gmail's daily ceiling, and a runaway cannot spend it.
  const { rows: waiting, origin, profile, kinded, switches } = await approvedReplies(supabase, 10);
  if (!waiting.length) return out;

  const { sendReply, messageIdHeader } = await import("@/lib/gmail.server");
  for (const row of waiting) {
    // One at a time: each is judged after the one before it has gone.
    // Live START/STOP re-check right before sending an engine-approved reply (fail-closed).
    let liveProfile = profile;
    if (origin && row.reply_by === "auto") {
      const { data: fresh, error: freshErr } = await supabase
        .from("profile")
        .select("autopilot, auto_reply, full_name, resume_text")
        .limit(1)
        .maybeSingle();
      liveProfile = freshErr ? { autopilot: false, auto_reply: false } : fresh;
    }
    if (!(await heldOrClaimed(supabase, row, liveProfile, origin, kinded ? { switches } : null))) {
      if (isReplyable(row.from_addr) && String(row.reply_draft ?? "").trim()) out.held++;
      continue;
    }

    const quoted = await messageIdHeader(supabase, row.message_id).catch(() => null);
    let result: { ok: boolean; error?: string };
    if (row.reply_plan?.attach_resume === true) {
      const { loadMemberResumeAttachment } = await import("@/lib/representative.server");
      const { sendWithAttachment } = await import("@/lib/gmail.server");
      const attachment = await loadMemberResumeAttachment(supabase, row.job_id ?? row.reply_plan?.ref, liveProfile);
      if (!attachment) {
        await supabase
          .from("emails")
          .update({ reply_state: "draft", reply_error: "No member resume available to attach" })
          .eq("id", row.id);
        out.held++;
        continue;
      }
      result = await sendWithAttachment(supabase, {
        to: row.from_addr,
        subject: row.subject || "your message",
        body: row.reply_draft,
        attachment,
        ...(row.thread_id ? { threadId: row.thread_id } : {}),
        ...(quoted ? { messageIdHeader: quoted } : {}),
      }).catch((e: unknown) => ({ ok: false, error: String((e as Error)?.message ?? e) }));
    } else {
      result = await sendReply(supabase, {
        to: row.from_addr,
        subject: row.subject || "your message",
        body: row.reply_draft,
        ...(row.thread_id ? { threadId: row.thread_id } : {}),
        ...(quoted ? { messageIdHeader: quoted } : {}),
      }).catch((e: unknown) => ({ ok: false, error: String((e as Error)?.message ?? e) }));
    }

    await recordReplyResult(supabase, { id: row.id, state: result.ok ? "sent" : "failed", error: result.error ?? "" });
    if (result.ok) out.sent++;
    else out.failed++;
  }
  return out;
}

export async function recordReplyResult(
  supabase: any,
  result: { id?: string; state?: string; error?: string },
) {
  if (!result?.id) return { ok: false as const, error: "result.id required" };

  const sent = result.state === "sent";
  await supabase
    .from("emails")
    .update({
      reply_state: sent ? "sent" : "failed",
      replied_at: sent ? new Date().toISOString() : null,
      reply_error: sent ? null : String(result.error ?? "unknown error").slice(0, 500),
    })
    .eq("id", result.id);

  // A reply that confirmed an interview time, once gone: the time booked for
  // that employer, its other held times let go (replyplan.server.ts).
  if (sent && !HAS_REPLY_KIND.no) {
    try {
      const { data: row } = await supabase.from("emails").select("message_id, reply_kind, reply_plan").eq("id", result.id).maybeSingle();
      if (row?.reply_kind === "scheduling" && row?.reply_plan?.mode === "confirm") {
        const { bookConfirmed } = await import("@/lib/replyplan.server");
        await bookConfirmed(supabase, row);
      }
    } catch {
      /* the booking is a convenience; the reply has gone either way */
    }
  }

  return { ok: true as const };
}

export async function recordSyncError(supabase: any, message: string) {
  await supabase
    .from("email_sync")
    .update({
      last_run_at: new Date().toISOString(),
      last_status: "error",
      last_error: message.slice(0, 500),
    })
    .eq("id", 1);
}
