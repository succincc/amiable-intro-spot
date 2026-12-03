# GENESIS panel: Lovable note (GEN-PANEL, 3 Dec 2026)

The owner's change of 3 Dec (~14:20 UTC): the interface is built in GitHub; Lovable only applies migrations
and publishes. For the panel part of Genesis, Lovable has one step:

1. Apply `supabase/migrations/20261213140500_support_reports.sql` exactly as written (LOVABLE-ACTIVATION #33:
   table `support_reports` and the private storage bucket `support`). It is additive and idempotent; nothing in
   the engine reads it, and the panel answers "Problem reports are not open yet" until it is applied.
2. Publish once the branch is merged.

The interface that uses the new server functions (Home with START/STOP, tiles, charts and filters from
`getHomeStats`; the Connected Intelligence section; the Report a Problem form; owner-only diagnostics and
reports) is built by GEN-PANEL on branch `gen/panel`; see [panel.md](panel.md).
