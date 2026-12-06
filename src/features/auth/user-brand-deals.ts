import { Err, Ok, type Result } from "ts-results";
import type { SavedBrandDeals } from "@/features/autumn/brand-deals-brief";
import { DBError, type NotConnectedError } from "@/lib/errors";
import { createAdminClient } from "@/lib/supabase/admin";

// Brand deals belong to the Supabase login that asked for them, not to a
// public profile. Kept in user_brand_deals, not auth app_metadata: that is
// copied into the session cookie, and the deals made it too big (HTTP 431).

type Failure = DBError | NotConnectedError;

export async function getUserBrandDeals(
  userId: string,
): Promise<Result<SavedBrandDeals | null, Failure>> {
  const client = createAdminClient();
  if (client.err) {
    return Err(client.val);
  }
  const found = await client.val
    .from("user_brand_deals")
    .select("deals")
    .eq("user_id", userId)
    .maybeSingle();
  if (found.error) {
    return Err(new DBError(found.error, "Could not read your brand deals."));
  }
  const deals = found.data?.deals as SavedBrandDeals | undefined;
  if (!deals || !Array.isArray(deals.brands) || deals.brands.length === 0) {
    return Ok(null);
  }
  return Ok(deals);
}

export async function saveUserBrandDeals(
  userId: string,
  deals: SavedBrandDeals,
): Promise<Result<SavedBrandDeals, Failure>> {
  const client = createAdminClient();
  if (client.err) {
    return Err(client.val);
  }
  const saved = await client.val
    .from("user_brand_deals")
    .upsert({ user_id: userId, deals, updated_at: new Date().toISOString() });
  if (saved.error) {
    return Err(new DBError(saved.error, "Could not save your brand deals."));
  }
  return Ok(deals);
}
