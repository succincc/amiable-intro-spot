-- ============================================================================
-- NEXUS 3 (3 Dec 2026): per-workload consent for a member's own paid model,
-- and the shared store of validated, non-personal intelligence.
-- docs/NEXUS-INTELLIGENCE-2026-12-03.md (section "NEXUS 3").
--
-- 1. profile.ai_workloads: which workloads may use the member's OWN paid key
--    (airouter.mjs Tier 3) once the free models cannot answer. Empty (the
--    default, for every member): none. The resume limit is not consent for
--    answers, letters or mail; each is ticked on its own, and the monthly
--    limit, model, prices and key are the premium writer's (resumemode.mjs).
-- 2. resume_usage.workload: which workload a paid call was for (the ledger
--    the limit is enforced on); null on rows written before.
-- 3. public.shared_intel: entries of three non-personal kinds learned from
--    resolved problems (sharedintel.mjs):
--      field     a form label's normal form -> a record field NAME
--      wording   a question's normal form -> a canonical question key
--      employer  an employer's own domain -> a public fact read on that domain
--    Never an answer, never a member id: a source is kept only as a digest.
--    Service role only (no grant to anon or authenticated; row level security
--    on, no policy). Members' engine rounds reach it only through the two
--    functions below, which check membership and the entry's shape again:
--      shared_intel_note  offers one entry from one source; a second agreeing
--                         source makes it usable (an employer fact: one page
--                         on the employer's own domain); a different value
--                         for the same key quarantines it for good.
--      shared_intel_get   only usable entries: never a quarantined one, never
--                         one with a single unofficial source.
--
-- Additive; no existing row changes; can be applied twice.
-- ============================================================================

set lock_timeout = '5s';

-- 1. -------------------------------------------------------------------------
alter table public.profile add column if not exists ai_workloads text[] not null default '{}';
alter table public.profile drop constraint if exists profile_ai_workloads_check;
alter table public.profile add constraint profile_ai_workloads_check check (ai_workloads <@ array['answers', 'letters', 'mail']::text[]);

-- 2. -------------------------------------------------------------------------
do $do$
begin
  if to_regclass('public.resume_usage') is not null then
    alter table public.resume_usage add column if not exists workload text;
    alter table public.resume_usage drop constraint if exists resume_usage_workload_check;
    alter table public.resume_usage add constraint resume_usage_workload_check check (workload is null or workload in ('resume', 'answers', 'letters', 'mail'));
  end if;
end
$do$;

-- 3. -------------------------------------------------------------------------
create table if not exists public.shared_intel (
  kind text not null check (kind in ('field', 'wording', 'employer')),
  key text not null check (length(key) between 1 and 300),
  value text not null check (length(value) between 1 and 300),
  sources text[] not null default '{}',
  official boolean not null default false,
  quarantined boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (kind, key)
);
revoke all on public.shared_intel from public, anon, authenticated;
grant all on public.shared_intel to service_role;
alter table public.shared_intel enable row level security;

create or replace function public.shared_intel_note(p_kind text, p_key text, p_value text, p_source text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  k text := lower(btrim(coalesce(p_key, '')));
  v text := btrim(coalesce(p_value, ''));
  s text := btrim(coalesce(p_source, ''));
  host text;
  is_official boolean := false;
  h text;
  r public.shared_intel%rowtype;
begin
  if not public.is_active_member() then return 'refused'; end if;
  if p_kind is null or p_kind not in ('field', 'wording', 'employer') then return 'refused'; end if;
  if length(k) not between 1 and 300 or length(v) not between 1 and 300 or length(s) not between 1 and 500 then return 'refused'; end if;
  -- Nothing that could be a person's: an address, a phone-like run of digits.
  if k ~ '@' or v ~ '@' or k ~ '\d[\d\s().-]{6,}\d' or v ~ '\d[\d\s().-]{6,}\d' then return 'refused'; end if;
  if p_kind = 'field' and v not in ('first_name', 'last_name', 'full_name', 'preferred_name', 'email', 'phone', 'city', 'state', 'country', 'postal_code', 'address', 'linkedin', 'website', 'github', 'resume', 'cover_letter', 'start_date', 'salary', 'school', 'degree', 'major', 'graduation', 'employer_current', 'title_current') then
    return 'refused';
  end if;
  if p_kind = 'wording' and v !~ '^[a-z0-9_ ]{3,200}$' then return 'refused'; end if;
  if p_kind = 'employer' then
    if k !~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' then return 'refused'; end if;
    if v !~ '^(careers_url|ats|ats_board)=.' then return 'refused'; end if;
    host := lower(substring(s from '^https://([^/:?#]+)'));
    if host is null or not (host = k or right(host, length(k) + 1) = '.' || k) then return 'refused'; end if;
    is_official := true;
  elsif s !~ '^[0-9a-f]{64}$' then
    -- A source of the other kinds is a digest the engine made of the posting, never a member's id.
    return 'refused';
  end if;
  h := md5(s);
  select * into r from public.shared_intel i where i.kind = p_kind and i.key = k for update;
  if not found then
    insert into public.shared_intel (kind, key, value, sources, official)
    values (p_kind, k, v, array[h], is_official)
    on conflict (kind, key) do nothing;
    return 'added';
  end if;
  if r.quarantined then return 'quarantined'; end if;
  if r.value <> v then
    update public.shared_intel i set quarantined = true, updated_at = now() where i.kind = p_kind and i.key = k;
    return 'quarantined';
  end if;
  if h = any (r.sources) then return 'kept'; end if;
  update public.shared_intel i
     set sources = (r.sources || h)[greatest(1, cardinality(r.sources) - 18):],
         official = r.official or is_official,
         updated_at = now()
   where i.kind = p_kind and i.key = k;
  return 'confirmed';
end
$$;

create or replace function public.shared_intel_get(p_kind text, p_keys text[])
returns table (key text, value text)
language sql
stable
security definer
set search_path = ''
as $$
  select i.key, i.value
    from public.shared_intel i
   where public.is_active_member()
     and i.kind = p_kind
     and i.key = any ((coalesce(p_keys, '{}'::text[]))[1:200])
     and not i.quarantined
     and (i.official or cardinality(i.sources) >= 2)
$$;

revoke all on function public.shared_intel_note(text, text, text, text) from public, anon;
revoke all on function public.shared_intel_get(text, text[]) from public, anon;
grant execute on function public.shared_intel_note(text, text, text, text) to authenticated, service_role;
grant execute on function public.shared_intel_get(text, text[]) to authenticated, service_role;
