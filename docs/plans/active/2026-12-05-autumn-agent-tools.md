# Autumn tools for the eve agent

## Purpose

Give the agent the Autumn tools it needs to fill the graph with sourced people and relationships. Ranking and path search stay in Vincent's graph tool; these tools only research and save.

## Findings

- `agent/tools/autumn_get_credits.ts` is the only tool. It uses `autumn()` and `fail()` from `agent/lib/autumn.ts`.
- `src/features/autumn/client.ts` already has `startTask`, `getState`, `getRows`, `continueTask`, `stopTask`, `getCredits`. `startTask` takes a prompt, a column schema, and `targetCount`. Every row cell has a source URL.
- A task runs for minutes. eve's `defineWorkflowTool({ task })` returns a receipt now and posts the result later as a `task.result` message (`node_modules/eve/docs/tools/tasks.md`), so the chat keeps moving.
- `fixtures/warm-path-sample.mock.json` already defines the column shapes: `autumn_relationships` (connector, candidate, type, date, evidence, shared context) and `autumn_candidates` (person, goal, fit evidence). Reuse these as the Autumn schemas so mocks and live runs match.
- No graph tables exist yet (Vincent owns them).

## Tools

| Tool | Input | Autumn asks for | Saves |
| --- | --- | --- | --- |
| `research_my_network` | user's name + profile URLs | people the user has worked with, with evidence | contacts (unconfirmed) + edges |
| `get_warm_lead` | target name/URL, connector URLs from the graph | links between each connector and the target, plus one extra hop | edges with type, date, evidence, source |
| `get_information` | one person's name/URL | role, employer, projects, links | person record |
| `find_people_for_goal` | goal text | candidates with fit evidence | candidate people |
| `autumn_get_credits` | none | (exists) | nothing |

All four new tools are background tasks. Each returns a short summary (counts + names), not raw rows.

## Steps

- [x] 1. Agree table shape with Vincent: `people`, `relationships` (from, to, type, date, evidence, source_url, confirmed). Proof: `supabase/migrations/20261205210857_people_and_relationships_only.sql` pushed; hosted DB lists only these two tables.
- [x] 2. Write `agent/lib/autumn-run.ts`: start → poll `getState` with sleep → `getRows`. Proof: a temporary background tool ran through the dev server; Autumn task `caa29c8e10da4286` returned 1 row for 2 credits.
- [x] 3. Save research to Supabase: `DB_UTILS.saveGraph`, `savePersonInfo`, `getSavedPerson` in `src/features/research/db/dbUtils.ts`. Proof: `vincent-to-julian.connectors-10.live.json` saved 12 people and 20 relationships; a second save added 0; person details saved and read back.
- [x] 4. `get_warm_lead` tool (`agent/tools/get_warm_lead.ts`). Proof: agent ran it live, Shams → Julian, 3 connectors, Autumn task `efb23c6ed8c84a52`, 22 credits; ranker returned the direct route; saving that run's rows added 4 people and 9 relationships, 10 of 17 Shams relationships carry a source URL.
- [ ] 5. `get_information` tool. Proof: live run saves one person.
- [ ] 6. `research_my_network` tool. Proof: live run on a team member saves contacts.
- [ ] 7. `find_people_for_goal` tool. Proof: "vector DB teammate" returns candidates with fit evidence.
- [ ] 8. Update `agent/instructions.md`: when to call each tool, search the graph first, research only when there is no route. Proof: `pnpm agent` picks the right tool.

## Decision Log

- 2026-12-05: `get_warm_lead` still returns the ranked result when saving fails, with `saved: { error }`, so a database problem never wastes the credits already spent.

- 2026-12-05: Tools do both: hand the normalized `Graph` to Vincent's ranker right away (fast), and save it to Supabase (reuse later without a new Autumn call). Saving starts from his `Graph`, not raw rows, so there is one mapping for every Autumn schema.
- 2026-12-05: Person details go in `people.info` (jsonb) instead of a new table, keeping to two tables. `relationships.key` (sha256 of from, to, type, source, evidence) stops duplicates.
- 2026-12-05: Save code lives in `src/features/research/db/` so app code can read it too, not only agent tools. Agent tools use an admin Supabase client (`src/lib/supabase/admin.ts`) because they have no user cookies.

- 2026-12-05: Keep only `people` and `relationships`; drop the 8 leftover tables (Shams).

- 2026-12-05: Background tasks, not blocking calls, so the chat doesn't freeze for minutes.
- 2026-12-05: Tools save to Supabase and return summaries; graph search reads the saved data.
- 2026-12-05: Scope adds `research_my_network` and `find_people_for_goal`. Skipped `continueTask` and `stopTask` tools.
- 2026-12-05: No credit guard in code (user's call). Autumn still needs a `targetCount`, so each tool sets a fixed one.

## Surprises

- 2026-12-05: Vincent added constraints and indexes to `relationships` by hand (no self-links, lower-case URLs, from/to indexes). They aren't in a migration file yet. His index build deadlocked one of our saves; a retry worked.
- 2026-12-05: Autumn can list the requester as their own connector without `route_type: "direct"`, so the normalizer makes a self-link. `saveGraph` now skips self-links; the ranker may still see them (tell Vincent).
- 2026-12-05: Unlike the old live fixtures, this run's cells resolved to source URLs.

- 2026-12-05: `AutumnRow` now keeps the original row in `raw`, so tools can pass `rows.map(r => r.raw)` to `normalizeAutumnConnectorRows`.
- 2026-12-05: The first `research_reuse` push sent an empty file (`pnpm db:new` hung before the write). Marked it reverted and pushed the real one.

- 2026-12-05: Vincent made `people` and `relationships` by hand in the hosted DB, next to 8 leftover tables from an earlier schema (Map, Person, Search, etc.). No code used them. Dropped them in the migration on Shams's call. Vincent's ranking code (`src/features/graph/`) still reads in-memory data, not these tables.
- 2026-12-05: `normalizeAutumnConnectorRows` reads *raw* Autumn cells (`{ value, source_id }`). `runAutumnTask` returns parsed `AutumnRow`s. One side has to change before step 4.
- 2026-12-05: `buildConnectorBrief` (`src/features/autumn/brief.ts`) already builds the `get_warm_lead` Autumn input. Step 4 can reuse it.
- 2026-12-05: Live sources came back `null` again, matching the citation gap in `HANDOFF.md`.

## Outcome
