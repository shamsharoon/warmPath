import { z } from "zod";

// Server-only settings. Never import this from a client component.
const serverEnvSchema = z.object({
  AUTUMN_API_KEY: z.string().min(1).optional(),
  // Admin key. Signs in the dev account under `pnpm dev`, and lets agent
  // tools save research (`src/lib/supabase/admin.ts`).
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  // AI Gateway credentials. The `ai` package reads them itself; they're
  // listed here so the practice room can tell whether gateway voices
  // (text to speech and transcription) are available. Without them the
  // browser's own speech is used.
  AI_GATEWAY_API_KEY: z.string().min(1).optional(),
  VERCEL_OIDC_TOKEN: z.string().min(1).optional(),
  // Set on Vercel deployments, where the gateway authenticates with OIDC.
  VERCEL: z.string().min(1).optional(),
});

const parsed = serverEnvSchema.safeParse({
  AUTUMN_API_KEY: process.env.AUTUMN_API_KEY,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  AI_GATEWAY_API_KEY: process.env.AI_GATEWAY_API_KEY || undefined,
  VERCEL_OIDC_TOKEN: process.env.VERCEL_OIDC_TOKEN || undefined,
  VERCEL: process.env.VERCEL || undefined,
});

if (!parsed.success) {
  throw new Error("Invalid server env vars.", { cause: parsed.error });
}

export const serverEnv = parsed.data;
