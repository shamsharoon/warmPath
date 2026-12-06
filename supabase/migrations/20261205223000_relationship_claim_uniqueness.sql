-- Research upserts use these five columns as their conflict target.
create unique index if not exists relationships_unique
  on public.relationships (from_profile_url, to_profile_url, type, evidence, source_url)
  nulls not distinct;
