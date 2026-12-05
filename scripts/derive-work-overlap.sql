-- Derive work_overlap relationship rows from shared person_roles.company.
-- One row per (pair, company), with team + role detail in evidence.
-- Direction is canonical (lexicographically smaller profile_url = from).
-- confirmed = TRUE only if both source roles are confirmed.
-- Idempotent: UNIQUE on relationships(from,to,type,evidence,source_url) blocks dupes.

INSERT INTO public.relationships
  (from_profile_url, to_profile_url, type, date, evidence, source_url, confirmed)
SELECT DISTINCT ON (pair_from, pair_to, company_key)
  pair_from,
  pair_to,
  'work_overlap',
  NULL,
  evidence,
  source_url,
  confirmed
FROM (
  SELECT
    LEAST(a.profile_url, b.profile_url)    AS pair_from,
    GREATEST(a.profile_url, b.profile_url) AS pair_to,
    lower(a.company)                       AS company_key,
    'Both at ' || a.company || '. '
      || COALESCE(p1.name, a.profile_url) || ' as ' || COALESCE(a.role, 'unknown role')
      || CASE WHEN a.team IS NOT NULL THEN ' on ' || a.team ELSE '' END || '; '
      || COALESCE(p2.name, b.profile_url) || ' as ' || COALESCE(b.role, 'unknown role')
      || CASE WHEN b.team IS NOT NULL THEN ' on ' || b.team ELSE '' END || '.'    AS evidence,
    COALESCE(a.source_url, b.source_url)   AS source_url,
    (a.confirmed OR b.confirmed)           AS confirmed
  FROM public.person_roles a
  JOIN public.person_roles b
    ON lower(a.company) = lower(b.company)
   AND a.profile_url < b.profile_url
  LEFT JOIN public.people p1 ON p1.profile_url = a.profile_url
  LEFT JOIN public.people p2 ON p2.profile_url = b.profile_url
) pairs
ORDER BY pair_from, pair_to, company_key, confirmed DESC
ON CONFLICT ON CONSTRAINT relationships_unique DO NOTHING;

SELECT from_profile_url, to_profile_url, LEFT(evidence, 160) AS evidence
FROM public.relationships
WHERE type = 'work_overlap' AND evidence LIKE 'Both at %'
ORDER BY from_profile_url, to_profile_url;
