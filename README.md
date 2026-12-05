# Warm Path

Find the warm path to anyone through people you already know. Built for HackAI by Stan.

## Stack

- Next.js 16 (App Router, Turbopack), TypeScript
- Supabase: Postgres with plain SQL migrations, email + password auth
- Zod for validating input at the edges, ts-results for expected failures
- Vercel AI SDK through AI Gateway (Claude Sonnet 5.5). Local dev uses `AI_GATEWAY_API_KEY`; deployed builds need no key.
- Autumn API client for people research (`src/features/autumn/`)
- eve agent in `agent/` for tool calling (served at `/eve/v1/*`)
- shadcn components (stock registry)

## Run it locally

1. `pnpm install`
2. `vercel link --project warm-path`, then `vercel env pull .env.local`. This pulls the Supabase keys, the Autumn key, and the AI Gateway key. Not on the Vercel team? Get `.env.local` from Shams instead.
3. `pnpm dev`, then open http://localhost:3000. You're signed in automatically as the shared account `dev@warmpath.test` and never see the login screen (`pnpm dev` only).

To use a local database instead: `pnpm db:start` (needs Docker), then put the URL and publishable key it prints in `.env.local`. Local Supabase skips email confirmation; its emails show up in Mailpit at http://127.0.0.1:54324.

## Database

- New migration: `pnpm db:new <name>`, then write SQL in `supabase/migrations/`.
- Apply locally from scratch: `pnpm db:reset`.
- Push to the hosted project: `supabase link --project-ref rrptfxqrosrnddaoyjtv` once, then `pnpm db:push`.
- Don't run `supabase config push`: it would overwrite the hosted sign-in URLs with local ones.

## Deploy (Vercel)

Production: https://warm-path-tawny.vercel.app. Deploy with `vercel deploy --prod`. The Supabase integration sets the env vars on the Vercel project.

## Layout

- `src/app/`: routes (`/` home, `/login`, `/auth/callback`)
- `agent/`: the eve agent (`pnpm agent` chats with it in the terminal)
- `src/features/<name>/`: one folder per feature (`auth` for now)
- `src/lib/supabase/`: server, browser, and proxy clients
- `src/proxy.ts`: refreshes the session and sends signed-out visitors to `/login`
