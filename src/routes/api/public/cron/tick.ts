import { createFileRoute } from "@tanstack/react-router";

/**
 * "Anything due?" — asked every few minutes, by the engine alone.
 *
 * Asked once an hour by the watch job on GitHub, which keeps the time for
 * the whole system. (The database asked every five minutes for one
 * afternoon; a timer inside the database never lets it sleep, and it is
 * billed for the hours it is awake. That timer is gone.) Each time, two
 * things are considered:
 *
 *   mail   at most once in fifty minutes: read the mailbox, draft what needs
 *          a reply, and send the replies that have been cleared to go.
 *   watch  at most every half hour: wake the job on GitHub that starts
 *          whatever else has come round, in case its own chain has broken.
 *   calls  at most every half hour, and only for a user who has connected
 *          their own phone and voice accounts: read back the calls already
 *          made, place the few that are due.
 *   health at most once in fifty minutes: is the mailbox being read, are
 *          rounds running, is anything going out. The owner is emailed
 *          when the answer changes.
 *
 * Only the engine may ask (30 Nov 2026): every request must carry the
 * engine's shared key in `x-engine-key` (ENGINE_API_KEY, the same key every
 * other engine route asks for; enginekey.server.ts), and one without it is
 * answered 401 before anything is read, sent or woken. It used to take
 * anybody's request, which could make the panel read mailboxes, place due
 * calls and wake the GitHub job. Each thing is still claimed in the database
 * before it is done — "mail, if it was last done more than fifty minutes
 * ago" — in a single statement, so callers at once get one reading between
 * them, and nothing comes back but which were done and a few counts.
 *
 *   GET or POST /api/public/cron/tick   (header x-engine-key)
 *   -> { "ok": true, "mail": "done" | "not due" | "failed", "watch": … }
 *   -> 401 { "ok": false, "error": "unauthorized" } without the key
 */
// Every half hour, at the owner's asking: an invitation is answered inside
// thirty minutes. Each read wakes the database, which is billed for the
// hours it is awake, so this is as often as it goes.
const MAIL_EVERY_MIN = 25;
const WATCH_EVERY_MIN = 25;

/** Take the turn, if it has come round. True for exactly one caller. */
async function claim(supabase: any, name: string, everyMin: number): Promise<boolean> {
  const cutoff = new Date(Date.now() - everyMin * 60_000).toISOString();
  const { data, error } = await supabase
    .from("heartbeat")
    .update({ at: new Date().toISOString() })
    .eq("name", name)
    .lt("at", cutoff)
    .select("name");
  if (error) throw new Error(error.message);
  return (data?.length ?? 0) > 0;
}

/** The shared employer list copied to every member: at most this often. */
const CATALOGUE_EVERY_MIN = 360;

/**
 * claim, for a turn whose heartbeat row may not exist yet: the first caller
 * makes the row, taken now; a second gets the key's conflict and is told no.
 */
async function due(supabase: any, name: string, everyMin: number): Promise<boolean> {
  if (await claim(supabase, name, everyMin)) return true;
  const { error } = await supabase.from("heartbeat").insert({ name, at: new Date().toISOString() });
  return !error;
}

/**
 * Who is asking, and how long they will wait.
 *
 * The outside timer that keeps the rounds turning gives a request thirty
 * seconds and then hangs up, and a request whose caller has hung up is ended
 * by the host. A reading of the mailbox takes about forty. So the timer's
 * call took the mailbox's turn — one statement, at once — began the reading,
 * and was cut off partway: nothing recorded, no error, and the turn spent, so
 * the runner that would have waited was told "not due". The mailbox read as
 * hours stale while its turn was being taken every half hour.
 *
 * A caller now says whether it will wait. One that does not is given only
 * the quick thing, waking the round; the mailbox, the health check and the
 * calls are left for a caller that will — the runner the round starts.
 *
 *   patient: this caller waits; the slow turns may be taken.
 *   rest:    the turn was taken a moment ago and ran out of room before
 *            everyone was reached; carry on with whoever has waited longest.
 */
