# Warm Path handoff

Updated 2026-12-05. Repo: `/Users/user/Desktop/warmpath`. Active remote: `https://github.com/shamsharoon/warmPath`. The earlier `hackai-stan` repo was the planning repo. Read `AGENTS.md` and `PLAN.md` for project conventions and scope. `CLAUDE.md` points to `AGENTS.md`.

## Product and ownership

- Person-to-person is the main demo. Support a named target, a route via one or two intermediaries, and goal-based discovery such as finding a teammate with vector database experience or a person at a YC startup. Brand-to-person matching can use the same graph with a brand's own contacts.
- Julian owns the UI and the Eve agent that calls tools. Shams owns Autumn setup and research, including exploring its native relationship output. Vincent owns relationship building, the knowledge graph, path search, and ranking.
- Autumn does the public research and discovers the connector pairs. Eve can call Autumn again if a hop needs more evidence. Warm Path stores the findings and ranks both hops automatically from the available evidence. User confirmations and preferences are optional overrides after the first ranking.
- Return one default recommendation and useful alternatives from different perspectives. The default favors the path with the strongest weakest link. Alternatives can favor strongest access to the target or most relevant shared context. Keep candidate fit and availability separate from introduction strength. A shared repo or employer can suggest a lead. Stronger collaboration evidence and user confirmation can raise it. If a direct relationship is documented, offer it alongside the introduction options.

## Autumn interface and live experiments

- The repo client is `src/features/autumn/client.ts`, with row normalization in `src/features/autumn/rows.ts`. The client submits a brief and explicit columns to `/task/start`, then polls state and reads `/task/{task_id}/output`. The live probes used `version: "magpie"` and `clarify: false`.
- The brief asked Autumn for up to ten distinct, unranked mutual collaborators it discovered itself, with evidence for both hops. We supplied these public identities: requester `https://github.com/VinceKLW` and target `https://github.com/JulianCruzet`. `target_count: 10` capped the candidate pool. We did not use a ranking-off parameter or request a score or rank column. Autumn picks the candidates it finds, and Warm Path should ignore row order when ranking.
- The schema used `connector_name`, `connector_profile_url`, `target_profile_url`, `route_type`, `requester_to_connector_evidence`, `connector_to_target_evidence`, and `relationship_date`. The raw response wraps rows under `rows`. Cells contain `value` and can include `source_id`, `source_ids`, `reasoning`, or `evidence`.
- Task `75439386cd5f44a8` used 24 credits and returned one direct route plus Ali Shamsi and Ahmed Elshikh as possible intermediaries. Task `816a9b4a6fbf41ad` used 35 credits and returned ten distinct intermediaries, excluding the direct route. Ali Shamsi, Jonathan David McKesey, and Eric Beaulne had different project evidence on each side in the second run. Seven rows relied on the same shared `otu-webring` repository. A cited claim in the response still needs to be checked before treating it as a confirmed relationship.
- **Citation gap:** both live output responses contained source IDs but lacked the row-level `_sources` lookup shown in Autumn's docs. The current parser uses `_sources` to resolve URLs and would otherwise return `null` for those citations. A possible next probe is to request explicit public URL fields for each hop and see whether the live output supports them. This has not been tested. Do not present unresolved IDs as verified citations.

## Local fixtures

| File | Use |
| --- | --- |
| `fixtures/warm-path-sample.mock.json` | Fictional contacts, raw Autumn-shaped research rows, and expected ranking cases. Covers competing connectors, an extra hop, identity ambiguity, weak evidence, a user correction, and brand-to-person. |
| `fixtures/vincent-to-julian.mock.json` | Hand-authored three-row sample based on public CutOS credits, with resolvable mock citations. |
| `fixtures/vincent-to-julian.live.json` | Raw response for the three-row live run. |
| `fixtures/vincent-to-julian.connectors-10.live.json` | Raw response for the ten-connector live run. |

The ranking and knowledge graph have not been implemented in this session. A practical next step is to prove the graph and ranking against `warm-path-sample.mock.json`, then import the real response and preserve unresolved evidence. Shuffling the Autumn rows should leave the ranking unchanged. Marking a connector as someone the user would not ask should change the recommendation without a new research call.

## Implementation brief for Claude: automatic ranking with Jev

**Goal:** given a requester, a named person or goal, and Autumn's evidence, recommend whom to ask and show an alternative when it gives the requester a meaningfully different route. Produce the first result with zero relationship ratings or confirmations from the user.

1. **Normalize evidence per hop.** Turn each Autumn pair row into observations for the requester-to-connector and connector-to-target links. Identify people by profile URL and group observations by pair and project. Store the relationship type, evidence summary, project and source URLs, and date if available. Keep the original row for inspection. Multiple citations to one project count once. Preserve unresolved sources as leads. Autumn owns discovery and follow-up research.
2. **Add a pure TypeScript baseline.** Use `src/features/graph/` for graph construction and ranking if the repo has no existing graph module. Start with levels 3 for documented collaboration, 2 for specific team overlap, 1 for shared affiliation, and 0 for missing or rejected evidence. Recommend paths only when every hop scores at least 2. Search up to two intermediaries. Sort by weakest hop, then fewer hops, independent collaborations, and recency when comparable. Use a stable final tiebreaker. Keep the closest-to-target view separate and preserve the option to contact an already-known target directly.
3. **Add Jev for shared-context relevance.** Pass the query and sourced excerpts from an eligible path to TypeSafe AI's Jev via the repo's Vercel AI Gateway. Use a typed choice: `directly_relevant`, `adjacent`, `unrelated`, or `insufficient_evidence`. Example question: “For an introduction to discuss vector search, does this documented collaboration give the connector a concrete reason to introduce these people?” Apply the result to the best shared-context view. Keep path validity, edge strength, and the default ranking in TypeScript. Jev's model confidence is not a measure of personal closeness. Preserve the baseline when Jev is unavailable or the evidence is insufficient. Check the installed AI SDK version against [Vercel's Jev integration guide](https://vercel.com/i/jev-integrations) before picking the Gateway interface.
4. **Choose useful backups.** Prefer a different first connector, and check whether alternatives share an onward person or the same underlying project. For otherwise comparable routes, try removing the strongest project and checking which route still has independent support. Keep this as a tiebreaker so a single well-documented collaboration can still qualify.
5. **Expose results to Eve.** Have `find_connection` return the default recommendation, alternatives labeled by perspective, per-hop evidence, and leads. If no route qualifies and a promising route has one weak hop, optionally return a specific research gap for Eve to send to Autumn. Add the returned observations and rerun the same ranker. Leave willingness to introduce and target availability unknown unless supplied.

**Verify with fixtures first.** With zero user feedback, a documented collaboration should outrank a shared repo. Shuffling rows or duplicating a citation should leave the baseline unchanged. Use the same eligible routes for two goals, such as vector search and meeting Julian at a hackathon, and verify that Jev can change the shared-context result without changing graph eligibility. Check that a Jev failure still returns the baseline result. For the demo, show one default and one genuinely different alternative, with sourced reasons for each.

## Git state at handoff

- Local `main` is synced with `origin/main` after rebasing and pushing. Commit `d8824d5` contains the plan and ownership update. Commit `f02426e` contains the labeled mock fixtures and their guide.
- The raw live responses, this handoff, the link from `AGENTS.md`, and the latest automatic-ranking edits to `PLAN.md` remain local changes.
- An Autumn key was available locally in `.env.local`. Load it from the environment when needed. Keep credentials out of fixtures, notes, and tool output.
