-- ============================================================================
-- The archive ledger belongs to its person: removed with them.
--
-- 20261129070000_archive.sql declares archive_ledger.user_id as referencing
-- auth.users on delete cascade. The copy applied through the panel's tooling
-- left that reference out (the rest of the schema matches: policies, grants,
-- triggers and function bodies compared catalogue to catalogue), so a person
-- removed from the app would leave their ledger rows behind. This adds it
-- where it is missing and does nothing where it is there.
--
-- Added unchecked first, then checked: a ledger row of a person already gone
-- (there should be none) leaves the reference in force for new rows, and is
-- reported, never deleted here.
-- ============================================================================

set lock_timeout = '5s';

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.archive_ledger'::regclass
       and contype = 'f'
       and confrelid = 'auth.users'::regclass
  ) then
    alter table public.archive_ledger
      add constraint archive_ledger_user_id_fkey
      foreign key (user_id) references auth.users (id) on delete cascade not valid;
    begin
      alter table public.archive_ledger validate constraint archive_ledger_user_id_fkey;
    exception when foreign_key_violation then
      raise notice 'archive_ledger: rows of a person no longer in auth.users; left in place, reference in force for new rows';
    end;
  end if;
end $$;
