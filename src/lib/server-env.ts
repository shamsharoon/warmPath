import { z } from "zod";

// Server-only settings. Never import this from a client component.
const serverEnvSchema = z.object({
  AUTUMN_API_KEY: z.string().min(1).optional(),
  DEV_LOGIN_EMAIL: z.email().optional(),
  DEV_LOGIN_PASSWORD: z.string().min(1).optional(),
  // Set by Vercel: "production", "preview", or "development".
  VERCEL_ENV: z.string().optional(),
});

const parsed = serverEnvSchema.safeParse({
  AUTUMN_API_KEY: process.env.AUTUMN_API_KEY,
  DEV_LOGIN_EMAIL: process.env.DEV_LOGIN_EMAIL,
  DEV_LOGIN_PASSWORD: process.env.DEV_LOGIN_PASSWORD,
  VERCEL_ENV: process.env.VERCEL_ENV,
});

if (!parsed.success) {
  throw new Error("Invalid server env vars.", { cause: parsed.error });
}

export const serverEnv = parsed.data;

// The shared team account that signs in automatically on local dev and
// preview builds. Never in production, even if the vars leak into it.
export function getDevLogin() {
  if (serverEnv.VERCEL_ENV === "production") {
    return null;
  }
  const email = serverEnv.DEV_LOGIN_EMAIL;
  const password = serverEnv.DEV_LOGIN_PASSWORD;
  if (email === undefined || password === undefined) {
    return null;
  }
  return { email, password };
}
