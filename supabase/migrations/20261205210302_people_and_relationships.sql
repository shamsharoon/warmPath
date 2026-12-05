create table public.people (
  profile_url text primary key,
  name text
);

create table public.relationships (
  id bigserial primary key,
  from_profile_url text not null references public.people(profile_url) on delete cascade,
  to_profile_url text not null references public.people(profile_url) on delete cascade,
  type text,
  date text,
  evidence text,
  source_url text,
  confirmed boolean not null default false,
  check (from_profile_url <> to_profile_url)
);

create index relationships_from_idx on public.relationships (from_profile_url);
create index relationships_to_idx on public.relationships (to_profile_url);
