# Brand side: flip the creator view

## Purpose

Show the brand's side of a deal using research already saved: for one brand, which creators to work with and who can make the intro. No new Autumn research (Shams chose "flip the creator view" over a new brief tool).

## Findings (2026-12-05)

- Saved data is enough for a demo. Shams's login (`user_brand_deals`, user `39f97e4d`) has 9 brands: Notion, Staples Canada, IBM, Intuit, Shopify, Scotiabank, Lyft, Wealthsimple (2 to 3 paid posts each, named partnerships contact) and Palantir (none). 43 people have `info.sponsored_post`.
- `brand_deals_lookup(brand_keys)` (`supabase/migrations/20261206050000_brand_deals_lookup.sql`) already returns a brand's contact and up to 5 paid posts from saved people.
- `src/features/paths/brand-routes.ts` already finds people you know at each brand (job history) and creators you know with a sponsored post.
- The old brand network (`find_warm_path` with `network: "brand"`) reads the fake Stridewear fixture. Replace it, don't extend it.
- "Ask for an intro" on a creator row sends Path: find a warm route to the creator (`brand-deals.tsx:690`). Saved graph first, then `get_warm_lead` (Autumn, 1 to 3 min).

## Steps

- [x] 1. Pick the layout (Shams). Proof: B, in Decision Log.
- [x] 2. Brand view data: `fetchSavedBrands` in `actions.ts` plus `fetchBrandRoutes`. Proof: typecheck passes.
- [ ] 3. Brand view UI: `brand-side.tsx`, opened by the **Find creators** header tab. Built and checked in the preview browser on the dev login; Shams to check by hand, including Draft the outreach.
- [ ] 4. Agent: rule in `agent/instructions.md` for "Draft my pitch to <creator> for a paid post with <brand>". Proof: one chat run, no Autumn credits.

## Decision Log

- 2026-12-05: Flip the creator view from saved data, no new research (Shams, over "brand staffer with a brief" and "brand account").

- 2026-12-05: Shams asked for competing prototypes (exhaust the design space) and for pay info. Mocked A (picker + list), B (two columns), C (compare table) with saved Wealthsimple data. Pay is an estimate: $10–20 per 1K followers per post, a placeholder rule of thumb, not yet sourced.

- 2026-12-05: Shams picked B (two columns) from real in-app prototypes. Entry point: a "Find creators" header tab (live data only), not the old fake brand network. Clicking a creator selects it; Draft the outreach asks Path for a message to that creator. Prototype page deleted.

- 2026-12-06: Pay moves off Find creators and onto the brand deals page (Shams). Every paid creator row shows a typical payout from the 2026 rate guides by platform and follower tier, falling back to the platform's overall median, so never "Pay unknown". Brand rows and pitch rows show the brand's public affiliate terms. Table and sources: `src/features/paths/creator-pay.ts`, `docs/research/creator-pay.md`.

## Surprises

- No saved pay amounts anywhere. Only `creator.audience` (followers), and it's null for most posts (all Notion and Shopify posts).

## Outcome
