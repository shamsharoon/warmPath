create table public.person_roles (
  id bigserial primary key,
  profile_url text not null references public.people(profile_url) on delete cascade,
  company text not null,
  team text,
  role text,
  start_date text,
  end_date text,
  source_url text,
  confirmed boolean not null default false,
  check (profile_url = lower(profile_url))
);

create index person_roles_profile_idx on public.person_roles (profile_url);
create index person_roles_company_idx on public.person_roles (lower(company));

alter table public.person_roles
  add constraint person_roles_unique
  unique nulls not distinct (profile_url, company, team, role, start_date);
