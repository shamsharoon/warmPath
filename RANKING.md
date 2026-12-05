# Ranking + Jev flow

How the graph is built, how an edge gets a strength score, and how the ranker picks a default route, alternatives, and research gaps.

## End-to-end

```mermaid
flowchart TD
  Q["Query<br/>requester + target|goal + topic"]
  SB[("Supabase tables<br/>people<br/>relationships<br/>person_roles<br/>person_interests")]
  DER["derive-work-overlap.sql<br/>person_roles → work_overlap rows"]
  LOAD["Graph loader<br/>group rows by pair"]
  STR["Compute edge strength<br/>(rules below)"]
  G["Graph<br/>people + edges"]
  PATHS["findAllPaths<br/>up to 2 intermediaries"]
  DEF["pickDefault<br/>every hop ≥ 2"]
  CLOSE["pickClosestToTarget<br/>last hop ≥ 2"]
  BACK["pickBackup<br/>different first connector"]
  JEV["pickBestSharedContext<br/>Jev scores each eligible path vs topic"]
  GAP["findResearchGap<br/>fires if no default + near-miss hop"]
  OUT["FindConnectionResult<br/>default + alternatives + leads + gap"]

  Q --> LOAD
  SB --> DER
  DER --> SB
  SB --> LOAD
  LOAD --> STR
  STR --> G
  G --> PATHS
  PATHS --> DEF
  PATHS --> CLOSE
  PATHS --> BACK
  PATHS --> JEV
  PATHS --> GAP
  DEF --> OUT
  CLOSE --> OUT
  BACK --> OUT
  JEV --> OUT
  GAP --> OUT
```

Notes:
- The loader (`src/features/graph/load-supabase.ts`) reads `people` + `relationships`. `person_roles` is pre-materialised into additional `work_overlap` rows via `scripts/derive-work-overlap.sql` (idempotent) before the loader runs. `person_interests` is **not yet folded in** — see "What this does NOT do (yet)" below.
- The eve tool (`agent/tools/find_warm_path.ts`) calls `src/features/paths/graph-live.ts`, which adapts the ranker's output into Julian's `PathResult` seam.
- Julian's prototype UI still reads `src/features/paths/graph.ts` (fixture-based). Both modules export the same `PathResult` shape so switching is a one-line import change when the UI is ready.
- Jev is optional. If the Vercel AI Gateway is unavailable or the query is empty, the default and backup still ship.
- Research gap fires only when no path is eligible as default *and* the top near-misses all fail on a comparable hop.

## Edge strength for one pair

```mermaid
flowchart TD
  ALL["All relationships rows for pair (A, B)"]
  CONF{Any row<br/>confirmed = TRUE?}
  CONF3["strength = 3<br/>(owner-verified override)"]

  EV{Any row has<br/>evidence NOT NULL?}
  LEAD["isLead = TRUE<br/>no strength<br/>exclude from default route"]

  BASE["base = max per-row strength<br/>project_collaboration = 3<br/>work_overlap / event_colocation /<br/>public_recognition / social_signal /<br/>public_discourse = 2<br/>education_overlap = 1"]

  CNT{3+ distinct<br/>signal types<br/>with evidence?}
  BONUS["base = min(base + 1, 3)"]

  OUT["edge.strength = base<br/>edge.independentCollaborations = distinct source_url count<br/>edge.mostRecentDate = max(row.date)"]

  ALL --> CONF
  CONF -- yes --> CONF3 --> OUT
  CONF -- no --> EV
  EV -- no --> LEAD
  EV -- yes --> BASE
  BASE --> CNT
  CNT -- yes --> BONUS --> OUT
  CNT -- no --> OUT
```

The locked mapping from signal → strength:

| signal | strength |
| --- | --- |
| `project_collaboration` | 3 |
| `work_overlap` | 2 |
| `event_colocation` | 2 |
| `public_recognition` | 2 |
| `social_signal` | 2 |
| `public_discourse` | 2 |
| `education_overlap` | 1 |

## Ranking: the four perspectives

```mermaid
flowchart LR
  P[All paths<br/>length 1..3]
  ELIG{every hop<br/>strength ≥ 2?}
  LAST{last hop ≥ 2<br/>and earlier ≥ 1?}

  DEFAULT["default route<br/>sort by:<br/>1. weakest hop ↓<br/>2. fewer hops ↑<br/>3. independent collaborations ↓<br/>4. most recent date ↓<br/>5. stable tiebreaker"]

  CLOSE["closest_to_target<br/>sort by last-hop strength ↓<br/>then default order"]

  BACK["backup (same perspective as default)<br/>require different first connector<br/>prefer paths that don't share<br/>the default's projects"]

  JEVP["best_shared_context<br/>only runs if query has a topic<br/>Jev: directly_relevant /<br/>adjacent / unrelated /<br/>insufficient_evidence<br/>picks top directly_relevant"]

  P --> ELIG
  P --> LAST
  ELIG -- yes --> DEFAULT
  ELIG -- yes --> BACK
  ELIG -- yes --> JEVP
  LAST -- yes --> CLOSE
```

Rules recap:

- **Default:** weakest-hop sort. Guarantees at least `team_overlap` quality on every hop.
- **Closest to target:** relaxed on earlier hops (shared affiliation ok), but the hop into the target must be strong. Good when the target-side hop is what matters most.
- **Backup:** a second option through a *different* first connector. Prefer backups whose supporting projects don't already appear on the default route — this gives the user two genuinely independent asks.
- **Best shared context:** Jev decides which eligible path has the strongest topical reason to introduce. It cannot *elevate* a path that isn't already default-eligible; its job is to reorder among eligibles when the user has a specific topic in mind.

## Research gap

When no path is default-eligible but a few near-misses all fail on the same hop, the ranker emits a `researchGap: { from, to, reason }` so Eve can turn around and ask Autumn for more evidence on that specific pair. Only fires when **all** top near-misses agree on which hop is weak.

## What this does NOT do (yet)

- `person_interests` is not folded into edge strength or Jev. Jev currently scores against hop evidence only; interests live in their own table but don't participate in ranking.
- `role.team` matches above `role.company` matches don't get a strength bump yet. A `team_overlap` concept exists in the kind enum but isn't surfaced as a strength modifier.
- `public_recognition` direction isn't respected — one-way recognition still produces an undirected edge. Not a demo blocker.
- The "personal" network hard-codes Vincent's profile URL as the requester (`REQUESTER_BY_NETWORK` in `graph-live.ts`). Supabase sign-in → requester hookup is future work.
