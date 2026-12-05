import { Err, Ok, type Result } from "ts-results";
import type { SavedBrandDeals } from "@/features/autumn/brand-deals-brief";
import { DBError, type NotConnectedError } from "@/lib/errors";
import { createAdminClient } from "@/lib/supabase/admin";

// Brand deals belong to the Supabase login that asked for them, not to a
// public profile. Kept on the auth user's app_metadata (only the server
// can write it), so there is no table to manage while we test.

type Failure = DBError | NotConnectedError;

export async function getUserBrandDeals(
  userId: string,
): Promise<Result<SavedBrandDeals | null, Failure>> {
  const client = createAdminClient();
  if (client.err) {
    return Err(client.val);
  }
  const found = await client.val.auth.admin.getUserById(userId);
  if (found.error) {
    return Err(new DBError(found.error, "Could not read the signed-in user."));
  }
  const deals = found.data.user.app_metadata?.brand_deals as SavedBrandDeals | undefined;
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
  const saved = await client.val.auth.admin.updateUserById(userId, {
    app_metadata: { brand_deals: deals },
  });
  if (saved.error) {
    return Err(new DBError(saved.error, "Could not save your brand deals."));
  }
  return Ok(deals);
}
