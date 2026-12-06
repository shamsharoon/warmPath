-- Goals a signed-in user has saved from the composer. Minimal MVP: text,
-- ownership, and timestamps. Background refresh and change detection come
-- later. Only the server (service role) reads and writes, like
-- user_brand_deals.
create table public.saved_goals (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  text text not null,
  created_at timestamptz not null default now()
);

create index saved_goals_user_idx on public.saved_goals (user_id, created_at desc);

alter table public.saved_goals enable row level security;