type Asking = { patient: boolean; rest: boolean; group?: import("@/lib/shard").Shard | null };

async function tick(asking: Asking = { patient: false, rest: false }) {
  const out: { ok: boolean; mail: string; watch: string; holds?: string; health?: string; calls?: string; people?: string; group?: string; counts?: { read: number; stored?: number; drafted?: number; sent?: number; failed?: number; told?: number; booked?: number } } = {
    ok: true,
    mail: "not due",
    watch: "not due",
  };
  let supabase: any;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // heartbeat is newer than the generated types.
    supabase = supabaseAdmin as any;
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message ?? e).slice(0, 120) };
  }

  // Logins follow the owner's answers (accesshold.server.ts, deep scan of
  // 6c993ac): held until approved, held again when denied. Counts only. Once
  // a turn: a call carrying on with the rest (a shard) does not do it again.
  if (!asking.rest) {
    try {
      const { syncHolds } = await import("@/lib/accesshold.server");
      const h = await syncHolds(supabase, supabase.auth.admin);
      out.holds = `${h.ok ? "in line" : "not all in line"}: held ${h.held}, released ${h.released}, failed ${h.failed}`;
    } catch {
      out.holds = "not checked";
    }
  }

  // The watch first: it is one quick request, and must not wait behind a
  // slow mailbox.
  try {
    if (!asking.rest && (await claim(supabase, "watch", WATCH_EVERY_MIN))) {
      const token = process.env["GITHUB_TOKEN"];
      const repo = process.env["GITHUB_REPO"];
      if (!token || !repo) {
        out.watch = "no GitHub connection in the panel";
      } else {
        const res = await fetch(`https://api.github.com/repos/${repo}/dispatches`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "Content-Type": "application/json",
            "User-Agent": "ApplyNow",
          },
          body: JSON.stringify({ event_type: "tick" }),
          signal: AbortSignal.timeout(15_000),
        });
        out.watch = res.status === 204 ? "woken" : `GitHub answered ${res.status}`;
      }
    }
  } catch (e) {
    out.watch = `failed: ${String((e as Error)?.message ?? e).slice(0, 80)}`;
  }

  // Everyone with a workspace: the owner first, then whoever's mailbox has
  // waited longest. Each is done with a client that can see only that
  // person's rows. A pass that runs short of time stops between people; the
  // ones it did not reach are first in line next time.
  const everybody = supabase;
  const began = Date.now();
  const ROOM_MS = asking.patient ? 40_000 : 25_000;
  // A mailbox read within these minutes is not read again by a call that is
  // only carrying on with the rest.
  const FRESH_MS = 20 * 60_000;
  let people: string[] = [];
  let forUser: (admin: any, uid: string) => any = () => everybody;
  try {
    const scope = await import("@/lib/scope.server");
    forUser = scope.forUser;
    people = await scope.everyone(everybody);
    // Whatever the shared list of employers has gained is copied into each
    // person's own list of boards to read. Not cheap (6 Dec 2026): it weighs
    // every shared employer against every member, and it ran on every call,
    // up to 49 a clock run with the mailbox shards, on a database whose disk
    // budget had already run out once; the database fell over that night.
    // Now at most once in six hours, never on a shard's call. A new member is
    // given the whole list when their workspace is made (make_workspace).
    if (people.length > 1 && !asking.rest && (await due(everybody, "catalogue", CATALOGUE_EVERY_MIN).catch(() => false))) {
      await everybody.rpc("catalogue_sync").then(() => undefined, () => undefined);
    }
  } catch (e) {
    return { ok: false, error: `could not tell whose turn it is: ${String((e as Error)?.message ?? e).slice(0, 80)}` };
  }

  /** One person's mailbox: read, filed, answered, and the person told what needs them. */
  const mailFor = async (supabase: any) => {
      let redraftSaid = "";
      const { fetchMessages } = await import("@/lib/gmail.server");
      const { ingestMessages, sendApprovedReplies } = await import("@/lib/email.server");
      // Each step is written down before it is taken. A reading the host
      // ends partway raises no error anywhere: the turn was taken, nothing
      // was recorded, and the mailbox simply read as stale — for six hours,
      // once. The step it stopped on is what says why.
      const step = async (what: string) => {
        try {
          await supabase.from("email_sync").update({ last_status: what }).eq("id", 1);
        } catch {
          /* a note, never a reason to stop */
        }
      };
      await step("reading: asking Gmail");
      const messages = await fetchMessages(supabase, "in:inbox newer_than:6h", 30);
      await step(`reading: filing ${messages.length}`);
      const counts: { read: number; stored?: number; drafted?: number; sent?: number; failed?: number; told?: number; booked?: number } = { read: messages.length };
      if (messages.length) {
        const r: any = await ingestMessages(supabase, messages);
        counts.stored = r?.stored ?? 0;
        counts.drafted = r?.drafted ?? 0;
        try {
          const { harvestAlerts, recordBoardApplications } = await import("@/lib/alerts.server");
          await harvestAlerts(supabase, messages);
          // Applications a board says were sent on the board itself.
          await recordBoardApplications(supabase, messages);
        } catch {
          /* the employers named in alerts are a bonus, never a reason to fail */
        }
      } else {
        // An empty inbox was still read: say so, or a quiet night looks to
        // the health check like a mailbox nobody is reading.
        await ingestMessages(supabase, []);
      }
      // Replies that were never written, tried once more where the thread
      // still asks for one (redraft.server.ts); left as drafts, never sent.
      try {
        await step("reading: replies tried again");
        const { redraftHeld } = await import("@/lib/redraft.server");
        const again = await redraftHeld(supabase, { deadline: Date.now() + 15_000, most: 4 });
        if (again.drafted) counts.drafted = (counts.drafted ?? 0) + again.drafted;
        // Said in the mailbox's own status line, which verify.mjs reads.
        // Always said, so "none held" can be told from a retry that never ran.
        redraftSaid = again.looked
          ? ` (replies tried again: ${again.drafted} drafted${again.plain ? ` (${again.plain} plainly)` : ""}, ${Object.values(again.skipped).reduce((a, b) => a + b, 0)} needing none, ${again.waiting} waiting${Object.keys(again.whyWaiting).length ? `: ${Object.entries(again.whyWaiting).map(([k, n]) => `${n} ${k}`).join(", ")}` : ""})`
          : " (replies tried again: none held)";
      } catch (e) {
        // Never a reason to stop the mail, but said: it is the only trace.
        redraftSaid = ` (replies tried again: stopped: ${String((e as Error)?.message ?? e).replace(/[\w.+-]+@[\w.-]+/g, "[address]").slice(0, 60)})`;
      }
      await step("reading: checking what was filed as an interview");
      // Mail filed under interviews by an older reading is read again by
      // the current one, so a receipt that was called an interview stops
      // being one. Only ever from "interview" to something lesser.
      try {
        const { classifyEmail } = await import("@/lib/classify.server");
        const { data: filed } = await supabase
          .from("emails")
          .select("message_id, subject, body, reply_state")
          .eq("category", "interview")
          .order("received_at", { ascending: false })
          .limit(200);
        for (const e of filed ?? []) {
          const now = classifyEmail(e.subject, e.body).category;
          if (now === "interview") continue;
          // A reply drafted to a receipt is withdrawn with the label, unless
          // it has already gone or been approved by the owner.
          const withdraw = e.reply_state !== "sent" && e.reply_state !== "approved";
          await supabase
            .from("emails")
            .update(withdraw ? { category: now, reply_draft: null, reply_state: "none" } : { category: now })
            .eq("message_id", e.message_id);
        }
      } catch {
        /* tidying the labels never stops the mail */
      }
      await step("reading: sending approved replies");
      const replies = await sendApprovedReplies(supabase);
      counts.sent = replies.sent;
      counts.failed = replies.failed;
      // The few messages the owner has to know about: an interview with a
      // time on it, a link to pick one, an assessment, an offer.
      try {
        await step("reading: telling the owner what needs them");
        const { tellOwner } = await import("@/lib/moments.server");
        const told = await tellOwner(supabase);
        counts.told = told.told;
        counts.booked = told.booked;
      } catch {
        /* telling the owner never stops the mail; it is tried again next hour */
      }
      // The few messages that cannot wait (urgent.server.ts): an interview
      // request, a link to pick a time, a deadline. Each recorded once and
      // settled against the conversation; told at once and reminded (twice at
      // most) only once the database's own switch says notices are live.
      // Until then it only records, for the reporter to measure. Counts only.
      try {
        await step("reading: what cannot wait");
        const { runUrgent } = await import("@/lib/urgent.server");
        const urgent = await runUrgent(supabase);
        if (urgent.recorded || urgent.noticed || urgent.reminded || urgent.acted) (counts as Record<string, number>)["urgent"] = urgent.recorded + urgent.noticed + urgent.reminded + urgent.acted;
      } catch {
        /* never a reason to stop the mail; tried again at the next reading */
      }
      // Each open assessment moved on: completed, reminded once, or expired.
      try {
        await step("reading: moving assessments on");
        const { assessmentsMoveOn } = await import("@/lib/moments.server");
        const moved = await assessmentsMoveOn(supabase);
        if (moved.completed || moved.reminded || moved.expired) (counts as Record<string, number>)["assessments"] = moved.completed + moved.reminded + moved.expired;
      } catch {
        /* never a reason to stop the mail */
      }
      // The assessment agent (assessagent.server.ts): what each one is, what
      // the employer permits in writing, who does it, a brief, done or not,
      // and the application waiting on it resumed. Counts only.
      try {
        await step("reading: the assessment agent");
        const { runAssessmentAgent } = await import("@/lib/assessagent.server");
        const agent = await runAssessmentAgent(supabase);
        if (agent.queued || agent.completed || agent.resumed || agent.reminded) (counts as Record<string, number>)["assessment_agent"] = agent.queued + agent.completed + agent.resumed + agent.reminded;
      } catch {
        /* never a reason to stop the mail */
      }
      await step(`ok${redraftSaid}`);
      return counts;
  };

  try {
    if (asking.patient && (asking.rest || (await claim(everybody, "mail", MAIL_EVERY_MIN)))) {
      let done = 0;
      let skipped = 0;
      let firstFailure: string | null = null;
      // Carrying on, several callers may read at once, each its own group of
      // people (shard.ts), so that thirty mailboxes are read in the time of
      // a few rather than one after another.
      const { inShard } = await import("@/lib/shard");
      const mine = asking.rest ? inShard(people, asking.group ?? null) : people;
      for (const uid of mine) {
        if (done > 0 && Date.now() - began > ROOM_MS) break;
        if (asking.rest) {
          // Carrying on: whoever was read a moment ago is passed over.
          try {
            const { data: was } = await forUser(everybody, uid).from("email_sync").select("last_run_at").eq("id", 1).maybeSingle();
            if (was?.last_run_at && Date.now() - Date.parse(was.last_run_at) < FRESH_MS) {
              skipped++;
              continue;
            }
          } catch {
            /* not knowing is no reason to pass anybody over */
          }
        }
        try {
          const counts = await mailFor(forUser(everybody, uid));
          // The counts reported are the first person's, as they always were.
          if (done === 0) out.counts = counts;
        } catch (e) {
          // A mailbox that could not be read says so on its own record, where
          // its person and the health check can see it. It used to be said
          // only to whichever caller happened to take the turn — and when it
          // was the first person's, nobody after them was read at all: one
          // mailbox went five hours unread behind "mail: not due".
          const why = String((e as Error)?.message ?? e).replace(/[\w.+-]+@[\w.-]+/g, "[address]").slice(0, 300);
          if (done === 0) firstFailure = why;
          try {
            await forUser(everybody, uid).from("email_sync").update({ last_status: "failed", last_error: why }).eq("id", 1);
          } catch {
            /* the note is a courtesy; the next person is still read */
          }
        }
        done++;
      }
      out.mail = firstFailure ? `failed: ${firstFailure.slice(0, 80)}` : "done";
      if (people.length > 1) out.people = `${done + skipped} of ${mine.length}`;
      if (asking.rest && asking.group) out.group = `${asking.group.shard + 1} of ${asking.group.shards}`;
    }
  } catch (e) {
    out.mail = `failed: ${String((e as Error)?.message ?? e).slice(0, 80)}`;
  }

  // Its own turn, so that a mailbox that cannot be read — the commonest
  // thing to go wrong — does not also silence the check that would say so.
  try {
    if (asking.patient && !asking.rest && (await claim(everybody, "health", MAIL_EVERY_MIN))) {
      const { healthCheck } = await import("@/lib/moments.server");
      let first = true;
      for (const uid of people) {
        if (!first && Date.now() - began > ROOM_MS) break;
        const h = await healthCheck(forUser(everybody, uid)).catch((e) => {
          if (first) throw e;
          return null;
        });
        if (first && h) out.health = h.problems ? `${h.problems} to look at${h.emailed ? ", owner told" : ""}` : "well";
        first = false;
      }
    }
  } catch (e) {
    out.health = `failed: ${String((e as Error)?.message ?? e).slice(0, 80)}`;
  }
  // Calls, where the user has connected their own accounts and switched
  // them on. Every round, because a call placed last round is read back on
  // this one; without the accounts it is one small read and nothing more.
  try {
    if (asking.patient && !asking.rest && (await claim(everybody, "calls", WATCH_EVERY_MIN))) {
      const { runCalls } = await import("@/lib/dial.server");
      const c = { state: "off", placed: 0, read: 0, booked: 0 };
      let first = true;
      for (const uid of people) {
        if (!first && Date.now() - began > ROOM_MS) break;
        const one = await runCalls(forUser(everybody, uid)).catch((e) => {
          if (first) throw e;
          return null;
        });
        if (one) {
          if (first || (c.state === "off" && one.state !== "off")) c.state = one.state;
          c.placed += one.placed;
          c.read += one.read;
          c.booked += one.booked;
        }
        first = false;
      }
      out.calls = c.state === "off" && !c.read ? "off" : `${c.state}: ${c.placed} placed, ${c.read} read back${c.booked ? `, ${c.booked} time(s) sent to the owner` : ""}`;
    }
  } catch (e) {
    out.calls = `failed: ${String((e as Error)?.message ?? e).slice(0, 80)}`;
  }
  return out;
}

export const Route = createFileRoute("/api/public/cron/tick")({
  server: {
    handlers: {
      // Only with the engine's key, checked before anything else is touched.
      // A plain visit with it is not patient.
      GET: async ({ request }) => {
        const { engineKeyOk, unauthorized } = await import("@/lib/enginekey.server");
        if (!engineKeyOk(request.headers)) return unauthorized();
        return Response.json(await tick());
      },
      POST: async ({ request }) => {
        const { engineKeyOk, unauthorized } = await import("@/lib/enginekey.server");
        if (!engineKeyOk(request.headers)) return unauthorized();
        let said: { patient?: unknown; rest?: unknown } = {};
        try {
          said = ((await request.json()) as typeof said) ?? {};
        } catch {
          said = {};
        }
        const { shardFrom } = await import("@/lib/shard");
        return Response.json(
          await tick({
            patient: said.patient === true,
            rest: said.patient === true && said.rest === true,
            group: shardFrom(said as { shard?: unknown; shards?: unknown }),
          }),
        );
      },
    },
  },
});
