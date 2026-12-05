# Warm Path mock fixtures

Use these files to build the graph, ranking, Eve tool, and UI without an Autumn key or a live research run.

| File | What's inside |
| --- | --- |
| [`warm-path-sample.mock.json`](warm-path-sample.mock.json) | Fully fictional people, companies, and URLs. Includes known contacts, nine relationship rows, three candidate rows, and five proposed ranking scenarios. |
| [`vincent-to-julian.mock.json`](vincent-to-julian.mock.json) | A hand-authored example based on public CutOS team credits. Shows a direct route and two possible intermediaries. It does not represent a live Autumn response or anyone's willingness to introduce. |

The synthetic fixture has raw research rows at `autumn_relationships.output.rows` and `autumn_candidates.output.rows`. The CutOS fixture has them at `output.rows`. Each cell wraps a `value` and an optional `source_id`. The mocks include `_sources` so the app can exercise citation display. Live output may omit that lookup, so the app should handle citations it cannot resolve.

Use `networks[].known_contacts` in the synthetic fixture for the user's side of the graph. Use `ranking_cases` to compare the default recommendation, alternatives, and the effect of a user correction. The expected outcomes are examples for developing the ranking rules.
