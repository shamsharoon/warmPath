import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";
import { serverEnv } from "@/lib/server-env";

// Everyone on the team shares this account under `pnpm dev`.
export const DEV_EMAIL = "dev@warmpath.test";

// True only under `next dev`. Builds (previews, production) are never in
// development mode, so this can't switch on for a deployed site.
export function isDevLoginOn() {
  return (
    process.env.NODE_ENV === "development" &&
    serverEnv.SUPABASE_SERVICE_ROLE_KEY !== undefined
  );
}

// Signs `supabase` (the request's cookie client) in as the dev account
// without a password: the admin key makes a one-time magic-link token,
// and verifying it creates the session cookies.
export async function signInAsDev(supabase: SupabaseClient) {
  const serviceRoleKey = serverEnv.SUPABASE_SERVICE_ROLE_KEY;
  if (serviceRoleKey === undefined) {
    return false;
  }

  const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const link = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: DEV_EMAIL,
  });
  if (link.error) {
    console.error("Dev sign-in: could not make a login token.", link.error);
    return false;
  }

  const { error } = await supabase.auth.verifyOtp({
    type: "magiclink",
    token_hash: link.data.properties.hashed_token,
  });
  if (error) {
    console.error("Dev sign-in: could not verify the login token.", error);
    return false;
  }
  return true;
}
