# Fix the guesses: "How well do you know them?"

Branch: `relationship-corrections`.

## Purpose

Warm Path guesses how well you know people from public evidence (same employer, shared project). When the guess is wrong, it tells you to ask someone you barely know. Let the user say "Well" or "Barely" on anyone's card, and rerank routes from saved data with no new research. Also make route loading faster and read the database correctly.

## Findings (2026-12-06)

- The ranker already had an unused override idea (`OwnerOverride`, `overrides: []` in `src/features/graph/load-supabase.ts`) and a global `relationships.confirmed` column. Neither is per user, so neither fits: a correction is about *your* tie only.
- Route search did three database round trips one after another: people + relationships, then people again for photos (`savedPhotoLinks` with all 151 URLs in one `.in()` query), then jobs and interests. About 220 to 240ms of database time per load (5-run median, Shams's account).
- The graph read every table with no paging. Supabase returns at most 1000 rows per request, so past 1000 people or relationships the graph would silently lose people.
- The hosted database is missing `saved_goals` (migration `20261205235300` never applied). Saving a goal fails on the live site.

## Steps

- [x] 1. Table `tie_corrections` (per login, per person, `close` or `barely`). Proof: `supabase/migrations/20261206120000_tie_corrections.sql`.
- [x] 2. Loader applies corrections to your own ties: Well → strength 3 (adds a tie if research had none), Barely → strength 1 (too thin to recommend). Proof: `pnpm check:corrections`, checks 1 to 8 pass.
- [x] 3. Backup routes ("closest to target") never go through someone you said you barely know. Proof: check "No route recommends asking someone you barely know" failed, then passed after the fix in `rank.ts`.
- [x] 4. Faster loads: one parallel round of reads, photos from the rows already read, paging past 1000 rows. Proof: 5-run medians before → after: browse 240 → 78ms, route 219 → 59ms, route 220 → 57ms.
- [x] 5. "How well do you know them?" on the person card, saving through server action `setTieCorrection` and reloading routes. Proof: typecheck passes.
- [x] 6. Apply the migrations to the hosted database (Shams said go, 2026-12-06). Applied `saved_goals` and `tie_corrections`. Proof: `pnpm check:corrections`, all 11 checks pass, including the database round trip.
- [ ] 7. Hand check in the browser (Shams). Proof: steps in the hand-off message.

## Rolling back

- Code: nothing is on `main`. Delete or ignore branch `relationship-corrections`.
- Database: the push only added two empty tables, and `main` reads neither of them except `saved_goals`, which main's code already expects. To remove the new one: `drop table public.tie_corrections;` in the Supabase SQL editor, then `supabase migration repair --status reverted 20261206120000`. Keep `saved_goals`: main's goal saving needs it.

## Decision Log

- 2026-12-06: Two answers, "Well" and "Barely", not a 1 to 5 scale. Clicking the chosen one again clears it. Fewer choices, and "barely" is the one that changes who to ask.
- 2026-12-06: Corrections only change the user's own ties. You can't know how well two other people know each other.
- 2026-12-06: "Barely" lowers the tie to strength 1 instead of hiding the person, so they can still be a target, and "Don't ask" (per search) stays a separate button.
- 2026-12-06: Keyed by login (`user_id`) and read by the user's profile URL (`owner_url`), because every graph loader, including the agent tools, already has the profile URL. Server only (service role), like `saved_goals`.
- 2026-12-06: Real-data checks live in `scripts/check-corrections.ts` (run with `pnpm check:corrections`), not a test framework: the project has no tests, and these need the real saved graph.

## Surprises

- The local Supabase stack would not start: the CLI (v3.0.0) asks for an image `postgrest:v17.1` that no registry has. The database round trip (check 10) waits for the hosted migration instead.
- The `supabase db push` showed `saved_goals` was never applied to production.

## Outcome
