-- Empty research rows hid real saved data: one thin Autumn run marked 7
-- brands as paying no creators. Research rows now always hold a deal,
-- and the lookup merges research with people saved by earlier runs.
delete from public.brand_research where deal is null;

drop function if exists public.brand_deals_lookup(text[]);

-- Every saved fact about these brands in one call, one row per brand
-- with anything saved: shared research merged with brand contacts
-- (people.info.brand_deal) and paid creators (people.info.sponsored_post),
-- at most 5 posts, research first.
create function public.brand_deals_lookup(brand_keys text[])
returns table (brand_key text, deal jsonb)
language sql
stable
as $$
  with wanted as (
    select distinct lower(trim(k)) as key from unnest(brand_keys) k
  ),
  research as (
    select r.brand_key as key, r.deal
    from brand_research r
    where r.brand_key in (select key from wanted) and r.deal is not null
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
  all_posts as (
    -- Research posts first (rank 0), then saved creators newest first.
    select r.key, post, 0 as source_rank, ord as n
    from research r, jsonb_array_elements(r.deal->'posts') with ordinality as e(post, ord)
    union all
    select
      lower(p.info->'sponsored_post'->>'brand'),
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
      ),
      1,
      row_number() over (order by p.info_updated_at desc nulls last)
    from people p
    where lower(p.info->'sponsored_post'->>'brand') in (select key from wanted)
  ),
  unique_posts as (
    select distinct on (key, coalesce(post->>'url', post->'creator'->>'name'))
      key, post, source_rank, n
    from all_posts
    order by key, coalesce(post->>'url', post->'creator'->>'name'), source_rank, n
  ),
  posts as (
    select key, jsonb_agg(post order by source_rank, n) as posts
    from (
      select key, post, source_rank, n,
        row_number() over (partition by key order by source_rank, n) as pick
      from unique_posts
    ) ranked
    where pick <= 5
    group by key
  ),
  saved_brand as (
    select distinct on (lower(p.info->'sponsored_post'->>'brand'))
      lower(p.info->'sponsored_post'->>'brand') as key,
      p.info->'sponsored_post'->>'brand' as brand
    from people p
    where lower(p.info->'sponsored_post'->>'brand') in (select key from wanted)
  )
  select
    w.key,
    jsonb_build_object(
      'brand', coalesce(r.deal->>'brand', c.brand, sb.brand),
      'brandUrl', coalesce(r.deal->>'brandUrl', c.brand_url),
      'posts', coalesce(ps.posts, '[]'::jsonb),
      'creatorProgramUrl', coalesce(r.deal->>'creatorProgramUrl', c.program_url),
      'fitReason', null,
      'contact', case
        when r.deal->'contact'->>'name' is not null then r.deal->'contact'
        when c.contact is not null then c.contact
        else jsonb_build_object('name', null, 'profileUrl', null, 'role', null)
      end
    )
  from wanted w
  left join research r on r.key = w.key
  left join contacts c on c.key = w.key
  left join posts ps on ps.key = w.key
  left join saved_brand sb on sb.key = w.key
  where r.key is not null or c.key is not null or ps.key is not null;
$$;
