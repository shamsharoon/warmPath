-- Brand research shared by every user, so each brand is researched with
-- Autumn once. One row per brand, keyed by its lower-cased name. A null
-- deal means research found no creators the brand paid. Only the server
-- (service role) reads and writes it.
create table public.brand_research (
  brand_key text primary key,
  deal jsonb,
  autumn_task_id text,
  updated_at timestamptz not null default now()
);

alter table public.brand_research enable row level security;
