-- One-off cleanup: normalize profile_url casing across public.people and
-- public.relationships, then prevent re-introduction with a CHECK constraint.
--
-- Strategy:
-- 1. Upsert every canonical (lowercase) profile into people, merging the best
--    non-null name across duplicates.
-- 2. Repoint all relationships onto the canonical URLs.
-- 3. Delete the non-canonical people rows (they now have no FK referents).
-- 4. Enforce profile_url = lower(profile_url) going forward.

BEGIN;

-- 1. Insert canonical rows (idempotent via ON CONFLICT).
INSERT INTO public.people (profile_url, name)
SELECT lower(profile_url) AS profile_url,
       (ARRAY_AGG(name) FILTER (WHERE name IS NOT NULL))[1] AS name
FROM public.people
GROUP BY lower(profile_url)
ON CONFLICT (profile_url) DO UPDATE
  SET name = COALESCE(public.people.name, EXCLUDED.name);

-- 2. Repoint relationships to canonical URLs.
UPDATE public.relationships
SET from_profile_url = lower(from_profile_url)
WHERE from_profile_url <> lower(from_profile_url);

UPDATE public.relationships
SET to_profile_url = lower(to_profile_url)
WHERE to_profile_url <> lower(to_profile_url);

-- 3. Delete non-canonical people rows.
DELETE FROM public.people
WHERE profile_url <> lower(profile_url);

-- 4. Enforce normalization going forward.
ALTER TABLE public.people
  ADD CONSTRAINT people_profile_url_lower CHECK (profile_url = lower(profile_url));

ALTER TABLE public.relationships
  ADD CONSTRAINT relationships_from_lower CHECK (from_profile_url = lower(from_profile_url)),
  ADD CONSTRAINT relationships_to_lower CHECK (to_profile_url = lower(to_profile_url));

COMMIT;

SELECT 'people' AS tbl, COUNT(*) FROM public.people
UNION ALL
SELECT 'relationships', COUNT(*) FROM public.relationships;
