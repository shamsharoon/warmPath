import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Err, Ok, type Result } from "ts-results";
import { env } from "@/lib/env";
import { NotConnectedError } from "@/lib/errors";
import { serverEnv } from "@/lib/server-env";

// Server-only client with the admin key. For code that runs without a
// signed-in request, such as agent tools saving research. Never send it
// to the browser.
export function createAdminClient(): Result<SupabaseClient, NotConnectedError> {
  const serviceRoleKey = serverEnv.SUPABASE_SERVICE_ROLE_KEY;
  if (serviceRoleKey === undefined) {
    return Err(new NotConnectedError("Supabase admin"));
  }

  const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  return Ok(client);
}
