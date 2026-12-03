set lock_timeout = '5s';

alter table public.employer_addresses add column if not exists source_url text;
alter table public.employer_addresses add column if not exists provenance text;
alter table public.employer_addresses add column if not exists verified_at timestamptz;
alter table public.employer_addresses add column if not exists evidence text;
alter table public.employer_addresses add column if not exists research_method text;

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

create or replace function public.employer_address_provenance()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'confirmed' then
    new.provenance := 'user_confirmed';
  elsif new.status = 'resolved' then
    if new.provenance is null or new.provenance = 'user_confirmed' then
      new.provenance := case when new.source = 'person' then 'user_entered' else 'researched' end;
    end if;
  else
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

update public.employer_addresses
   set provenance = provenance
 where (status = 'confirmed' and provenance is distinct from 'user_confirmed')
    or (status = 'resolved' and provenance is null)
    or (status in ('asked', 'declined') and provenance is not null);

revoke all on public.employer_addresses from public, anon;
grant select, insert, update, delete on public.employer_addresses to authenticated;
grant all on public.employer_addresses to service_role;
alter table public.employer_addresses enable row level security;

comment on column public.employer_addresses.source_url is 'The page that shows this address (the place''s own page), https only.';
comment on column public.employer_addresses.provenance is 'user_confirmed (the person confirmed it), user_entered (their own words for the role), researched (found and verified by the engine). Written from the row''s status by trg_employer_address_provenance.';
comment on column public.employer_addresses.verified_at is 'When the address was last verified against its source.';
comment on column public.employer_addresses.evidence is 'What the source shows, in a short sentence (town, state, ZIP on the page).';
comment on column public.employer_addresses.research_method is 'How it was found: place_page, archived_page, public_record, employer_site, role_text, person.';