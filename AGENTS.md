# Warm Path

Hackathon build: move fast. No tests. Keep builds quick (no extra build steps).

- Plan and where we stopped: `PLAN.md`.
- Database: Supabase Postgres. Schema changes are plain SQL files in `supabase/migrations/` (`pnpm db:new <name>`). Query with supabase-js from `src/lib/supabase/server.ts`.
- Validate outside input with Zod `safeParse`. Return expected failures as ts-results `Result` values; server actions turn them into plain `{ error }` objects.
- UI: stock shadcn. Add components with `npx shadcn add <name>` before writing custom ones.
- AI: Vercel AI SDK (`ai`) through Vercel AI Gateway. Use `MODEL` from `src/features/ai/model.ts` as the `model` in `generateText` / `streamText`; structured output via `Output.object({ schema })` with Zod. No API key: the gateway uses the Vercel OIDC token (`vercel env pull .env.local` locally).
- Autumn (people research, `https://api.autumn.ai`): call `getAutumnClient()` from `src/features/autumn/client.ts`. A task runs for minutes: `startTask` → poll `getState` until `done` → `getRows`. `continueTask` adds columns to a finished task. Every row cell carries a source URL. Autumn costs credits and has no cap; `getCredits` is free.
- Shared team login: on local dev and Vercel previews, signed-out visitors are signed in automatically as `dev@warmpath.test` (`DEV_LOGIN_EMAIL` / `DEV_LOGIN_PASSWORD`, set on Vercel for Development and Preview only). Never in production: `getDevLogin()` returns null when `VERCEL_ENV` is production. `/login` skips it, so you can still sign in as someone else.
- Server-only keys live in `src/lib/server-env.ts`; public ones in `src/lib/env.ts`.
- Cache Components is on: anything reading cookies or the session must sit inside `<Suspense>`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
