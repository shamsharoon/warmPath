import { Err, Ok, type Result } from "ts-results";
import { upgradeSavedDeals, type BrandDeal, type SavedBrandDeals } from "@/features/autumn/brand-deals-brief";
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
  researched: BrandDeal[],
): Promise<Result<SavedBrandDeals, Failure>> {
  const client = createAdminClient();
  if (client.err) return Err(client.val);
  const db = client.val;
  const brandKey = (brand: BrandDeal) => (brand.brand ?? brand.brandUrl ?? "").trim().toLowerCase();

  // A named search and the network search can finish together. Retry if the
  // saved list changed, so each update keeps the other search's brands.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const row = await db.from("user_brand_deals").select("deals, updated_at").eq("user_id", userId).maybeSingle();
    if (row.error) return Err(new DBError(row.error, "Could not read your brand deals before saving."));
    const existing = row.data?.deals as SavedBrandDeals | undefined;
    const current = existing && Array.isArray(existing.brands) ? upgradeSavedDeals(existing) : null;
    const otherBrands = new Map<string, BrandDeal>();
    for (const brand of [...deals.brands, ...(current?.brands ?? [])]) otherBrands.set(brandKey(brand), brand);
    for (const brand of researched) otherBrands.delete(brandKey(brand));
    const merged: SavedBrandDeals = {
      ...deals,
      source: deals.source ?? current?.source,
      niche: deals.niche ?? current?.niche ?? null,
      brands: [...researched, ...otherBrands.values()],
    };
    const previous = row.data?.updated_at;
    const updatedAt = new Date(Math.max(Date.now(), previous ? Date.parse(previous) + 1 : 0)).toISOString();
    const mutation = previous
      ? db.from("user_brand_deals").update({ deals: merged, updated_at: updatedAt }).eq("user_id", userId).eq("updated_at", previous)
      : db.from("user_brand_deals").upsert({ user_id: userId, deals: merged, updated_at: updatedAt }, { onConflict: "user_id", ignoreDuplicates: true });
    const saved = await mutation.select("user_id");
    if (saved.error) return Err(new DBError(saved.error, "Could not save your brand deals."));
    if (saved.data.length) return Ok(merged);
  }
  return Err(new DBError(null, "Other brand searches finished at the same time. Your results could not be saved."));
}
