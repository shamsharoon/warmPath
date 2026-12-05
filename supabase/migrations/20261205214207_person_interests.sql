create table public.person_interests (
  id bigserial primary key,
  profile_url text not null references public.people(profile_url) on delete cascade,
  topic text not null,
  summary text,
  evidence_type text,
  surface text,
  source_url text,
  date text,
  confirmed boolean not null default false,
  check (profile_url = lower(profile_url))
);

create index person_interests_profile_idx on public.person_interests (profile_url);

alter table public.person_interests
  add constraint person_interests_unique
  unique nulls not distinct (profile_url, topic, source_url);
