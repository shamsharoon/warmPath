# Warm Path DB schema

Supabase project `rrptfxqrosrnddaoyjtv`, schema `public`.

Two tables: `people` and `relationships`.

## `people`

| column | type | notes |
| --- | --- | --- |
| `profile_url` | `text` PK | Lowercased. GitHub, LinkedIn `/in/`, or personal site URL. CHECK enforces `profile_url = lower(profile_url)`. |
| `name` | `text` nullable | Full name when known. |

## `relationships`

One row per (pair, signal, source). A pair can have multiple rows across different signals or different sources for the same signal.

| column | type | notes |
| --- | --- | --- |
| `id` | `bigserial` PK | |
| `from_profile_url` | `text` FK → `people(profile_url)` | Lowercased. CHECK. ON DELETE CASCADE. |
| `to_profile_url` | `text` FK → `people(profile_url)` | Lowercased. CHECK. CHECK `from ≠ to`. |
| `type` | `text` | One of the 7 signals below. |
| `date` | `text` nullable | `YYYY-MM` or `YYYY-MM-DD` when the source had one. |
| `evidence` | `text` nullable | Human-readable claim. **If null, treat the row as a lead** — we found a page but didn't extract a specific claim. |
| `source_url` | `text` nullable | Direct citation. Safe to link. |
| `confirmed` | `boolean` NOT NULL default `false` | `true` = owner-verified ground truth. `false` = Autumn research. |

**Indexes:** btree on `(from_profile_url)` and `(to_profile_url)` for traversal.

**Uniqueness:** UNIQUE `(from_profile_url, to_profile_url, type, evidence, source_url)` NULLS NOT DISTINCT. Re-ingests with `ON CONFLICT DO NOTHING` are safe.

### Signal types

Order roughly strongest to weakest for ranking:

| type | meaning |
| --- | --- |
| `project_collaboration` | Specific co-authored repo, paper, hackathon project, shipped product. |
| `work_overlap` | Shared employer with role and date range. |
| `event_colocation` | Same conference, meetup, hackathon, podcast, panel. |
| `education_overlap` | Same school, program, lab, cohort, student club. |
| `public_recognition` | One person publicly thanked, cited, endorsed, recommended the other. |
| `social_signal` | Public interaction on X/Twitter/Bluesky/LinkedIn/Threads — replies, reposts, quote tweets, visible likes. |
| `public_discourse` | Shared HN/Reddit/GitHub-issue/Stack-Overflow thread. |

## Reading this for the UI

- An edge between A and B exists when there's at least one row with `evidence IS NOT NULL` linking them.
- Direction is semantic: a row's `from → to` reflects the direction the evidence surfaces (e.g. requester → connector). For most ranking purposes you can treat edges as undirected, except `public_recognition` which is inherently one-way.
- `confirmed = true` rows override Autumn research for the same pair.
- Rows with `evidence IS NULL` are leads — don't count toward edge strength, but worth showing as "we found a page but haven't verified it."

## Current size

Roughly 25 people and 75 relationships at the time of writing.
