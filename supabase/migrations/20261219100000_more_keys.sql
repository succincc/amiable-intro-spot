-- A member's own model keys, any number per provider (owner, 6 Dec 2026: "every user should be allowed to have
-- multiple keys ... their keys should be used before the communal keys").
--
-- One sealed JSON list on the member's own row (the panel seals it, src/lib/sealed.ts; the engine opens it,
-- keychain.mjs): [{ id, provider, key, account?, label?, added }]. The row's own rule stands: readable and writable by
-- its member, and by the runner doing their round; wiped with the row (admin_reset_member already clears user_keys).

set lock_timeout = '5s';
alter table public.user_keys add column if not exists more_keys text;
