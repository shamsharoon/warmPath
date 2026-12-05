# Warm Path

Find the warm path to anyone through people you already know. Built for HackAI by Stan. The product spec is in [docs/SPEC.md](docs/SPEC.md).

## Stack

- Next.js 16 (App Router, Turbopack), TypeScript
- Supabase: Postgres with plain SQL migrations, email + password auth
- Zod for validating input at the edges, ts-results for expected failures
- shadcn components from the `@shamsharoon` registry

## Run it locally (about 5 minutes the first time)

1. `pnpm install`
2. `pnpm db:start` (needs Docker). It prints an API URL and a publishable key.
3. `cp .env.example .env.local` and paste those two values in.
4. `pnpm dev`, then open http://localhost:3000 and create an account.

Local Supabase skips email confirmation. Emails it would send show up in Mailpit at http://127.0.0.1:54324.

## Database

- New migration: `pnpm db:new <name>`, then write SQL in `supabase/migrations/`.
- Apply locally from scratch: `pnpm db:reset`.
- Push to the hosted project: `supabase link --project-ref <ref>` once, then `pnpm db:push`.

## Deploy (Vercel)

Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in the Vercel project. In the Supabase dashboard, add the Vercel URL to Auth > URL Configuration, or turn off "Confirm email" to skip the email step during the hackathon.

## Layout

- `src/app/`: routes (`/` home, `/login`, `/auth/callback`)
- `src/features/<name>/`: one folder per feature (`auth` for now)
- `src/lib/supabase/`: server, browser, and proxy clients
- `src/proxy.ts`: refreshes the session and sends signed-out visitors to `/login`
