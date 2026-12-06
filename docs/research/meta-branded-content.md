# Meta Branded Content Library: can our server get it?

Checked: 2026-12-05. Primary sources only (Meta docs), plus live test calls noted below.

## Answer

1. Yes, there is an official endpoint: `GET graph.facebook.com/v27.0/branded_content_search`. It returns post URL, creator, brand partner(s), date and type (FB post, IG post, IG story, IG reel).
2. It needs an access token (tested: no token gives error 104). Meta says "authorized users" get it through the Ad Library API, whose access starts with identity confirmation at facebook.com/ID ("a few days"). Doable in days, not hours.
3. You must pass an Instagram username or a Facebook Page URL plus a date range. There is no keyword or niche search. Only live, public content from 2023-08-17 onward. No EU-only limit is stated.
4. The `ads_archive` endpoint (Ad Library API) covers ads only. Content Library API (researcher access) is for non-profit research only and takes about 4 to 6 weeks, so it is out.
5. Embedding is free: `instagram.com/reel/<id>/embed/` loads in a browser iframe with no token (tested), and the oEmbed API dropped its token requirement on 2026-05-15.

## Findings

### 1. Branded content search endpoint (the one to use)

- Endpoint: `GET /v27.0/branded_content_search`. Read only. "By default we only return content that is currently available on Facebook or Instagram." Content created on or after August 17, 2023.
  Source: https://developers.facebook.com/docs/graph-api/reference/branded_content_search/
- Parameters:
  - `creation_date_min`, `creation_date_max` (required, `YYYY-mm-dd`). The docs' descriptions of these two look swapped, so test both ways.
  - `ig_username` or `page_url` (one is required). It matches the account whether it **posted** the branded content (creator) or **was the brand partner**. So one call per brand handle gets that brand's creator posts.
- Fields on each result (`BrandedContentSearch`):
  - `url`: link to the post (default field)
  - `creation_date`: UTC time posted (default field)
  - `type`: FB post, IG post, IG story or IG reel (default field)
  - `creator`: entity `{id, name, url}` of who posted it
  - `partners`: list of `{id, name, url}`, "the ... entity that gave something of value to the creator"
  Ask for `creator` and `partners` explicitly with `fields=`.
  Sources: https://developers.facebook.com/docs/graph-api/reference/branded-content-search/ and https://developers.facebook.com/docs/graph-api/reference/branded-content-search-entity/
- Live test (2026-12-05), no token: `{"error":{"message":"An access token is required to request this resource.","code":104}}`.
- No niche search. For "niche" we would have to supply candidate brand or creator handles ourselves (for example from Autumn), then call this per handle.

### 2. Who can get access

- Meta's transparency page: "Authorized users can also analyze active and public branded content running on Facebook and Instagram via the API," linking to the Ad Library API.
  Source: https://transparency.meta.com/researchtools/ad-library-tools/
- Ad Library API access steps (from the page at https://www.facebook.com/ads/library/api, seen through search snippets because the page blocks automated fetches): 1) confirm identity and location at facebook.com/ID, which "can take a few days"; 2) create a Meta developer account; 3) create an app and use its token.
- Not confirmed in docs: whether `branded_content_search` needs exactly the Ad Library identity check, or just any app token. The endpoint page lists no permissions. Cheapest test: make a Meta developer app (a team member, not this agent) and call it with an app token from Graph API Explorer.
- Realistic for a small startup? Probably yes in a few days if someone has a Facebook account that can pass ID confirmation. Not within one hackathon day if ID review is slow.

### 3. Things that do not fit

- `ads_archive` (Ad Library API): `ad_type` values are `ALL`, `EMPLOYMENT_ADS`, `FINANCIAL_PRODUCTS_AND_SERVICES_ADS`, `HOUSING_ADS`, `POLITICAL_AND_ISSUE_ADS`. No branded content type. Ads that did not reach the EU come back only if they are political or issue ads.
  Source: https://developers.facebook.com/docs/graph-api/reference/ads_archive/
- Meta Content Library and API: for researchers at accredited academic or not-for-profit research bodies. "A business whose sole purpose is profit doesn't qualify." Review by CASD takes 2 to 3 weeks, then Meta takes 2 to 3 weeks. Data cannot be downloaded.
  Sources: https://developers.facebook.com/docs/content-library-and-api/get-access and https://transparency.meta.com/researchtools/meta-content-library/

### 4. Allowed alternatives

- **Partnership Ads Advertisable Content API** (replaces `branded_content_advertisable_medias`): lists branded content, collab posts and tagged posts for **your own brand's** business account. Needs `business_management` plus `instagram_branded_content_ads_brand` and `instagram_basic`, and admin on the brand's Page or IG account. Only useful if the brand signs in to Warm Path.
  Source: https://developers.facebook.com/documentation/ads-commerce/marketing-api/ad-creative/partnership-ads/content-discovery-api
- **Instagram Creator Marketplace Discovery API**: search creators as a brand. Needs a Page token for a brand eligible for creator marketplace, plus App Review for advanced access (standard access gives test data only).
  Source: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-facebook-login/creator-marketplace.md
- **Instagram oEmbed**: `GET graph.facebook.com/v27.0/instagram_oembed?url=<post url>`. Changelog, 2026-05-15: "You can now call Instagram oEmbed API without an access token." Since 2025-11-03 it no longer returns `thumbnail_url` or `author_name`, so it gives only embed HTML, not the creator.
  Sources: https://developers.facebook.com/documentation/instagram-platform/changelog/ and https://developers.facebook.com/blog/post/2025/04/08/oembed-updates/
  Live test (2026-12-05): tokenless call for `instagram.com/reel/DgQBz6iRs9p/` returned `type: rich` with the blockquote HTML.

### 5. Does a plain iframe embed still work without a token?

Yes, from a live test on 2026-12-05:

- `https://www.instagram.com/reel/DgQBz6iRs9p/embed/` and `/p/DgQBz6iRs9p/embed/`, requested with browser iframe headers (`Sec-Fetch-Dest: iframe`), return HTTP 200, the embed page (media, username, caption), and **no** `X-Frame-Options` header.
- The same URL fetched as a plain page (no iframe headers) returns the login page with `X-Frame-Options: DENY`. That only matters for server scraping, not for an iframe in our UI.
- Meta has no doc page for the raw `/embed/` URL. The documented route is oEmbed, whose returned HTML is a blockquote plus `embed.js`. That script appears to build this same `/embed/` iframe, but I did not check that. Either way, the raw URL is not a promised API and could change. oEmbed is the safer route.
