-- Scoring now lives in one place: loadGraphFromSupabase
-- (src/features/graph/load-supabase.ts) derives strength from `type`.
-- The stored kind would only drift from it.
alter table public.relationships drop column if exists kind;
