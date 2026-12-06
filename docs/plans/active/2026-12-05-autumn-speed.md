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
- [x] 7. Live activity feed (Autumn's thoughts and searches from `GET /task/{id}/stream?verbose=1`), a ticking timer, and names as they land, in the chat. Proof: live runs below, lines every 2–15s.
- [x] 8. Early finish: return and stop Autumn once three quarters of the rows are saved. Smaller first batches (3 people, 3 connectors, 5 contacts), "find more" with `moreFromTaskId`. Proof: people search 27.8s / 7 credits (was 38s / 16); find-more 26.4s / 7 credits, no repeats.
- [x] 9. Tell Autumn where to look and to save rows as soon as they are filled; the connector brief asks for one solid source per hop instead of every column in depth. Proof: route search Vincent → Julian 66s / 17 credits (was 78–231s / 24–35).
- [ ] 6. On branch `brand-deals`: `find_brand_deals` yields partial brands as `preview` and the stage draws them while research runs. Patch kept outside the repo; apply after `brand-deals` merges `main`.

## Decision Log

- 2026-12-05: `scout` for every task, not only lookups. It was faster at the same credit cost in the one comparison.
- 2026-12-05: re-read all rows on each check instead of paging from a cursor, because Autumn can drop or rewrite rows mid-run. At most about 60 rows, so this stays cheap.

- 2026-12-05: built on `main` in worktree `warmPath-autumn-speed`, not on `brand-deals`, so merging to `main` does not pull in brand-deals work that is still waiting on a hand check.

- 2026-12-05: Return once 75% of the asked rows are saved and stop Autumn (Shams: don't wait on the last row). 4 of 5, 3 of 3, 3 of 4.
- 2026-12-05: "Find more" is a new task with an "already found" list, not `continue` (see Surprises).
- 2026-12-05: "One solid source per hop" degraded routes: Vincent → Jonathan found 0 qualifying routes of 3 (only same-school on one hop). Shams: no degradation. The connector brief now names the qualifying evidence kinds (strength 2+), says same school alone does not qualify, looks for shared projects first (GitHub contributors, Devpost, then LinkedIn), and drops a candidate instead of saving it weak; route search back to 5 connectors. Retest: 4 qualifying routes of 5 at strength 3 on both hops, 77s / 20 credits. The old deep probe (magpie, 10 connectors) found 3 of 10 in 802s / 74 credits.

- 2026-12-06: traces show the model takes 1–3s per step; all the wait is Autumn (66s–2m39s). Route search now returns at 2 routes, any route after 45s, hard cap 90s (was 5 min). Name lookups stream into the chat and cap at 45s. Proof: Vincent → Julian, before 66s (rows came 1 at 52s, then 4 at the end), after 58s.

- 2026-12-06: brand deals moved to the same rules (Shams): any filled brand after 45s, 90s cap (was 2–3 min). Risk: a new brand's first row took 68s in one test, so a slow brand may now return nothing. Not yet run live.

- 2026-12-06: 90s cap on brands was too short: Nike returned nothing (1m43s turn, stopped early). Brand caps back to 2 / 2.5 / 3 min; the 45s rule stays, since it only fires once a brand is filled.

## Surprises

- While a task runs, `GET /task/{id}` returns no events; they appear only at the end. The live feed needs `/stream?verbose=1` (Autumn calls it legacy, so it could go away; the runner falls back to polling the state).
- After we stop a task early, a `continue` message stays queued forever and `/execute` answers `task_executing`. So "find more" starts a new task that skips the people already found.

- Autumn can shrink the row list mid-run (22 → 5 on `magpie`).

## Outcome

(pending)
