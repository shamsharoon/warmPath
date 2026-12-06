-- Every saved fact about these brands in one call. For each brand key
-- (lower-cased name): the shared research if there is some, else a deal
-- built from people saved by earlier runs (brand contacts in
-- info.brand_deal, paid creators in info.sponsored_post), at most
-- 5 posts. A brand with nothing saved is left out. `researched` is
-- true when the row came from brand_research; a researched brand with a
-- null deal pays no creators.
create or replace function public.brand_deals_lookup(brand_keys text[])
returns table (brand_key text, deal jsonb, researched boolean)
language sql
stable
as $$
  with wanted as (
    select distinct lower(trim(k)) as key from unnest(brand_keys) k
  ),
  contacts as (
    select distinct on (lower(p.info->'brand_deal'->>'brand'))
      lower(p.info->'brand_deal'->>'brand') as key,
      p.info->'brand_deal'->>'brand' as brand,
      p.info->'brand_deal'->>'brandUrl' as brand_url,
      p.info->'brand_deal'->>'creatorProgramUrl' as program_url,
      jsonb_build_object(
        'name', p.name,
        'profileUrl', p.profile_url,
        'role', p.info->'brand_deal'->>'role'
      ) as contact
    from people p
    where lower(p.info->'brand_deal'->>'brand') in (select key from wanted)
    order by lower(p.info->'brand_deal'->>'brand'), p.info_updated_at desc nulls last
  ),
  posts as (
    select key, jsonb_agg(post) as posts, min(brand) as brand
    from (
      select
        lower(p.info->'sponsored_post'->>'brand') as key,
        p.info->'sponsored_post'->>'brand' as brand,
        jsonb_build_object(
          'url', p.info->'sponsored_post'->>'url',
          'title', p.info->'sponsored_post'->>'title',
          'platform', p.info->'sponsored_post'->>'platform',
          'date', p.info->'sponsored_post'->>'date',
          'disclosure', p.info->'sponsored_post'->>'disclosure',
          'creator', jsonb_build_object(
            'name', p.name,
            'profileUrl', p.profile_url,
            'audience', p.info->'sponsored_post'->>'audience'
          )
        ) as post,
        row_number() over (
          partition by lower(p.info->'sponsored_post'->>'brand')
          order by p.info_updated_at desc nulls last
        ) as n
      from people p
      where lower(p.info->'sponsored_post'->>'brand') in (select key from wanted)
    ) ranked
    where n <= 5
    group by key
  )
  select r.brand_key, r.deal, true
  from brand_research r
  where r.brand_key in (select key from wanted)
  union all
  select
    w.key,
    jsonb_build_object(
      'brand', coalesce(c.brand, ps.brand),
      'brandUrl', c.brand_url,
      'posts', coalesce(ps.posts, '[]'::jsonb),
      'creatorProgramUrl', c.program_url,
      'fitReason', null,
      'contact', coalesce(c.contact, jsonb_build_object('name', null, 'profileUrl', null, 'role', null))
    ),
    false
  from wanted w
  left join contacts c on c.key = w.key
  left join posts ps on ps.key = w.key
  where (c.key is not null or ps.key is not null)
    and w.key not in (select r.brand_key from brand_research r);
$$;
