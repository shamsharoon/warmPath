# Warm Path

Hackathon build: move fast. No tests. Keep builds quick (no extra build steps).

- Plan and where we stopped: `PLAN.md`.
- Local agent handoff and Autumn experiment results: `HANDOFF.md`.
- Database: Supabase Postgres. Schema changes are plain SQL files in `supabase/migrations/` (`pnpm db:new <name>`). Query with supabase-js from `src/lib/supabase/server.ts`.
- Validate outside input with Zod `safeParse`. Return expected failures as ts-results `Result` values; server actions turn them into plain `{ error }` objects.
- UI: stock shadcn. Add components with `npx shadcn add <name>` before writing custom ones.
- AI: Vercel AI SDK (`ai`) through Vercel AI Gateway. Use `MODEL` from `src/features/ai/model.ts` as the `model` in `generateText` / `streamText`; structured output via `Output.object({ schema })` with Zod. Locally it uses `AI_GATEWAY_API_KEY` from `.env.local` (team dev key, $50 cap, expires 2026-12-12); deployed builds use the Vercel OIDC token, no key.
- Agent: eve (`eve` on npm, docs in `node_modules/eve/docs/`). It lives in `agent/`: `agent.ts` (model), `instructions.md` (system prompt), `tools/<name>.ts` (one tool per file, the filename is the tool name, `defineTool` from `eve/tools` with a Zod `inputSchema`), `channels/eve.ts` (who may call it: signed-in Supabase users). `pnpm dev` starts it with the app and serves it at `/eve/v1/*`; `pnpm agent` opens a terminal chat with it. `agent/tools/autumn_get_credits.ts` is the example to copy. Tools throw on failure (eve passes the message to the model) and must return plain JSON.
- Autumn (people research, `https://api.autumn.ai`): call `getAutumnClient()` from `src/features/autumn/client.ts`. A task runs for minutes: `startTask` → poll `getState` until `done` → `getRows`. `continueTask` adds columns to a finished task. Every row cell carries a source URL. Autumn costs credits and has no cap; `getCredits` is free.
- Dev sign-in: under `pnpm dev` only, you're signed in automatically as `dev@warmpath.test` and `/login` redirects to `/`. No password: `src/lib/supabase/dev-login.ts` uses `SUPABASE_SERVICE_ROLE_KEY` to make a one-time login token. Builds (preview, production) never do this because `NODE_ENV` isn't `development` there.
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
