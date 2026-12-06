import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";
import { DEV_EMAIL } from "@/features/auth/profile";
import { serverEnv } from "@/lib/server-env";

export { DEV_EMAIL };

// Set by signing out. While it's there, `pnpm dev` stops signing you in as
// the dev account, so you can sign in as yourself.
export const DEV_LOGIN_OFF_COOKIE = "warmpath-dev-login";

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
// Multiple navigations can request dev sign-in together. Supabase only
// accepts the newest magic link for this address, so finish each exchange
// before generating another one.
let devSignInQueue = Promise.resolve();

export function signInAsDev(supabase: SupabaseClient): Promise<boolean> {
  const signIn = devSignInQueue.then(() => signInWithMagicLink(supabase));
  devSignInQueue = signIn.then(() => {}, () => {});
  return signIn;
}

async function signInWithMagicLink(supabase: SupabaseClient) {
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
