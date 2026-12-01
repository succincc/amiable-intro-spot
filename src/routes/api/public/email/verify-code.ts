import { createFileRoute } from "@tanstack/react-router";

/**
 * The one-time code a portal has just emailed, for the applier to type back.
 *
 *   POST /api/public/email/verify-code    header  x-engine-key: <ENGINE_API_KEY>
 *   { "host": "job-boards.greenhouse.io" }
 *
 * Greenhouse answers a submitted application with "Copy and paste this code
 * into the security code field on your application", eight digits, and
 * "after you enter the code, resubmit your application". Without reading it
 * every Greenhouse application stops one step from done: form filled, resume
 * attached, and the last thing between it and submission sitting in a
 * mailbox the panel can already read.
 *
 * The sibling of verify-link, which does the same for Workday's activation
 * URL. Errors come back as 200 with an error field, because the caller is a
 * workflow with no console and a failed read must not fail the run.
 */
export const Route = createFileRoute("/api/public/email/verify-code")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { engineKeyOk, unauthorized } = await import("@/lib/enginekey.server");
        if (!engineKeyOk(request.headers)) return unauthorized();

        try {
          const body = (await request.json()) as {
            host?: string;
            company?: string;
            since?: string;
          } | null;
          // When this application asked for its code; older messages are
          // some other application's, however alike they look.
          const asked = Date.parse(String(body?.since ?? ""));
          const since = Number.isFinite(asked) ? asked : null;
          const host = String(body?.host ?? "").trim();
          // The employer, so a run applying to four companies at once does not
          // take the wrong one's code. Every Greenhouse form shares a host.
          const company = String(body?.company ?? "").trim() || null;
          if (!host) return Response.json({ error: "no host given" });

          const { supabaseAdmin: everybody } =
            await import("@/integrations/supabase/client.server");
          const { forUser, personFor } = await import("@/lib/scope.server");
          const who = await personFor(everybody, request);
          if (!who)
            return Response.json(
              { ok: false, error: "not a person with a workspace" },
              { status: 403 },
            );
          const supabaseAdmin = forUser(everybody, who);
          // Strict (vcode.mjs awaitCode): only the portal's own sending
          // domain, after the engine's own step and inside its window; never
          // a human check, a look-alike or a phishing-like message. Counts of
          // verdicts come back, never anything of a message but the one code.
          if ((body as { strict?: boolean } | null)?.strict === true) {
            const b = body as {
              startedAt?: string;
              timeoutMs?: number;
              engineStarted?: boolean;
              used?: string[];
            };
            const startedAt = Date.parse(String(b.startedAt ?? ""));
            const fresh =
              Number.isFinite(startedAt) &&
              Date.now() - startedAt < 30 * 60_000 &&
              startedAt <= Date.now() + 60_000;
            const { pickCode, sendingDomains } = await import("@/lib/vcode");
            const ask = {
              personId: String(who),
              portalDomain: host,
              startedAt,
              timeoutMs: Number(b.timeoutMs) || 300_000,
              engineStarted: b.engineStarted === true && fresh,
            };
            if (!ask.engineStarted)
              return Response.json({
                strict: true,
                code: null,
                link: null,
                counts: { "not the engine's own step": 1 },
              });
            const { fetchMessages } = await import("@/lib/gmail.server");
            const from = sendingDomains(host)
              .map((d) => `from:${d}`)
              .join(" OR ");
            const mail = (
              await fetchMessages(supabaseAdmin, `in:anywhere newer_than:1h (${from})`, 6)
            ).map((m) => ({ ...m, mailbox: String(who) }));
            const got = pickCode(mail, ask, Date.now(), new Set((b.used ?? []).map(String)));
            return Response.json(
              got.ok
                ? {
                    strict: true,
                    code: got.code,
                    link: got.link,
                    message_id: got.message_id,
                    counts: got.counts,
                  }
                : { strict: true, code: null, link: null, counts: got.counts },
            );
          }
          const { findVerificationCode } = await import("@/lib/gmail.server");
          const code = await findVerificationCode(supabaseAdmin, host, company, since);
          return Response.json({ code: code ?? null });
        } catch (e) {
          return Response.json({ error: String((e as Error)?.message ?? e).slice(0, 200) });
        }
      },
    },
  },
});
