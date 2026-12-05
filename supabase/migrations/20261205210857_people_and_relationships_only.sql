-- The graph lives in two tables: people and relationships.
-- Both were first made by hand in the dashboard; this records them.

create table if not exists public.people (
  profile_url text primary key,
  name text
);

create table if not exists public.relationships (
  id bigserial primary key,
  from_profile_url text not null references public.people (profile_url),
  to_profile_url text not null references public.people (profile_url),
  type text,
  date text,
  evidence text,
  source_url text,
  confirmed boolean not null default false
);

-- Leftover tables from an earlier schema. No code reads them.
drop table if exists public."ResearchRun" cascade;
drop table if exists public."Search" cascade;
drop table if exists public."Affiliation" cascade;
drop table if exists public."Person" cascade;
drop table if exists public."Map" cascade;
drop table if exists public."McpKey" cascade;
drop table if exists public."CachedPerson" cascade;
drop table if exists public."CachedCompany" cascade;

-- Their enum types go too.
drop type if exists public."MapStatus";
drop type if exists public."ResearchRunKind";
drop type if exists public."ResearchRunStatus";
drop type if exists public."PersonKind";
drop type if exists public."AffiliationKind";
drop type if exists public."Goal";
drop type if exists public."SearchOutcome";
