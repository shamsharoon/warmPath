# Faster Autumn, with live results

## Purpose

Autumn searches took 30s to almost 5 minutes, and the user saw nothing until the end. Show the first results within about 10–30s and keep the full search running, with no timeout.

## Findings

- Past runs (Autumn task list): one-person lookups took 9–72s, 5–10 row searches 30–230s, and brand deals (12 rows) 190–285s.
- We started every task on `magpie` (cheapest). Autumn's docs say `scout` is the fast tier for tasks with known columns (`src/features/autumn/client.ts`).
- Same 5-row task, measured 2026-12-05: `scout` took 38s and 16 credits; `magpie` took 47s and 16 credits. On both, rows could be read mid-run, and `state?wait=25` woke up as soon as rows changed.
- `magpie` showed 22 rows mid-run and then cut them to 5, so live rows must replace the previous list each check.
- `agent/lib/autumn-run.ts` read rows only after `done`.
- `get_warm_lead` looked up the requester and then the target one after the other: two Autumn waits before the main search.
- eve: an `async *task` workflow tool can `yield` progress. The client puts the latest snapshot in `part.output` while `part.state` is `running`.

## Steps

- [x] 1. Switch tasks to `scout`. Proof: probe above.
- [x] 2. `streamAutumnTask` yields the rows found so far on every check; `runAutumnTask` drains it. No 30-minute cap any more. Proof: typecheck, `eve build`, live run below.
- [x] 3. Every Autumn tool yields `{ researching, stage, found }` while it runs. Proof: live `find_people_for_goal` (3 people) through `eve dev`: first update at 1.9s, 3 rows at 29.9s, done at 31.5s, 16 credits.
- [x] 4. `get_warm_lead` looks up both people at the same time. Proof: live run from saved people, done in 1.9s. Not yet run with two Autumn lookups at once.
- [ ] 5. Chat shows the stage and "N found so far" (built in `chat-panel.tsx`). Proof: hand check in the browser.
- [ ] 6. On branch `brand-deals`: `find_brand_deals` yields partial brands as `preview` and the stage draws them while research runs. Patch kept outside the repo; apply after `brand-deals` merges `main`.

## Decision Log

- 2026-12-05: `scout` for every task, not only lookups. It was faster at the same credit cost in the one comparison.
- 2026-12-05: re-read all rows on each check instead of paging from a cursor, because Autumn can drop or rewrite rows mid-run. At most about 60 rows, so this stays cheap.

- 2026-12-05: built on `main` in worktree `warmPath-autumn-speed`, not on `brand-deals`, so merging to `main` does not pull in brand-deals work that is still waiting on a hand check.

## Surprises

- Autumn can shrink the row list mid-run (22 → 5 on `magpie`).

## Outcome

(pending)
