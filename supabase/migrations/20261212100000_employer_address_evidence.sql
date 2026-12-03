-- ============================================================================
-- asr/rec2 (owner's decision, 3 Dec 2026): a previous employer's address says
-- where it came from, in columns of its own.
-- Follows 20261203110000 (employer_addresses). Additive and idempotent: run
-- twice, the second run changes nothing. The engine feels for the columns and
-- runs without this migration exactly as before.
--
-- Until now a researched address kept its page, its date and what the page
-- showed in `reason` (200 characters of text). `reason` stays as it is, for
-- the rows written before and for anything that still reads it. New:
--
--   source_url       the page that shows the address (the place's own page on
--                    the employer's site), https only, or null
--   provenance       who stands behind the address:
--                      user_confirmed  the person confirmed it (status
--                                      "confirmed"), whatever was there before
--                      user_entered    the person wrote it themselves (their
--                                      own address for the role)
--                      researched      found and verified by the engine,
--                                      never confirmed by the person
--                    null on a row that holds no address (asked, declined)
--   verified_at      when the address was last verified against its source
--   evidence         what the source shows, in a short sentence (the town,
--                    state and ZIP on the page; never a person's data)
--   research_method  how it was found: place_page, archived_page,
--                    public_record, employer_site, role_text, person
--
-- A researched address is never "user_confirmed": the trigger below writes
-- the provenance from the row's own status on every insert and update, so no
-- writer (an older panel, a script) can leave a confirmed row saying
-- "researched" or a researched row saying "user_confirmed".
--
-- Isolation is unchanged and restated: nothing to anon or public; a member's
-- own rows only (the four own_rows policies of 20261203110000); grants before
-- row level security.
-- ============================================================================

set lock_timeout = '5s';

alter table public.employer_addresses add column if not exists source_url text;
alter table public.employer_addresses add column if not exists provenance text;
alter table public.employer_addresses add column if not exists verified_at timestamptz;
alter table public.employer_addresses add column if not exists evidence text;
alter table public.employer_addresses add column if not exists research_method text;

-- Each check dropped and added again, so a second run leaves exactly one of each.
alter table public.employer_addresses drop constraint if exists employer_addresses_source_url_shape;
alter table public.employer_addresses add constraint employer_addresses_source_url_shape
  check (source_url is null or (length(source_url) <= 300 and source_url ~ '^https://[^[:space:]]+$'));

alter table public.employer_addresses drop constraint if exists employer_addresses_provenance_known;
alter table public.employer_addresses add constraint employer_addresses_provenance_known
  check (provenance is null or provenance in ('user_confirmed', 'researched', 'user_entered'));

alter table public.employer_addresses drop constraint if exists employer_addresses_evidence_short;
alter table public.employer_addresses add constraint employer_addresses_evidence_short
  check (evidence is null or length(evidence) <= 300);

alter table public.employer_addresses drop constraint if exists employer_addresses_method_shape;
alter table public.employer_addresses add constraint employer_addresses_method_shape
  check (research_method is null or research_method ~ '^[a-z_]{1,40}$');

-- The provenance of a row is what its status says, whoever writes it.
create or replace function public.employer_address_provenance()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'confirmed' then
    -- The person's own act: theirs, whatever research found before.
    new.provenance := 'user_confirmed';
  elsif new.status = 'resolved' then
    -- Never "user_confirmed" without the person: their own words for the role, or research.
    if new.provenance is null or new.provenance = 'user_confirmed' then
      new.provenance := case when new.source = 'person' then 'user_entered' else 'researched' end;
    end if;
  else
    -- Asked or declined: the row holds no address, so nobody stands behind one.
    new.provenance := null;
  end if;
  return new;
end;
$$;

revoke all on function public.employer_address_provenance() from public, anon, authenticated;

drop trigger if exists trg_employer_address_provenance on public.employer_addresses;
create trigger trg_employer_address_provenance
  before insert or update on public.employer_addresses
  for each row execute function public.employer_address_provenance();

-- The rows written before: each given the provenance its status already says
-- (an update the trigger settles; a second run finds none left to change).
update public.employer_addresses
   set provenance = provenance
 where (status = 'confirmed' and provenance is distinct from 'user_confirmed')
    or (status = 'resolved' and provenance is null)
    or (status in ('asked', 'declined') and provenance is not null);

-- Grants before row level security, restated; nothing to anon or public.
revoke all on public.employer_addresses from public, anon;
grant select, insert, update, delete on public.employer_addresses to authenticated;
grant all on public.employer_addresses to service_role;
alter table public.employer_addresses enable row level security;

comment on column public.employer_addresses.source_url is 'The page that shows this address (the place''s own page), https only.';
comment on column public.employer_addresses.provenance is 'user_confirmed (the person confirmed it), user_entered (their own words for the role), researched (found and verified by the engine). Written from the row''s status by trg_employer_address_provenance.';
comment on column public.employer_addresses.verified_at is 'When the address was last verified against its source.';
comment on column public.employer_addresses.evidence is 'What the source shows, in a short sentence (town, state, ZIP on the page).';
comment on column public.employer_addresses.research_method is 'How it was found: place_page, archived_page, public_record, employer_site, role_text, person.';
