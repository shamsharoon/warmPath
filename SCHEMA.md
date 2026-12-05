# Warm Path DB schema

Supabase project `rrptfxqrosrnddaoyjtv`, schema `public`.

Four tables: `people`, `relationships`, `person_interests`, `person_roles`.

## `people`

| column | type | notes |
| --- | --- | --- |
| `profile_url` | `text` PK | Lowercased. GitHub, LinkedIn `/in/`, or personal site URL. CHECK enforces `profile_url = lower(profile_url)`. |
| `name` | `text` nullable | Full name when known. |
| `info` | `jsonb` nullable | Saved research about the person, reused instead of a new Autumn call. Keys: `details` (from `get_information`: `current_role`, `current_employer`, `recent_projects`, ... each `{ value, source }`) and `goal_fit` (from `find_people_for_goal`: `goal`, `evidence`, `source`, `currentRole`, `location`). |
| `info_updated_at` | `timestamptz` nullable | When `info` was last saved. |

## `relationships`

One row per (pair, signal, source). A pair can have multiple rows across different signals or different sources for the same signal.

| column | type | notes |
| --- | --- | --- |
| `id` | `bigserial` PK | |
| `from_profile_url` | `text` FK → `people(profile_url)` | Lowercased. CHECK. ON DELETE CASCADE. |
| `to_profile_url` | `text` FK → `people(profile_url)` | Lowercased. CHECK. CHECK `from ≠ to`. |
| `kind` | `text` | What the current ranker (`src/features/graph/`) scores: `documented_collaboration` (3), `team_overlap` (2), `shared_affiliation` (1), `none` (0). Set from `type` by `src/features/research/kinds.ts`, which mirrors `SIGNAL_KINDS` in `normalize.ts`. |
| `type` | `text` | One of the signals below. `research_my_network` also writes `hackathon_teammates`, `coworkers`, `classmates`, `co_authors`, `event_co_speakers`, `public_interaction`. |
| `date` | `text` nullable | `YYYY-MM` or `YYYY-MM-DD` when the source had one. |
| `evidence` | `text` nullable | Human-readable claim. **If null, treat the row as a lead** — we found a page but didn't extract a specific claim. |
| `source_url` | `text` nullable | Direct citation. Safe to link. |
| `confirmed` | `boolean` NOT NULL default `false` | `true` = owner-verified ground truth. `false` = Autumn research. |
| `key` | `text` UNIQUE nullable | sha256 of from, to, type, source, evidence, set by agent tools. Same fields as the uniqueness rule below. |
| `created_at` | `timestamptz` default `now()` | |

**Indexes:** btree on `(from_profile_url)` and `(to_profile_url)`.

**Uniqueness:** UNIQUE `(from_profile_url, to_profile_url, type, evidence, source_url)` NULLS NOT DISTINCT. Re-ingests with `ON CONFLICT DO NOTHING` are safe.

### Signal types and ranking strengths

| type | strength | meaning |
| --- | --- | --- |
| `project_collaboration` | **3** | Specific co-authored repo, paper, hackathon project, shipped product. |
| `work_overlap` | 2 | Shared employer with role and date range. |
| `event_colocation` | 2 | Same conference, meetup, hackathon, podcast, panel. |
| `public_recognition` | 2 | One person publicly thanked, cited, endorsed, recommended the other. One-way by nature. |
| `social_signal` | 2 | Public interaction on X / Bluesky / LinkedIn / Threads (replies, reposts, quote tweets, visible likes). |
| `public_discourse` | 2 | Shared HN / Reddit / GitHub-issue / Stack Overflow thread. |
| `education_overlap` | 1 | Same school, program, lab, cohort, student club. |

**Edge-strength rules (ranker will apply these; UI can mirror them for badges):**

1. Base edge strength for a pair = `max` of per-row signal strengths above, considering only rows with `evidence IS NOT NULL`.
2. If **3+ distinct signal types** appear for the same pair (with evidence), bump strength by **+1**, capped at 3.
3. If **any** row for a pair has `confirmed = true`, pin edge strength to **3** regardless of signal.
4. If all rows for a pair have `evidence IS NULL`, the pair is a **lead** — no edge strength, surface separately.

### Derived edges

`work_overlap` rows are auto-derived from `person_roles` when two people share a company (one derived row per pair per company). Deriver lives at `scripts/derive-work-overlap.sql`; it's idempotent. Evidence text names both people, their roles, and team when known. Run after any bulk role ingest.

