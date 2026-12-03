import { createFileRoute } from "@tanstack/react-router";

/**
 * Send one follow-up email after an application, with the resume attached.
 *
 * The outreach job runs on a GitHub runner: it finds the address the
 * employer publishes and writes the note. Sending needs the owner's Gmail,
 * which only the panel holds, so it asks here. Call with
 * x-engine-key: <ENGINE_API_KEY>
 *
 *   POST /api/public/email/outreach
 *   { "job_id": "…", "company": "…", "to": "careers@employer.com",
 *     "found_on": "https://employer.com/contact", "subject": "…", "body": "…",
 *     "attachment": { "filename": "…_Resume.pdf", "base64": "…" },
 *     "dry": false }
 *   -> { "ok": true, "state": "sent" }
 *
 * This is the gate, not the runner. Whatever is asked for, nothing is sent
 * unless the owner has switched follow-up emails on and their autopilot is
 * on, no note to the employer is being sent at this moment, the employer has not
 * been written to in the last thirty days, and today's count is under the
 * limit. With "dry": true the note is recorded and not sent. With
 * "preview": true it is sent to the owner's own mailbox instead of the
 * employer's, so it can be read exactly as it would arrive.
 */
const DAILY_LIMIT = 25;
const PER_EMPLOYER_DAYS = 30;

// Addresses that are not for this, whoever publishes them.
const NEVER =
  /^(no-?reply|do-?not-?reply|donotreply|mailer-daemon|postmaster|abuse|security|privacy|legal|dmca|compliance|ethics|press|media|pr|investors?|ir|billing|invoices?|accounts?(payable|receivable)?|sales|orders?|webmaster|unsubscribe|accessibility|accommodations?)@/i;

