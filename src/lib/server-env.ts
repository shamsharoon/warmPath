import { z } from "zod";

// Server-only settings. Never import this from a client component.
const serverEnvSchema = z.object({
  AUTUMN_API_KEY: z.string().min(1).optional(),
  // Admin key. Signs in the dev account under `pnpm dev`, and lets agent
  // tools save research (`src/lib/supabase/admin.ts`).
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
});

const parsed = serverEnvSchema.safeParse({
  AUTUMN_API_KEY: process.env.AUTUMN_API_KEY,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
});

if (!parsed.success) {
  throw new Error("Invalid server env vars.", { cause: parsed.error });
}

export const serverEnv = parsed.data;
