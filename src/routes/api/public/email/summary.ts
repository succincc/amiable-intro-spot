import { createFileRoute } from "@tanstack/react-router";

/**
 * The day in one email, to the owner's own mailbox.
 *
 * Everything this system does happens while nobody is looking, and until now
 * the only way to know what it had done was to open the panel — or a run log.
 * This writes it down once a day: what was sent, who wrote back, what is
 * stuck and why, and how much is waiting. Call with
 * x-engine-key: <ENGINE_API_KEY>
 *
 *   POST /api/public/email/summary      { "dry": false }
 *   -> { "ok": true, "state": "sent", "sent": 48, "replies": 3, "stuck": 6 }
 *
 * Nothing is sent unless the owner has switched the summary on in settings,
 * and it only ever goes to the connected Gmail account's own address. With
 * "dry": true it is counted and not sent. The reply carries counts, never the
 * text: the caller is a public runner and its log is public too.
 */
const DAY = 24 * 60 * 60_000;

export const Route = createFileRoute("/api/public/email/summary")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { engineKeyOk, unauthorized } = await import("@/lib/enginekey.server");
        if (!engineKeyOk(request.headers)) return unauthorized();
        let b: any = null;
        try {
          b = await request.json();
        } catch {
          /* an empty body is fine */
        }
        const dry = b?.dry === true;

        try {
          const { supabaseAdmin: everybody } = await import("@/integrations/supabase/client.server");
          const { forUser, personFor } = await import("@/lib/scope.server");
          const who = await personFor(everybody, request);
          if (!who) return (await import("@/lib/whofor.server")).nobodyHere(everybody);
          // daily_summary is newer than the generated types.
          const supabaseAdmin = forUser(everybody, who);

          const { data: profile } = await supabaseAdmin.from("profile").select("daily_summary").eq("id", 1).maybeSingle();
          const on = profile?.daily_summary === true;
          if (!on && !dry) return Response.json({ ok: true, state: "off" });

          const since = new Date(Date.now() - DAY).toISOString();
          const [sent, replies, stuck, ready, review, followUps, questions] = await Promise.all([
            supabaseAdmin.from("jobs").select("company,title,ats,applied_at,apply_mode").gte("applied_at", since).order("applied_at", { ascending: false }).limit(400),
            supabaseAdmin.from("emails").select("from_addr,subject,category,received_at,reply_state").eq("direction", "in").gte("received_at", since).order("received_at", { ascending: false }).limit(200),
            supabaseAdmin.from("jobs").select("company,help_reason").eq("status", "needs_help").limit(400),
            supabaseAdmin.from("jobs").select("id", { count: "exact", head: true }).eq("status", "queued"),
            supabaseAdmin.from("jobs").select("id", { count: "exact", head: true }).eq("status", "review"),
            supabaseAdmin.from("outreach").select("id", { count: "exact", head: true }).eq("state", "sent").gte("sent_at", since),
            supabaseAdmin.from("answers").select("id", { count: "exact", head: true }).eq("confirmed", false).eq("answer", ""),
          ]);

          // The week's booked interviews, and how the month has been answered.
          const coming: Array<{ when: string; what: string }> = [];
          let month: { sent: number; interviews: number; offers: number; rejected: number; byYou?: number } | undefined;
          try {
            const { cleanHolds } = await import("@/lib/availability");
            const { sayWhen } = await import("@/lib/moments");
            // The profile has no time zone column (schemacheck.mjs): asking for one
            // failed the request, and the week's interviews were never listed.
            const { data: p } = await supabaseAdmin.from("profile").select("interview_holds").eq("id", 1).maybeSingle();
            const zone = "America/New_York";
            const now = new Date();
            const booked = cleanHolds(p?.interview_holds, now)
              .filter((h) => h.state === "booked" && new Date(h.start).getTime() < now.getTime() + 7 * DAY)
              .sort((a, b) => a.start.localeCompare(b.start));
            const ids = booked.map((h) => h.ref).filter((r) => /^[0-9a-f-]{36}$/i.test(r));
            const { data: named } = ids.length ? await supabaseAdmin.from("jobs").select("id, title, company").in("id", ids) : { data: [] };
            for (const h of booked) {
              const j = (named ?? []).find((x: any) => x.id === h.ref);
              coming.push({ when: sayWhen(new Date(h.start), zone), what: j ? `${j.title} at ${j.company}` : "an interview" });
            }
            const since30 = new Date(Date.now() - 30 * DAY).toISOString();
            // ApplyNow's own sends: an application the person made
            // themselves (apply_mode by_hand), or one found already with the
            // employer, is not counted as sent, nor its answer as a conversion.
            const count = (status?: string) => {
              const q = supabaseAdmin.from("jobs").select("id", { count: "exact", head: true }).gte("applied_at", since30).or("apply_mode.is.null,apply_mode.not.in.(by_hand,found_applied)");
              return status ? q.eq("status", status) : q;
            };
            const [all, iv, of, rj, mine] = await Promise.all([
              count(), count("interview"), count("offer"), count("rejected"),
              supabaseAdmin.from("jobs").select("id", { count: "exact", head: true }).gte("applied_at", since30).eq("apply_mode", "by_hand"),
            ]);
            month = { sent: all.count ?? 0, interviews: iv.count ?? 0, offers: of.count ?? 0, rejected: rj.count ?? 0, byYou: mine.count ?? 0 };
          } catch {
            /* the summary goes out without them */
          }

          // gen/assess: every assessment record, portal stop and invitation, each in one of six categories
          // (assesscat.ts): what ApplyNow completed or is processing, what waits on the employer, what needs the
          // person (with the direct link), what failed, what expired or repeats. The list below is the fallback.
          let assessmentGroups: string[] | undefined;
          try {
            const { readAssessmentCategories } = await import("@/lib/assesscat.server");
            const { categoryLines } = await import("@/lib/assesscat");
            const cat = await readAssessmentCategories(supabaseAdmin);
            if (cat.items.length) assessmentGroups = categoryLines(cat.items);
          } catch {
            assessmentGroups = undefined;
          }
          // Assessments, gathered from both places they are asked for.
          const assessments: Array<{ what: string; due?: string | null; link?: string | null }> = [];
          if (!assessmentGroups) {
            try {
              const { deadlineIn } = await import("@/lib/moments");
              const [mail, parked] = await Promise.all([
                supabaseAdmin.from("emails").select("subject, body, from_addr, job_id, received_at").eq("moment", "assessment").gte("received_at", new Date(Date.now() - 21 * DAY).toISOString()).order("received_at", { ascending: false }).limit(20),
                supabaseAdmin.from("jobs").select("id, title, company, apply_url, url").eq("status", "needs_help").eq("help_reason", "assessment").limit(20),
              ]);
              const seen = new Set<string>();
              for (const j of parked.data ?? []) {
                seen.add(j.id);
                assessments.push({ what: `${j.title} at ${j.company} (on the employer's portal)`, link: j.apply_url ?? j.url });
              }
              for (const m of mail.data ?? []) {
                if (m.job_id && seen.has(m.job_id)) continue;
                const link = (String(m.body ?? "").match(/https?:\/\/[^\s<>"')\]]+/) ?? [])[0] ?? null;
                assessments.push({ what: String(m.subject ?? m.from_addr ?? "an assessment"), due: deadlineIn(m.body), link });
              }
            } catch {
              /* the summary goes out without them */
            }
          }

          // What cannot wait and is still open (urgent.server.ts), once notices
          // are live: only rows the pass has told or shown are listed, so a
          // database that only records lists none.
          const waiting: Array<{ who: string; asked: string; action: string; due?: string | null; link?: string | null }> = [];
          try {
            const { data: open } = await supabaseAdmin.from("urgent_notices").select("kind, asked, action, link, due_text, job_id, received_at").eq("state", "open").eq("mode", "live").order("received_at", { ascending: true }).limit(12);
            const ids = [...new Set((open ?? []).map((n: any) => n.job_id).filter(Boolean))];
            const { data: named } = ids.length ? await supabaseAdmin.from("jobs").select("id, company").in("id", ids) : { data: [] };
            for (const n of open ?? []) {
              if (n.kind === "assessment") continue; // listed with the assessments above
              waiting.push({ who: (named ?? []).find((j: any) => j.id === n.job_id)?.company ?? "An employer", asked: String(n.asked ?? ""), action: String(n.action ?? ""), due: n.due_text ?? null, link: n.link ?? null });
            }
          } catch {
            /* the summary goes out without them */
          }

          // cert/assess: with "Never show me assessments" on, the month's count of applications set aside (counts only).
          let setAside30: number | undefined;
          try {
            const nv = await supabaseAdmin.from("profile").select("assess_never_show").eq("id", 1).maybeSingle();
            if (!nv.error && nv.data?.assess_never_show === true) {
              const { setAsideCount } = await import("@/lib/assesspolicy.server");
              setAside30 = await setAsideCount(supabaseAdmin, new Date(Date.now() - 30 * DAY).toISOString());
            }
          } catch {
            setAside30 = undefined;
          }
          const { composeSummary } = await import("@/lib/summary");
          const made = composeSummary({
            coming,
            assessments,
            ...(assessmentGroups ? { assessmentGroups } : {}),
            ...(setAside30 ? { setAside30 } : {}),
            waiting,
            ...(month ? { month } : {}),
            sent: sent.data ?? [],
            replies: replies.data ?? [],
            stuck: stuck.data ?? [],
            ready: ready.count ?? 0,
            review: review.count ?? 0,
            followUps: followUps.count ?? 0,
            questions: questions.count ?? 0,
          });
          const counts = {
            // ApplyNow's own; the person's own applications are apart.
            sent: (sent.data ?? []).filter((r: any) => r.apply_mode !== "by_hand" && r.apply_mode !== "found_applied").length,
            appliedByPerson: (sent.data ?? []).filter((r: any) => r.apply_mode === "by_hand").length,
            replies: (replies.data ?? []).length,
            stuck: (stuck.data ?? []).length,
            ready: ready.count ?? 0,
            review: review.count ?? 0,
          };
          if (dry) return Response.json({ ok: true, state: on ? "dry" : "dry (switched off)", ...counts });

          const { sendToSelf } = await import("@/lib/gmail.server");
          const out = await sendToSelf(supabaseAdmin, made.subject, made.body);
          if (!out.ok) return Response.json({ ok: false, state: "failed", error: out.error, ...counts }, { status: 502 });
          return Response.json({ ok: true, state: "sent", ...counts });
        } catch (e) {
          return Response.json({ ok: false, error: String((e as Error)?.message ?? e).slice(0, 200) }, { status: 500 });
        }
      },
    },
  },
});
