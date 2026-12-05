# Plan

**Goal:** show the HackAI judges how someone can use the people they already know to reach someone new. Recommend one person to ask, explain why with sources, and offer alternatives when they give the user a different route.

**Active plan:** focus on person-to-person introductions and discovery. Reuse the same graph and ranking for brand-to-person matching.

## Where I stopped

2026-12-05: scaffold deployed to https://warm-path-tawny.vercel.app (Vercel project `warm-path`, Supabase project `warm-path` via the Vercel integration, CLI linked). Stock shadcn. No tables yet. Email confirmation is off on hosted Supabase (hackathon). Sign-up proven on the live site. AI SDK (AI Gateway) and an Autumn client added; one real call to each worked. Model is Claude Haiku 5.5 for cheap testing (2026-12-05); switch `src/features/ai/model.ts` and `agent/agent.ts` back to Sonnet 5.5 or Gemini 4 Hydrogen for the demo. `pnpm dev` signs in automatically as `dev@warmpath.test`, no password.

## Features for the weekend

1. **Find a route to a named person.** Search the saved graph for a route through someone the user knows. Also support a route through two intermediaries when each link has evidence. For example, a club friend can ask a former teammate to introduce the user to the target.
2. **Find a person from a goal.** For “I want to work at a YC startup,” find relevant people at YC companies, show any sourced openings, and rank routes to them. For “I need a hackathon teammate who knows vector databases,” use an opt-in roster or supplied names and look for public projects that show hands-on experience. Track availability separately and leave it unknown when there is no confirmation.
3. **Compare introductions from different perspectives.** Recommend the best person to ask by default. Offer alternatives with stronger access to the target or a better reason for the two people to meet. Prefer a different first connector for a backup. Show the sources, the reasoning, and a draft ask grounded in the shared context.
4. **Find creators for a brand.** Start with a campaign brief and a brand-side list of known people, such as staff, agency partners, or past collaborators. Find creators who fit the brief and reuse the same path search to show whom the brand can reach through that network. Person-to-brand search can use the same graph by treating relevant staff at a target company as candidate endpoints.

## Research and ranking

- Use Autumn to find candidates and research specific links, such as shared projects, collaborations, and overlapping team roles. Save the people or companies involved, relationship type, date if known, and source for each link. Keep the user's own relationship confirmations alongside the research. Match identities by profile URL where possible.
- Search the saved graph first. If there is no supported route, ask Autumn to research a few promising connectors for one additional hop. A shared employer or uncertain identity can surface a lead to verify. Require evidence for every link before recommending a path.
- Score the user's relationship with the first connector, the strength and recency of each onward link, and the shared context for the ask. Rank the default recommendation by its weakest link, then use relevance and fewer intermediaries to break ties. Rank alternate perspectives by access to the target or shared context. Keep a candidate's fit for the goal and their availability separate from route strength.
- Let the user correct a relationship or identity and rerank from the saved graph. Use the language model to explain the scoring evidence and draft the ask. Compare rankings by hand on a few examples, including a close friend with weak access and a weaker contact with a direct tie.

## Next actions and owners

1. **Julian** owns the UI and the Eve agent. Build the interface for recommendations, alternatives, sources, and relationship corrections. Wire Eve to call the graph search tool and show its results.
2. **Shams** owns Autumn setup and research. Gather sourced information about people, projects, employers, and collaborations. Check whether Autumn can build relationships natively and return each relationship with evidence and dates where available. Share sample output and the findings with Vincent.
3. **Vincent** owns relationship building and the knowledge graph. Turn research and user confirmations into sourced links, implement path search and ranking, and expose the results through the tool Eve calls. Seed example routes through one and two intermediaries, with distinct connectors for ranking alternatives.

Agree on two handoffs early. Autumn should provide identities, relationship claims, and their sources to the graph. The graph tool should give Eve a recommended connector, alternate paths, the reason for each ranking, and evidence for each hop. If Autumn can build relationships natively, assess which outputs Vincent can use as graph inputs.

## Live demo

Search a prepared graph live for a named person and show two routes with different strengths. Correct a relationship and show the recommendation change. Then search for a vector database teammate and show how a public project establishes skill while the graph establishes a route. Use the four minutes to show the recommendation and its evidence. Bring in the brand example if the brand-side network is ready.

## Backlog

- Full network map UI.
- Brand deal research from public campaign examples and pre-indexing selected brands.
- Event introductions from a supplied roster.
