-- What a signed-in user says about how well they know someone. Research
-- guesses closeness from public evidence; a correction overrides that guess
-- for the user's own tie only, and the ranking reruns from saved data.
-- owner_url is the user's main profile URL at the time (how the graph
-- knows "you"); loaders read corrections by it. Only the server (service
-- role) reads and writes, after checking who is signed in.
create table public.tie_corrections (
  user_id uuid not null references auth.users(id) on delete cascade,
  owner_url text not null,
  person_url text not null,
  closeness text not null check (closeness in ('close', 'barely')),
  updated_at timestamptz not null default now(),
  primary key (user_id, person_url)
);

create index tie_corrections_owner_idx on public.tie_corrections (owner_url);

alter table public.tie_corrections enable row level security;
