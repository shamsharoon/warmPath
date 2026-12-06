# Brand deals

Branch: `brand-deals`.

## Purpose

Help creators get brand deals. A creator says what they make ("running content, 12k on TikTok"). Warm Path finds brands that pay creators like them, the person who runs creator partnerships at each brand, and a warm route to that person through people the creator knows. Then it drafts the pitch. After that, flip it: a brand finds creators and a route to them.

## Findings (2026-12-05)

- The brand side is half built and fake: `find_warm_path` takes `network: "brand"` and `goal: "running_creator"`, but that reads the mock fixture (`fixtures/warm-path-sample.mock.json`, Stridewear). `src/features/paths/workspace.tsx:73` says there is no brand data in Supabase.
- Nothing exists for the creator side.
- Reusable pieces: `agent/tools/find_people_for_goal.ts` (Autumn search for people, saves to `people.info`), `get_warm_lead` (route from requester to any person, saved graph first, then Autumn), `runAutumnTask` and `resolvePerson` in `agent/lib/`.
- The key idea: a brand deal is a warm intro to one person, the brand's partnerships lead. So the creator flow is "find brands + their partnerships lead" followed by the existing `get_warm_lead`.

## Steps

- [x] 1. `find_brand_deals` tool: Autumn finds brands that recently sponsored similar creators, with sponsorship evidence, the partnerships contact, and a creator program link. Saves each contact to `people.info.brand_deal`. Proof: typecheck passes.
- [x] 2. Agent instructions: when to call it, then offer `get_warm_lead` to the contact, and how to draft a pitch. Proof: typecheck passes.
- [x] 3. One live run (about 30 Autumn credits) with a real creator. Save the raw output in `fixtures/`. Proof: fixture file plus credits used. Done: `fixtures/brand-deals-jayant-chopra.live.json`, task `bcda972111824027`, 91 credits, 5 brands (Supabase, Railway, TestMu AI, Replit, Neon), each with a named contact.
- [x] 4. Show brand deals on the stage, not only in chat. Proof: checked by hand in the browser. Built: `src/features/paths/brand-deals.tsx`, cards with Find warm route and Draft pitch. Jayant's results stay saved as sample data, but the dev account is not Jayant, so the first real test runs Autumn for the signed-in user (about 90 credits). Checked by hand by Shams after the 431 fix (8e06db9).
- [ ] 5. Brand side: replace the fixture with a real "find creators for a brief" tool, then route from brand staff to each creator. Proof: one live run.

## Decision Log

- 2026-12-05: Tried two-column brand cards (option C), then went back to one row per brand (Shams). Kept from it: people pills open their LinkedIn and use the saved LinkedIn photo and name (`people.info.linkedin_url`, `stored_photo_url`, `linkedin_name`). Creator rows lost the brand column and the platform badge; the brand now shows as a round logo badge on the video.

- 2026-12-05: Brand row tidied (Shams: "a bit messy"): title is just the brand; people you know are pills with a short "ex" or "via Jonathan" inside and the job on hover; the partnerships contact sits on the right as "→ [pill] runs creator deals" in a fixed-width column, then the Ask button.

- 2026-12-05: Warm ways in: one row per brand (Shams, option A of 4 mockups). Title names the brand and who runs creator deals; everyone you know there is a person pill with "works there" or "via Jonathan, worked there"; one outline Ask button for the warmest. Replaces one row per route and the intro chain line.

- 2026-12-05: Warm row tile: the people on the route as circles, then the brand logo in a circle, over two offset blurred copies of the logo (opacity about 0.3) so the brand's colours wash in softly (Shams).

- 2026-12-05: Warm rows show the intro chain (You → Jonathan → Sunny (IBM) → Ryan Bares (runs creator deals)) and the person's photo fills the tile. TikTok, Instagram and LinkedIn thumbnails come from each page's og:image, fetched when the page shows (the links expire); TikTok plays through its player embed.

- 2026-12-05: A cheap model pass (`likelySponsors`) picks up to 8 of the network's companies that plausibly pay creators before paid research. For Shams's 28 companies it picked Notion, Shopify, Google, Microsoft, Lyft, Intuit, Staples Canada, Questrade.

- 2026-12-05: Brands come from the user's network (Shams): the companies people they know (or friends of friends) work or worked at, minus schools, government and clubs, current colleagues first, up to 10. Research only checks which pay creators. Saves are marked `source: network`; older saves research again. With no network, it falls back to niche discovery.

- 2026-12-05: Removed the hardcoded brand deals and `NEXT_PUBLIC_MOCK_BRAND_DEALS` (Shams). The button runs find_brand_deals again, which reuses saved deals for free.

- 2026-12-05: One list, "Who can get you in": people you know first (tagged You know them / Friend of a friend), then the creators each brand paid, same columns (Shams). Dropped the brand count and the "Matched to what you make" line.

