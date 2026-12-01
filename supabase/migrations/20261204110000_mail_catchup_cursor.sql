-- fc-resilience: the mailbox catch-up's cursor (owner's approval, 1 Dec 2026: "idempotent mailbox catch-up
-- using durable message ids and safe cursor advancement"; src/lib/mailcatchup.ts, mailcatchup.server.ts).
--
-- catchup_cursor: the receive time up to which every message of the person's inbox is known to be dealt
-- with for good (filed in emails, or left out on purpose). Written only by the catch-up, only after the
-- messages before it were recorded, and never moved backwards by it. catchup_at: when it last moved.
--
-- Additive and idempotent: two nullable columns with no default (no table rewrite), on a table that is
-- already per person under row-level security (each person's own row, policies unchanged). The engine and
-- the panel work as before without it: the catch-up then keeps no cursor and says so (persisted: false).
alter table public.email_sync add column if not exists catchup_cursor timestamptz;
alter table public.email_sync add column if not exists catchup_at timestamptz;

comment on column public.email_sync.catchup_cursor is
  'Mailbox catch-up: every message received up to this time is recorded (filed or left out on purpose). Moved only by the catch-up, only forward.';
