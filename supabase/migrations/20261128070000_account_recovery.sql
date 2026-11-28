-- Whether this person allows a portal password to be reset through their
-- own mailbox when the portal already holds an account under their email
-- (UKG boards today). Off unless they turn it on; at most once a week a
-- portal (apply.mjs, recovery.mjs).
alter table public.profile
  add column if not exists account_recovery boolean not null default false;
