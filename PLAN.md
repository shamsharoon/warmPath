# Plan

**Goal:** show the HackAI judges how someone can use the people they already know to reach someone new. Recommend one person to ask, explain why with sources, and offer alternatives when they give the user a different route.

**Autumn agent tools:** done, see [docs/plans/done/2026-12-05-autumn-agent-tools.md](docs/plans/done/2026-12-05-autumn-agent-tools.md). Branch `autumn-agent-tools`.

**Active plan:** focus on person-to-person introductions and discovery. Reuse the same graph and ranking for brand-to-person matching.

## Where I stopped

2026-12-06, branch `relationship-corrections`: "How well do you know them?" (Well / Barely) on every person card reranks routes from saved data; route loading is about 3.5x faster and pages past 1000 rows. Plan: [docs/plans/active/2026-12-06-relationship-corrections.md](docs/plans/active/2026-12-06-relationship-corrections.md). Tables `tie_corrections` and the missing `saved_goals` are now on the hosted database; `pnpm check:corrections` passes 11 of 11. Not merged to main. Next: hand check in the browser, then merge.

2026-12-05, branch `brand-deals`: brand deals, creator side. Plan: [docs/plans/active/2026-12-05-brand-deals.md](docs/plans/active/2026-12-05-brand-deals.md). The brand deals page lists warm ways in first (people you know who work at a brand, or creators you know who did a sponsored post), then the creators each brand paid, then brand contacts. Rebased on main (2026-12-05, after 7a5a9a1); warm ways in and find_brand_deals start from the signed-in profile. Next: brand side with real research.

2026-12-05: Autumn is faster and streams. Tasks run on `scout`; the chat shows Autumn's live thoughts and searches, a timer, and names as they land; runs return once 75% of rows are saved; first batches are small with "find more"; briefs say where to look. People search about 28s / 7 credits, route search about 66s / 17 credits. Plan: [docs/plans/active/2026-12-05-autumn-speed.md](docs/plans/active/2026-12-05-autumn-speed.md). Next: hand check the live feed in chat, then add live brand cards on `brand-deals`.

2026-12-05: scaffold deployed to https://warm-path-tawny.vercel.app (Vercel project `warm-path`, Supabase project `warm-path` via the Vercel integration, CLI linked). Stock shadcn. No tables yet. Email confirmation is off on hosted Supabase (hackathon). Sign-up proven on the live site. AI SDK (AI Gateway) and an Autumn client added; one real call to each worked. Model is Claude Haiku 5.5 for cheap testing (2026-12-05); switch `src/features/ai/model.ts` and `agent/agent.ts` back to Sonnet 5.5 or Gemini 4 Hydrogen for the demo. `pnpm dev` signs in automatically as `dev@warmpath.test`, no password.

Plaza prototype (from branch `mii-spike`, 2026-12-05, Julian, from Vincent's idea), **behind the `NEXT_PUBLIC_ENABLE_PLAZA` flag, off by default**: with it off, normal users see none of it (no Plaza tab, no Practice button, the practice/voice/avatar APIs answer 404, no Ali). Set `NEXT_PUBLIC_ENABLE_PLAZA=true` locally to try it. A **Plaza** tab shows the network as 3D characters built from parts (`src/features/plaza/character/`); each look comes from `lookFor(id)` or, from a headshot, `/api/avatar/from-photo` (vision model through AI Gateway; LinkedIn blocks fetching photos without sign-in, so feed it an image). Click someone and the camera walks up; **Practice** opens a voice rehearsal with an AI persona built from their public evidence and background. Voices are Grok TTS / MAI-Voice through AI Gateway (no ElevenLabs), mic via gpt-4o-mini-transcribe. Prototype-only data: Ali Shamsi's (live id `shambo2`) headshot look (`src/features/avatar/seeded-looks.ts`) and fallback background (`src/features/practice/profiles.ts`).

## Features for the weekend

1. **Find a route to a named person.** Search the saved graph for a route through someone the user knows. Also support a route through two intermediaries when each link has evidence. For example, a club friend can ask a former teammate to introduce the user to the target.
2. **Find a person from a goal.** For “I want to work at a YC startup,” find relevant people at YC companies, show any sourced openings, and rank routes to them. For “I need a hackathon teammate who knows vector databases,” use an opt-in roster or supplied names and look for public projects that show hands-on experience. Track availability separately and leave it unknown when there is no confirmation.
3. **Compare introductions from different perspectives.** Recommend the best person to ask by default. Offer alternatives with stronger access to the target or a better reason for the two people to meet. Prefer a different first connector for a backup. Show the sources, the reasoning, and a draft ask grounded in the shared context.
4. **Find creators for a brand.** Start with a campaign brief and a brand-side list of known people, such as staff, agency partners, or past collaborators. Find creators who fit the brief and reuse the same path search to show whom the brand can reach through that network. Person-to-brand search can use the same graph by treating relevant staff at a target company as candidate endpoints.

## Research and ranking

- Give Autumn the requester's public identity and their target or goal. Autumn discovers connectors and researches both sides of each introduction. Save the people or companies involved, relationship type, date if known, and source for each link. Match identities by profile URL where possible.
- Search the saved graph first. If there is no supported route, ask Autumn to research a few promising connectors for one additional hop. A shared employer or uncertain identity can surface a lead to verify. Require evidence for every link before recommending a path.
- Compute the first ranking automatically from the evidence for each hop. A documented collaboration ranks above an overlapping team role, and a shared employer or contributor list alone is a lead. Count independent collaborations rather than repeated citations to the same project. Treat unresolved citations or identities as leads until the evidence is usable. Show the observed evidence for each hop and leave personal closeness and willingness to introduce unknown.
- Rank the default route by its weakest hop. Break ties with independent collaborations, recency when dates are known, and fewer intermediaries. Rank alternate perspectives by access to the target or shared context. Keep a candidate's fit for the goal and their availability separate from route strength.
- The initial ranking requires no contact ratings or confirmations. A user can optionally correct a relationship or identity and rerank from the saved evidence. Use the language model to explain the scoring evidence and draft the ask. Compare against fixture cases with zero user feedback first, then check that an optional correction changes the result.

## Next actions and owners

1. **Julian** owns the UI and the Eve agent. Build the interface for recommendations, alternatives, sources, and relationship corrections. Wire Eve to call the graph search tool and show its results.
2. **Shams** owns Autumn setup and research. Gather sourced information about people, projects, employers, and collaborations. Check whether Autumn can build relationships natively and return each relationship with evidence and dates where available. Share sample output and the findings with Vincent.
3. **Vincent** owns relationship building and the knowledge graph. Turn Autumn's research into sourced links, implement automatic path search and ranking, and expose the results through the tool Eve calls. Seed example routes through one and two intermediaries and use optional user feedback to adjust results after the first pass.

Agree on two handoffs early. Autumn should provide identities, relationship claims, and their sources to the graph. The graph tool should give Eve a recommended connector, alternate paths, the reason for each ranking, and evidence for each hop. If Autumn can build relationships natively, assess which outputs Vincent can use as graph inputs.

## Live demo

Search a prepared graph live for a named person and show two routes with different strengths. Correct a relationship and show the recommendation change. Then search for a vector database teammate and show how a public project establishes skill while the graph establishes a route. Use the four minutes to show the recommendation and its evidence. Bring in the brand example if the brand-side network is ready.

## Backlog

- Full network map UI.
- Brand deal research from public campaign examples and pre-indexing selected brands.
- Event introductions from a supplied roster.
