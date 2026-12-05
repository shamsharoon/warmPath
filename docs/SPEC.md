> **Note (2026-12-05):** this is the planning spec, kept for reference. The scaffold differs on purpose: Supabase Postgres instead of Neon, and email + password sign-in instead of magic links. Don't build from this file step by step.

# Warm Path

## Goal
Help a creator reach someone they don't know (a bigger creator, a brand, a local shop) through someone they already know. Warm Path maps the creator's network from Stan's audience data (buyers, commenters, likers) plus public sources, finds the warm path to the target, explains why with sources, and drafts the ask to the person in the middle. Built for HackAI by Stan; it must run live in front of the judges. The pitch: it gives Stan Store creators a reason to buy Stanley, Stan's AI assistant, because it can plug into Stanley as a tool.

## Users and job
- **Who:** a creator (Stan-style: sells a product online) and, for the demo, judges trying it.
- **The one job:** "Who can get me to X, and what do I say to them?" The creator types a company, a person, or a plain question and gets a ranked warm path plus a ready ask.
- **Three goals** change what counts as a target and how the ask is written:
  - **Promote:** bigger creators in the creator's niche share their product.
  - **Partner:** a brand sponsors or partners with them.
  - **Retail:** a local shop stocks their physical product.

## Main flow
1. Open the app. Sign in with an email magic link.
2. **Map your network:** connect Stan audience data and paste your public links (Instagram, YouTube, TikTok, LinkedIn, X, GitHub, personal site). Either one alone is enough. Click "Map my network".
   - **Stan audience data:** we assume Stan has every creator's buyers, commenters and likers. Each has a name, an email or handle, and what they did (bought a product, commented 6 times, liked 20 posts). We can't reach Stan's systems at the hackathon, so v1 loads this from a file in a Stan-shaped format (JSON or CSV), with a seeded demo audience. The file loader sits behind one interface, so Stan's real data can replace it later.
3. A progress screen shows Autumn's research live: the source being read, people found so far, and credits used. Autumn looks up each audience member (by email or handle) for their job, company and past jobs, and finds the creator's public connections (collabs, podcasts, teammates). Mapping takes about 3 to 4 minutes for about 50 people, then a follow-up pass adds past employers (about 1 minute).
4. The **network map** appears, in the look of the team slides: sources, then people found (each with how you know them: bought, commented 6 times, collabed, and a source link), then companies they work at now (solid lines) and worked at before (dashed). Shared companies show a count (for example, "Shopify ×4").
5. Pick a goal (Promote, Partner, Retail; Partner by default) and search with a company, a person, or a plain question ("Who can connect me with someone at RBC?").
6. **Direct path:** the map dims everyone except the path (you, then the person you know, then the target). A card shows each path ranked, why (for example "Bought your program, commented 6 times · now at Notion", "Worked at RBC before"), and its source link. Ranking favours stronger ties: a buyer or a frequent commenter beats someone who liked one post, and a recent interaction beats an old one. The search reads only the saved map, so it is instant.
7. **No direct path:** Warm Path runs a live second hop. It looks up the target company with Autumn, then the networks of the 3 connections most likely to know someone there, with progress shown. A 2-hop path draws dashed through the new person. If none is found, it moves to Grow your network (step 8).
8. **Network too small (supporting feature, not a focus of the presentation):** when a map has fewer than 10 people, or neither a direct path nor a second hop is found, Warm Path switches to **Grow your network**. It finds who to talk to next, to grow the creator's brand and to build up the data Warm Path needs: 3 people one step from the target or in the creator's niche to engage with first (for example, "comment on Maya's last 2 posts", "reply to this podcast episode", "invite your last 5 buyers to comment"). Each comes with a link and a drafted comment or email. The map shows them as "people to meet".
9. **The ask:** a drafted message to the middle person, written for the goal. Actions: Copy, Open email (a mailto link with the draft filled in), Open profile. Bonus: Send from the app after a confirm step.
10. The same search is available to AI assistants as an MCP tool, `find_connection`, which returns the ranked paths and the draft as JSON for the signed-in user's saved map.

## Out of scope (v1)
- Reading DMs, inboxes, or anything behind someone else's login.
- Scraping LinkedIn or other sites directly; all people research goes through Autumn.
- Auto-sending messages. The bonus send always needs a click and a confirm.
- A live connection to Stan's systems. v1 assumes Stan has buyer, commenter and like data and loads it from a Stan-shaped file.
- DMs, and interaction data pulled straight from Instagram, TikTok or YouTube with the creator's sign-in.
- Teams, sharing maps between users, billing, a native mobile app.
- A spend cap: by owner choice, Autumn runs until the account runs out of credits.

## Data
Stored in Postgres (Neon through Vercel), until the user deletes the map:
- **User:** email, created at.
- **Audience member (from Stan):** map, name, email or handle, platform, and interactions (bought: product, amount, date; commented: count, last date; liked: count). Used for ranking and as the lookup key for Autumn.
- **Map:** owner, the links given, the audience file loaded, status (mapping, ready, failed), Autumn task ids, credits used, created and updated at.
- **Person:** name as shown, profile links, how they're connected (relation and shared context), sources found in (each with a URL), current role and company, past companies (up to 3, each with a source), and hop (1 or 2).
- **Search:** map, goal, query text, the parsed target, ranked paths (people, why, sources), the draft ask, and credits used.
- **Graph cache (our own knowledge graph):** every person and company Autumn researches is saved once, keyed by profile URL, with its sources and a fetched-at date. A later map or second hop reuses a cached person younger than 30 days instead of paying Autumn again. Cached facts are public. Who is connected to whom stays private to each map.
- **MCP key:** a per-user token for the MCP tool, stored hashed and revocable.
- **Delete map:** removes the map and its people and searches.
- Audience data is the creator's own (from Stan) and stays private to their map. Facts about people come only from public information Autumn returns with a source. No raw page copies.