export const Route = createFileRoute("/api/public/email/outreach")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { engineKeyOk, unauthorized } = await import("@/lib/enginekey.server");
        if (!engineKeyOk(request.headers)) return unauthorized();

        let b: any = null;
        try {
          b = await request.json();
        } catch {
          /* handled below */
        }
        // The employer's name and the subject are taken from the person's own application below,
        // never from the caller (outreachgate.ts).
        let company = String(b?.company ?? "").trim().slice(0, 200);
        const to = String(b?.to ?? "").trim().toLowerCase();
        let subject = String(b?.subject ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, 200);
        const body = String(b?.body ?? "").trim().slice(0, 6000);
        const dry = b?.dry === true;
        // At most one address copied, held to the same rules as the first.
        const ccRaw = String(b?.cc ?? "").trim().toLowerCase();
        const cc =
          ccRaw && ccRaw !== to && /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(ccRaw) && !NEVER.test(ccRaw)
            ? ccRaw
            : null;
        const file = b?.attachment;
        if (!body) {
          return Response.json({ ok: false, error: "a note is required" }, { status: 400 });
        }
        if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(to) || NEVER.test(to)) {
          return Response.json({ ok: false, error: "not an address this is sent to" }, { status: 400 });
        }

        try {
          const { supabaseAdmin: everybody } = await import("@/integrations/supabase/client.server");
          const { forUser, personFor } = await import("@/lib/scope.server");
          const who = await personFor(everybody, request);
          if (!who) return (await import("@/lib/whofor.server")).nobodyHere(everybody);
          // The outreach table is newer than the generated types.
          const supabaseAdmin = forUser(everybody, who);
          const fields = (state: string, reason: string | null) => ({
            job_id: b?.job_id ?? null,
            company,
            to_addr: cc ? `${to}, ${cc}` : to,
            found_on: String(b?.found_on ?? "").slice(0, 300) || null,
            subject,
            body,
            state,
            reason,
            sent_at: state === "sent" ? new Date().toISOString() : null,
          });
          const record = async (state: string, reason: string | null) => {
            await supabaseAdmin.from("outreach").insert(fields(state, reason));
          };

          // The panel's own decision (outreachgate.ts): the application, the employer, the
          // address, the text and the file, each checked here against this person's records.
          const { authorizeOutreach, refusedNote } = await import("@/lib/outreachgate");
          const jobId = typeof b?.job_id === "string" && /^[0-9a-f-]{36}$/i.test(b.job_id) ? b.job_id : null;
          // With the send's own evidence (press, receipt, by hand): outreachgate.ts sendConfirmed.
          // A database older than those columns answers an error: the note is then refused
          // ("no application"), never sent on status alone.
          const { data: job } = jobId
            ? await supabaseAdmin.from("jobs").select("id, company, title, status, url, apply_url, submitted_at, confirmed_at, apply_mode").eq("id", jobId).maybeSingle()
            : { data: null };
          const named = String(job?.company ?? "").replace(/[\\%_]/g, (c: string) => `\\${c}`);
          const [{ data: boards }, { data: found }, { data: mine }, { data: before }] = await Promise.all([
            named ? supabaseAdmin.from("companies").select("careers_url").ilike("name", named).limit(5) : Promise.resolve({ data: [] }),
            named ? supabaseAdmin.from("company_candidates").select("careers_url").ilike("name", named).limit(5) : Promise.resolve({ data: [] }),
            supabaseAdmin.from("profile").select("*").eq("id", 1).maybeSingle(),
            jobId ? supabaseAdmin.from("outreach").select("id").eq("job_id", jobId).in("state", ["sent", "sending"]).limit(1) : Promise.resolve({ data: [] }),
          ]);
          const { ownAddress: whoAmI } = await import("@/lib/gmail.server");
          const myAddress = await whoAmI(supabaseAdmin).catch(() => null);
          const p: Record<string, unknown> = (mine as Record<string, unknown> | null) ?? {};
          let head = "";
          let bytes = 0;
          try {
            const raw = String(file?.base64 ?? "");
            bytes = Math.floor((raw.length * 3) / 4);
            head = atob(raw.slice(0, 16)).slice(0, 8);
          } catch {
            /* not a file */
          }
          const verdict = authorizeOutreach({
            job: (job as never) ?? null,
            to,
            cc,
            foundOn: String(b?.found_on ?? "") || null,
            body,
            fileHead: head,
            fileBytes: bytes,
            knownSites: [...(boards ?? []), ...(found ?? [])].map((r: { careers_url?: string | null }) => r.careers_url ?? null),
            ownAddresses: [myAddress, p["email"]].filter((x): x is string => typeof x === "string"),
            ownLinks: Object.entries(p)
              .filter(([k, v]) => typeof v === "string" && /linkedin|portfolio|website|github|url|link/i.test(k))
              .map(([, v]) => String(v)),
            alreadyForJob: (before ?? []).length > 0,
          });
          if (!verdict.ok) {
            await record("skipped", `refused by the panel: ${verdict.why}`.slice(0, 200));
            return refusedNote("skipped", verdict.why);
          }
          company = verdict.company;
          subject = verdict.subjectFor(String(p["full_name"] ?? ""));

          if (dry) {
            await record("dry", "written, not sent");
            return Response.json({ ok: true, state: "dry" });
          }

          // A preview goes to the owner's own mailbox and nowhere else: the
          // note exactly as the employer would get it, resume attached, to
          // read before the switch is turned on. It needs no switch and
          // counts against no limit, because nobody else receives it.
          if (b?.preview === true) {
            if (!file?.base64 || String(file.base64).length > 4_000_000) {
              return Response.json({ ok: false, error: "a resume file is required" }, { status: 400 });
            }
            const { sendWithAttachment, ownAddress } = await import("@/lib/gmail.server");
            const me = await ownAddress(supabaseAdmin);
            if (!me) return Response.json({ ok: false, error: "Gmail is not connected" });
            const sent = await sendWithAttachment(supabaseAdmin, {
              to: me,
              subject: `[preview — would go to ${to}${cc ? `, cc ${cc}` : ""}] ${subject}`.slice(0, 240),
              body,
              attachment: {
                filename: String(file.filename ?? "Resume.pdf"),
                mime: "application/pdf",
                base64: String(file.base64),
              },
            });
            await record("dry", sent.ok ? "preview sent to the owner's own mailbox" : `preview failed: ${sent.error ?? "unknown"}`);
            return Response.json({ ok: sent.ok, state: sent.ok ? "preview" : "failed", error: sent.error });
          }

          // Sending to an employer needs its own key (OUTREACH_SEND_KEY), not the engine's alone:
          // unset, nothing is sent to anybody but the person themselves.
          const { unsealAllowed: keyMatches } = await import("@/lib/sealscope.server");
          if (!keyMatches(request.headers.get("x-outreach-key"), process.env["OUTREACH_SEND_KEY"])) {
            await record("skipped", "refused by the panel: sending is not switched on for this caller");
            return refusedNote("off", "sending follow-up notes is not switched on");
          }
          const { data: profile } = await supabaseAdmin
            .from("profile").select("follow_up, autopilot").eq("id", 1).maybeSingle();
          if (profile?.follow_up !== true) {
            return Response.json({ ok: false, state: "off", error: "follow-up emails are switched off" });
          }
          // A note is written and asked for by a scheduled job, not by the
          // person: with their autopilot off, nothing goes to an employer in
          // their name. Their preview (above) still goes to their own mailbox.
          if (profile?.autopilot !== true) {
            return Response.json({ ok: false, state: "off", error: "autopilot is switched off" });
          }

          const since = new Date(Date.now() - PER_EMPLOYER_DAYS * 86_400_000).toISOString();
          // The employer's name as written, not as a pattern: a name with
          // "%" or "_" in it must not match other employers.
          const firm = company.replace(/[\\%_]/g, (c) => `\\${c}`);
          const writtenTo = async (except?: string) => {
            const { data: sent } = await supabaseAdmin
              .from("outreach").select("id")
              .eq("state", "sent").ilike("company", firm).gte("sent_at", since).limit(3);
            // A send that died halfway counts as written to: it may have gone.
            const { data: sending } = await supabaseAdmin
              .from("outreach").select("id")
              .eq("state", "sending").ilike("company", firm).gte("created_at", since).limit(3);
            return [...(sent ?? []), ...(sending ?? [])].some((r: { id: string }) => r.id !== except);
          };
          if (await writtenTo()) {
            return Response.json({ ok: false, state: "skipped", error: "this employer was written to recently" });
          }

          const dayStart = new Date(Date.now() - 24 * 3_600_000).toISOString();
          const { count } = await supabaseAdmin
            .from("outreach").select("id", { count: "exact", head: true })
            .eq("state", "sent").gte("sent_at", dayStart);
          if ((count ?? 0) >= DAILY_LIMIT) {
            return Response.json({ ok: false, state: "limit", error: "today's limit is reached" });
          }

          if (!file?.base64 || String(file.base64).length > 4_000_000) {
            return Response.json({ ok: false, error: "a resume file is required" }, { status: 400 });
          }

          // An address that has already come back undelivered is not written
          // to again: the employer's site still prints it, but nobody is
          // there, and every bounce counts against the owner's own mailbox.
          const { fetchMessages } = await import("@/lib/gmail.server");
          const bounced = await fetchMessages(
            supabaseAdmin,
            `in:anywhere newer_than:120d from:mailer-daemon "${to.replace(/"/g, "")}"`,
            1,
          ).catch(() => []);
          if (bounced.length) {
            return Response.json({ ok: false, state: "skipped", error: "mail to this address came back undelivered before" });
          }

          // Claimed before it is sent (20261129150000): one note being sent
          // per employer at a time, so two calls cannot both send, and a send
          // that dies halfway stays claimed and is never sent again blind.
          // Before that migration, sent and recorded after, as before.
          let claim: string | null = null;
          {
            const { data: row, error } = await supabaseAdmin
              .from("outreach").insert(fields("sending", "being sent")).select("id").maybeSingle();
            if (error) {
              const why = String(error.message ?? "");
              if (/outreach_one_sending|duplicate key/i.test(why)) {
                return Response.json({ ok: false, state: "skipped", error: "a note to this employer is being sent now" });
              }
              if (!/outreach_state_check|check constraint/i.test(why)) {
                return Response.json({ ok: false, state: "failed", error: "the note could not be recorded, so it was not sent" });
              }
            } else claim = row?.id ?? null;
            // Sent by another call between the look above and this claim.
            if (claim && (await writtenTo(claim))) {
              await supabaseAdmin.from("outreach").update({ state: "skipped", reason: "written to by another call" }).eq("id", claim);
              return Response.json({ ok: false, state: "skipped", error: "this employer was written to recently" });
            }
          }

          const { sendWithAttachment } = await import("@/lib/gmail.server");
          const sent = await sendWithAttachment(supabaseAdmin, {
            to,
            cc,
            subject,
            body,
            attachment: {
              filename: String(file.filename ?? "Resume.pdf"),
              mime: "application/pdf",
              base64: String(file.base64),
            },
          });
          const state = sent.ok ? "sent" : "failed";
          const reason = sent.ok ? null : (sent.error ?? "unknown error");
          if (claim) {
            await supabaseAdmin.from("outreach")
              .update({ state, reason, sent_at: sent.ok ? new Date().toISOString() : null }).eq("id", claim);
          } else await record(state, reason);
          return Response.json({ ok: sent.ok, state, error: sent.error });
        } catch (e) {
          return Response.json({ ok: false, error: String((e as Error)?.message ?? e).slice(0, 300) });
        }
      },
    },
  },
});
