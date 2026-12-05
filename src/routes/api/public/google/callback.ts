import { googleBase } from "@/lib/testfence";
import { RETURN_COOKIE, returnPathFrom, withResult } from "@/lib/oauthreturn";
import { createFileRoute } from "@tanstack/react-router";

/**
 * Where Google sends the browser back after consent.
 *
 * Public by necessity: the user arrives here from accounts.google.com with
 * no session cookie of ours. The one-time code in the URL is the credential,
 * and it is worthless without the client secret, which never leaves the
 * server.
 */
export const Route = createFileRoute("/api/public/google/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const code = url.searchParams.get("code");
        const error = url.searchParams.get("error");
        const base = url.origin;

        // Back to the page that pressed connect (oauthreturn.ts: the return
        // cookie, one of the panel's own pages only; Settings where none is
        // named), always on this origin. Every answer also clears the connect
        // and return cookies (one use).
        const to = returnPathFrom(request.headers.get("cookie"));
        const back = (message: string, ok: boolean) => {
          const headers = new Headers({ Location: `${base}${withResult(to, ok, message)}` });
          for (const name of ["apn_gconnect", RETURN_COOKIE])
            headers.append(
              "Set-Cookie",
              `${name}=; Path=/api/public/google/callback; Max-Age=0; HttpOnly; SameSite=Lax`,
            );
          return new Response(null, { status: 302, headers });
        };

        // The user pressed Cancel, or Google refused.
        // Only Google's short error code is passed on, never free text from
        // the address: anybody can send a person a link to this route.
        if (error)
          return back(
            error === "access_denied"
              ? "You cancelled the connection."
              : /^[a-z_]{1,40}$/.test(error)
                ? `Google refused the connection (${error}).`
                : "Google refused the connection.",
            false,
          );
        if (!code) return back("Google sent no authorisation code.", false);

        const { supabaseAdmin: everybody } = await import("@/integrations/supabase/client.server");
        const { exchangeCode, expiryFrom, readState, stateBound } = await import("@/lib/google.server");
        const { forUser, personFor } = await import("@/lib/scope.server");

        // Whose mailbox this is: the person who started the connection, as
        // sealed into the state, only if this is the browser that started it
        // (the connect cookie; a consent address passed to somebody else
        // connects nothing), and only if they have a workspace.
        const state = url.searchParams.get("state");
        const named = (await stateBound(state, request.headers.get("cookie"))) ? await readState(state) : null;
        const who = named ? await personFor(everybody, new Request(request.url, { headers: { "x-act-as": named } })) : null;
        if (!who) return back("This connection was not started from your panel, or took too long. Press connect again.", false);
        const supabaseAdmin = forUser(everybody, who);

        const token = await exchangeCode(code);
        if (!token.access_token) {
          return back(
            `${token.error ?? "exchange failed"}: ${token.error_description ?? ""}`.slice(0, 200),
            false,
          );
        }

        // Which mailbox did they actually grant? Worth storing, so the panel
        // can show it and a wrong-account connection is obvious.
        let email: string | null = null;
        try {
          const who = await fetch(googleBase("https://www.googleapis.com/oauth2/v2/userinfo", "GOOGLE_USERINFO_STANDIN_URL"), {
            headers: { Authorization: `Bearer ${token.access_token}` },
          });
          if (who.ok) email = (await who.json())?.email ?? null;
        } catch {
          /* the grant still works without knowing the address */
        }

        // google_tokens arrives with this feature's migration; the generated
        // Supabase types will not know it until they are regenerated.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const db = supabaseAdmin as any;

        // Sealed where a key is set (sealed.ts); kept as given where none is.
        const { seal } = await import("@/lib/sealed");
        // The person's one row: made the first time, updated after.
        await db.from("google_tokens").upsert(
          {
            id: 1,
            access_token: await seal(token.access_token, "google_tokens.access_token"),
            expires_at: expiryFrom(token.expires_in),
            scope: token.scope ?? null,
            email,
            connected_at: new Date().toISOString(),
            last_error: null,
            // Google issues a refresh token only at first consent. Never
            // overwrite a working one with the null a later grant returns.
            ...(token.refresh_token
              ? { refresh_token: await seal(token.refresh_token, "google_tokens.refresh_token") }
              : {}),
          },
          { onConflict: "id" },
        );

        if (!token.refresh_token) {
          const { data } = await db.from("google_tokens").select("refresh_token").eq("id", 1).maybeSingle();
          if (!data?.refresh_token) {
            return back(
              "Google did not return a refresh token, so access would expire within the hour. " +
                "Remove ApplyNow (Google may list it as ApplyPilot) at myaccount.google.com/permissions and connect again.",
              false,
            );
          }
        }

        // The first reading, now, rather than at the next half hour: so the
        // panel shows a mailbox that is being read as soon as it is connected.
        // Given a few seconds and no more; the regular reading catches up.
        try {
          await Promise.race([
            (async () => {
              const { fetchMessages } = await import("@/lib/gmail.server");
              const { ingestMessages } = await import("@/lib/email.server");
              const messages = await fetchMessages(supabaseAdmin, "in:inbox newer_than:2d", 15);
              await ingestMessages(supabaseAdmin, messages);
            })(),
            new Promise((done) => setTimeout(done, 12_000)),
          ]);
        } catch {
          /* connected either way */
        }

        return back(email ? `Connected ${email}` : "Connected", true);
      },
    },
  },
});
