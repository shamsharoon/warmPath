-- Saved research, so later code can reuse it without a new Autumn call.

-- A person's researched details (role, employer, projects, links), as
-- Autumn returned them, and when they were saved.
alter table public.people
  add column if not exists info jsonb,
  add column if not exists info_updated_at timestamptz;

-- One row per relationship claim. `key` is built in code from the two
-- people, the type, the source, and the evidence, so saving the same
-- research twice adds nothing.
alter table public.relationships
  add column if not exists key text,
  add column if not exists created_at timestamptz not null default now();

create unique index if not exists relationships_key_idx
  on public.relationships (key);