### Loader

`src/features/graph/load-supabase.ts` reads `people` + `relationships` and applies the strength rules above to produce the in-memory `Graph` the ranker consumes. The eve tool calls this via `src/features/paths/graph-live.ts`.

## `person_interests`

Public topics each person engages with. One row per `(person, topic, source_url)`.

| column | type | notes |
| --- | --- | --- |
| `id` | `bigserial` PK | |
| `profile_url` | `text` FK → `people(profile_url)` | Lowercased. CHECK. ON DELETE CASCADE. |
| `topic` | `text` NOT NULL | Short label (e.g. `"AI video editing"`, `"vector databases"`). |
| `summary` | `text` nullable | One-sentence description of how the person engages with this topic. |
| `evidence_type` | `text` nullable | `post` / `comment` / `repository` / `project_page` / `blog_article` / `profile_bio` / etc. |
| `surface` | `text` nullable | `github` / `linkedin` / `x_twitter` / `devpost` / `personal_site` / etc. |
| `source_url` | `text` nullable | Direct link to the evidence page. |
| `date` | `text` nullable | Best-effort date. |
| `confirmed` | `boolean` default `false` | |

**Indexes:** `(profile_url)`. UNIQUE `(profile_url, topic, source_url)` NULLS NOT DISTINCT.

**Gotchas:**
- Topic labels are **unnormalized** — `"AI video editing"` and `"ai-powered file system"` won't string-match. Use Jev / an embedding model for overlap.
- Autumn extracts topics mostly from GitHub repos and project pages. `like` / `comment` evidence types are theoretically supported but Autumn rarely returns them.
- People whose only public surface is a LinkedIn `/in/` page (no GitHub) currently have **0 interest rows** — Autumn can't scrape LinkedIn post content.

## `person_roles`

Public employment history per person. One row per role.

| column | type | notes |
| --- | --- | --- |
| `id` | `bigserial` PK | |
| `profile_url` | `text` FK → `people(profile_url)` | Lowercased. CHECK. ON DELETE CASCADE. |
| `company` | `text` NOT NULL | Employer name (e.g. `"Shopify"`, `"Scotiabank"`). |
| `team` | `text` nullable | Specific team or product area when named (e.g. `"Pricing & Agentic Payments"`). |
| `role` | `text` nullable | Job title. |
| `start_date` | `text` nullable | `YYYY` / `YYYY-MM` / `YYYY-MM-DD`. |
| `end_date` | `text` nullable | Same format. `NULL` means currently held. |
| `source_url` | `text` nullable | LinkedIn `/in/` page, resume PDF, personal site, etc. |
| `confirmed` | `boolean` default `false` | `true` for owner-verified roles. |

**Indexes:** `(profile_url)`, `(lower(company))`. UNIQUE `(profile_url, company, team, role, start_date)` NULLS NOT DISTINCT.

**Gotchas:**
- Some role rows have garbled dates (`"2026-08-0"`) or duplicates — Autumn sometimes misreads LinkedIn experience sections. Treat `person_roles` data as noisy. If a role looks implausible, check `source_url`.
- `team` is often `NULL` for interns and student-club roles. For Shopify specifically, Vincent's row has team `"Pricing & Agentic Payments"` (confirmed).

**From code:** `DB_UTILS` in `src/features/research/db/dbUtils.ts` reads and writes `people` and `relationships` (`loadGraph`, `getContacts`, `getSavedPerson`, `saveGraph`, ...). Agent tools save every Autumn result through it.

## Reading this for the UI

- An **edge** between A and B exists when there's at least one `relationships` row linking them with `evidence IS NOT NULL`. Treat as undirected except for `public_recognition`.
- A **lead** is a pair where all rows have `evidence IS NULL`. Show as a dashed line or muted badge; don't count toward route eligibility.
- **Rank order** of signals strongest-to-weakest matches the strengths table above.
- Draw `confirmed = true` edges differently (e.g. solid border, "verified" badge).
- When displaying a hop's evidence, join `relationships` with `people` on both sides to get names. `source_url` is safe to link to in all cases.
- To show "shared workplace" or "shared interests" chips on a profile card, read `person_roles` / `person_interests` directly rather than depending on derived relationships — the derivation is one-row-per-pair-per-company, but a profile card wants the full role list.

## Current size

~25 people, ~75 relationships, ~33 person_interests rows, ~63 person_roles rows.
