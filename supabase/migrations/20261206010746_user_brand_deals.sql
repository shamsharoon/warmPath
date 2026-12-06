-- Brand deals found for a signed-in login. Kept out of auth app_metadata
-- because that is copied into the session cookie and made it too big
-- (HTTP 431). Only the server (service role) reads and writes it.
create table public.user_brand_deals (
  user_id uuid primary key references auth.users(id) on delete cascade,
  deals jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.user_brand_deals enable row level security;
