set lock_timeout = '5s';

alter table public.search_config add column if not exists send_review boolean;

comment on column public.search_config.send_review is
  'The person''s own choice for postings held for a yes (the review band): true sends them unasked, false holds them, null is never chosen (as before the column).';