- 2026-12-05: Warm ways in come first (Shams): people you know (or a friend of a friend) who work or worked at a brand, or creators you know who did a sponsored post. Built from saved job histories and people.info.sponsored_post only, no research (`src/features/paths/brand-routes.ts`). First real hit: Jonathan McKesey works at Notion. Research on whether network companies pay creators (step 2) is on hold.

- 2026-12-05: Layout D, creator list (Shams, from 5 mockups: brand rows, video wall, list + detail, creator list, shelves). One row per paid creator with video, brand that paid and Ask for an intro; brand chips filter; brand contacts in a short list below. Replaces the brand cards.

- 2026-12-05: No Meta developer token, so no Branded Content Library for now (Shams). For design work, `NEXT_PUBLIC_MOCK_BRAND_DEALS=true` makes "Find brand deals for me" show hardcoded deals (`src/features/paths/brand-deals-mock.json`) with no agent or credits.

- 2026-12-05: Instagram reels play on the card through instagram.com/<path>/embed/ (no key). Real Meta Branded Content Library data needs Meta's `branded_content_search` API with a token and an ID check; findings in `docs/research/meta-branded-content.md` (Shams chose A and C).
- 2026-12-05: Cards restyled to the shams-design defaults: 2 wide columns, mono section labels with hairlines, fit line clamped to 2 lines, the long paid quote dropped, quieter Draft pitch.

- 2026-12-05: Brand deals move from auth app_metadata to a `user_brand_deals` table. app_metadata is copied into the session cookie, and the deals with video titles made requests fail with HTTP 431 (headers too large).

- 2026-12-05: One big video per brand card, with small thumbnails of the other sponsored posts underneath to switch (Shams). Keeps cards short.

- 2026-12-05: Show the sponsored videos themselves (Shams). YouTube posts show a thumbnail that plays on the card, and YouTube's free oEmbed lookup replaces Autumn's title and creator. It caught a wrong creator (CodeRabbit video credited to Sonny Sangha, really ByteGrad).

- 2026-12-05: Don't save who the user is while testing (Shams). Brand deals are saved on the Supabase login (auth `app_metadata.brand_deals`); Path passes the user's name as `me` and it is looked up fresh. Replaces `set_my_profile` and `app_metadata.public_profile`, both removed.

- 2026-12-05: Warm way in is a creator the brand already paid, not a cold message to the brand (Shams). Research returns one row per sponsored post (Meta Branded Content Library, Paid partnership labels, YouTube paid promotion), grouped by brand. Cards list the paid creators with Ask for an intro; the brand contact moves to a small Pitch directly line.

- 2026-12-05: The signed-in user is the creator (Shams). `find_brand_deals` takes no creator; it reads the user's name and profile from Supabase auth `app_metadata.public_profile`, set once by the new `set_my_profile` tool. No new table.

- 2026-12-05: Save the full brand list on the creator (`info.brand_deals`) and reuse it, like the other research tools. Contacts are also saved so `get_warm_lead` can route to them.
- 2026-12-05: Brand cards replace the route columns on the stage until a newer route search or a click.

- 2026-12-05: Niche is optional. Autumn works it out from public posts, so a creator can just give their name.

- 2026-12-05: Build both directions, creator side first (Shams).
- 2026-12-05: Reuse `get_warm_lead` for the route to the partnerships contact instead of a new route search.

## Surprises

- First network run for Shams: 7 brands (Notion, Staples Canada, IBM, Intuit, Shopify, Scotiabank, Lyft), each with a named partnerships contact and someone he knows. Most posts are TikTok, Instagram or LinkedIn, not YouTube. TikTok's oEmbed no longer returns a thumbnail.

- Shams's own login ran niche research (task `892a2ffcffb34aec`): Hostinger and Warp, 2 posts, no one in his network at either. That's what led to network-first brands.

- The eve agent in `pnpm dev` keeps the tool code it started with. After moving deals to the table, it still read and wrote app_metadata, found nothing, and ran fresh research (task `8175c16d94fd4476`, 62 credits) that bloated the cookie again. Restart `pnpm dev` after changing agent tools or what they import.
- One Instagram reel Autumn found (`DeUURhjtTQr`) shows "may have been removed" in the embed; another reel plays fine.

- Run for Shams Haroon (task `f959d7dec33a4bb1`, 119 credits): 4 brands (Replit, Notion, Xano, CodeRabbit), 12 sponsored posts, all YouTube or Instagram, but only 1 named brand contact. Autumn's checker blanks a creator name when the page doesn't state it, even with the channel link, so the mapper now fills names from @handles, platform from the post link, and brand from its website.

- The dev account's saved identity resolved to `github.com/vincentwong`, not the demo's `github.com/vinceklw`, so the first brand deals were for the wrong Vincent Wong.

- The Jayant run cost 91 credits, three times the guess. Autumn spends most of it checking rows.
- Proof cells came back with source IDs but no lookup table, so no links. Added a `sponsorship_url` column to ask for the link directly. Not yet tested live.
- Only 1 of 5 rows had a creator program link.

## Outcome
