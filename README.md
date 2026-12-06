# Euodos

**Find the warmest, evidence-backed path to the people and opportunities you’re looking for.**

Euodos helps you discover how you are connected to a person, teammate, or brand, then shows the evidence behind the route so you can decide how to reach out.

## Demo

Euodos was built for a short, interactive hackathon demo. Start on the Network page, search for a person, inspect the evidence on a route, then try finding a teammate by skill or opening the Brand page.

[Watch the demo](https://youtu.be/ez0COSpQ8tg)

## What it does

| Feature | What it does |
| --- | --- |
| Warm introductions | Finds routes through your saved network and shows evidence for each connection. |
| Route alternatives | Compares strong paths, including a different first connector and the strongest connection into the target. |
| Topic relevance | Jev checks whether evidence on eligible routes is relevant to the topic you want to discuss. |
| Skill discovery | Searches public work for people who demonstrate a skill, links to the supporting evidence, and checks your network for an introduction. |
| Brand opportunities | Finds creator sponsorship evidence and warm routes to people connected to those brands. |
| Teammate search | Searches an explicitly opted-in event roster for public evidence of a requested skill. |
| Plaza practice | An optional 3D network view with voice-based conversation rehearsal. |

## How it works

1. Eve interprets the request and selects a research or network tool.
2. Autumn researches public profiles, projects, roles, and relationships when saved data is not enough.
3. Euodos validates the findings, preserves source links, and saves people and relationships in Supabase Postgres.
4. The graph loader rebuilds the current network from saved records for each search.
5. The route ranker finds paths and orders eligible routes using evidence strength, route length, independent evidence, and recency.
6. Jev compares evidence on eligible routes with the user’s topic and can surface a best shared-context alternative.
7. The app shows route evidence and provides next steps such as checking a connection or drafting a message.

Autumn discovers and cites public information. The graph ranker decides route eligibility and the default ordering. Jev evaluates topic relevance among eligible routes. Eve is the conversational agent that calls the tools.

## Evidence and trust

- Relationship claims retain their evidence summaries and source URLs.
- Claims without usable evidence are shown as leads and do not support recommended routes.
- A documented project collaboration has base strength 3, work or event overlap has strength 2, and education overlap has strength 1.
- Routes for the default recommendation require every connection to have strength 2 or higher.
- Jev cannot make an ineligible route valid, and its failure leaves the baseline ranking available.
- Skill matches include public evidence links. Roster searches require an explicit opt-in confirmation.
- Availability and willingness to make an introduction remain unknown unless someone provides that information.

## Technology

| Area | Technology | Role |
| --- | --- | --- |
| Web app | Next.js 16, React 19, TypeScript | App Router, server actions, interface, and route logic. |
| Agent | Eve | Conversational tool selection and research workflows. |
| Research | Autumn API | Asynchronous public-web research with structured results and source URLs. |
| AI | Vercel AI SDK and Vercel AI Gateway | Model access for the agent, Jev, and enabled speech and practice features. |
| Database and auth | Supabase Postgres and Supabase Auth | Persisted people, relationships, profiles, and saved research. |
| Validation | Zod and ts-results | Validate external input and represent expected failures. |
| UI | Tailwind CSS and shadcn/ui | Styling and interface components. |

The app model is configured in `src/features/ai/model.ts`. Local development can use `AI_GATEWAY_API_KEY`; deployed Vercel builds use the platform identity when configured.

## Run locally

### Requirements

- Node.js 24 or later
- pnpm 12
- Supabase credentials
- Autumn API key for public research
- Vercel AI Gateway credentials for live agent and Jev model calls

### Setup

```bash
pnpm install
```

Create `.env.local` with the values from `.env.example`. For the shared Vercel and Supabase development environment, link the Vercel project and pull its environment variables:

```bash
vercel link --project warm-path
vercel env pull .env.local
```

Start the app and agent together:

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). In development, the app signs in as `dev@warmpath.test` automatically. This development sign-in is disabled in preview and production builds.

To use local Supabase instead, run `pnpm db:start` with Docker and configure the local Supabase URL and publishable key in `.env.local`. Local auth messages are available in Mailpit at [http://127.0.0.1:54324](http://127.0.0.1:54324).

## Project structure

```text
src/
  app/                 Next.js routes and API handlers
  features/
    autumn/            Autumn client, briefs, and research parsing
    graph/             Graph normalization, evidence strengths, and route ranking
    paths/             Network, brand, and path interfaces
    plaza/             Optional 3D network and practice view
    research/          Persistence for researched people and relationships
agent/
  tools/               Eve tools, one tool per file
  channels/            Authenticated app-to-agent channel
supabase/
  migrations/          SQL schema migrations
docs/
  warm-path-pipeline.html  Pipeline and ranking architecture
```

## Useful commands

```bash
pnpm dev                   # Run Next.js and Eve
pnpm agent                 # Open Eve in a terminal chat
pnpm lint                  # Lint the project
pnpm typecheck             # Check TypeScript
pnpm db:new <name>         # Create a SQL migration
pnpm db:reset              # Rebuild local database from migrations
```

## Team

Built by the Warm Path team for a hackathon. The current project name is **Euodos**.