## Services
| Service | Used for | Key | With no key |
|---|---|---|---|
| Autumn API | Map a network, add past jobs, look up targets, second hop | `AUTUMN_API_KEY` (server only) | Mapping and second hop show "Autumn not connected". Saved maps and seeded demo data still search. |
| Claude API (`claude-sonnet-5-5`) | Turn a plain question into a target, rank paths, write the ask for each goal | `ANTHROPIC_API_KEY` | The query is matched as a plain company or person name, and the ask uses a fixed template. |
| Resend | Magic-link sign-in; bonus send | `RESEND_API_KEY`, `EMAIL_FROM` | Dev sign-in link is printed to the server log. Send is hidden. |
| Stan audience data | Buyers, commenters and likers to map | None in v1: a Stan-shaped JSON or CSV file | The seeded demo audience is used. |
| Neon Postgres | Storage | `DATABASE_URL` | The app doesn't start; the dev script runs a local Postgres. |
| Vercel | Hosting, with one subdomain for the app | — | — |

## Done when
- [ ] A new user signs in with a magic link and lands on "Map your network".
- [ ] Loading a Stan-shaped audience file (buyers, commenters, likers) adds those people to the map, each showing what they did (bought, commented, liked).
- [ ] Pasting at least one public link, or loading an audience file, starts a map, with progress and credits shown live, and finishes with a saved map of real people, each with a source link.
- [ ] The map shows sources, people, and current and past companies, with shared-company counts.
- [ ] Searching a company someone works at now shows the lit path, the why, the source, and a draft ask in under 2 seconds.
- [ ] Searching a company someone worked at before finds them and says so ("Worked at RBC before").
- [ ] A plain question ("Who can connect me with someone at RBC?") gives the same result as typing "RBC".
- [ ] With more than one path, results are ranked and the closer tie is first (a buyer or frequent commenter beats a one-time liker).
- [ ] A company with no direct path triggers a live second hop that shows progress and draws a dashed 2-hop path, or hands off to Grow your network.
- [ ] A map with fewer than 10 people, or a search with no path, shows Grow your network: 3 people to talk to next, to grow the brand and the network, each with a link and a drafted comment or email.
- [ ] Mapping a second network that shares a person with an earlier one reuses the cached person (no new Autumn credits for them) and shows "cached".
- [ ] Switching the goal changes the kind of target and the wording of the ask.
- [ ] Copy, Open email (mailto) and Open profile work on the draft.
- [ ] `find_connection` works from Claude as an MCP tool with the user's key and returns the same top path as the web app.
- [ ] Refreshing the page or signing in again shows the saved map.
- [ ] Deleting a map removes it and its people.
- [ ] With no keys, the app starts, shows clear "not connected" states, and searches the seeded demo map.
- [ ] Demo maps ready before judging: Shams's network (proven: Notion, Shopify, RBC paths) and one real Stan creator who agreed to it.
- [ ] Bonus: Send emails the draft after a confirm step.

## Open choices
- **Agent framework** for the assistant side (the team mentioned "eve"). v1 exposes the tool over MCP, so any framework can call it.
- **MCP tool name:** `find_connection` (chosen 2026-12-05: plain and in the usual verb_noun form).
- **Stan audience file format:** the exact columns. Start with: name, email, handle, platform, bought (product, amount, date), comments (count, last date), likes (count).
- The exact threshold for "network too small" (10 people to start; tune after the demo maps).

## Risks
- **Money:** Autumn has no cap by owner choice. A public link could drain the account. Show credits used per map and search, and the account balance, in the UI. Keep a demo map mapped ahead of time so the stage never depends on new credits.
- **Private data:** maps hold names, jobs and links of third parties, though all from public sources. Show sources for every fact, keep maps private to their owner, and offer Delete map. Map a real creator only with their permission, and use their real Stan audience data only if they share it. Otherwise use the seeded demo audience.
- **Irreversible actions:** sending a real email to a real person. It's a bonus only, always behind a confirm. Never send during automated tests (use Resend's test address).
- **Live demo:** a first-time map takes minutes. Search the saved map live, and run the second hop live only as the finale. Record a backup video.
- **Hackathon rules:** no app code before hacking starts at midnight Friday. This spec and the team slides are planning docs.

## Findings
- The idea history ended on "Your buyers are your bridge". Shams later confirmed the spec should assume Stan has buyer, commenter and like data. v1 loads it from a Stan-shaped file.
- Autumn test on Shams (`~/Code/stan-slides/lib/autumn-result.ts`, from task `bf8db5bd28184d4d`): 15 real connections from Devpost and GitHub, LinkedIn profiles for 13, 3.5 minutes and 111 credits. The past-jobs follow-up took 69 seconds and 143 credits, and found past jobs for 11 of the 15. Shared employers (Shopify ×4, Ontario Tech ×3, RBC ×2) are what make multi-hop paths.
- The Autumn CLI and API work with a browser-approved key (`autumn login`). Tasks run for minutes and stream rows, and a follow-up on the same task (`/continue`) adds columns cheaply.
- Visual direction: the team slides at https://stan.shamsharoon.com (`~/Code/stan-slides/components/demos/`): the network graph, the map with lit paths, step-by-step goal flows, and Stageshow motion on Shams's design system (`@shamsharoon` registry, source `~/Code/personal/design-system`).
- Teammate review (Julian): the biggest question was what happens when a creator's network is too small. The answer: Stan's interaction data (commenters and likers, not just buyers) widens every network, and Grow your network covers the rest. The team may use an agent framework ("eve" was mentioned); that's still open. The tool contract stays the same either way.
