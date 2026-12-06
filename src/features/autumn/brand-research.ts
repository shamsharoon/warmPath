import { Err, Ok, type Result } from "ts-results";
import { hasBrandDetails, type BrandDeal } from "@/features/autumn/brand-deals-brief";
import { DBError, type NotConnectedError } from "@/lib/errors";
import { createAdminClient } from "@/lib/supabase/admin";

// Brand research shared by every user, so a brand is researched with
// Autumn once. Reads go through brand_deals_lookup: one query that merges
// the shared research (table brand_research) with brand contacts and paid
// creators saved on people by earlier runs. The fit reason is left out:
// it was written for the user who asked first.

type Failure = DBError | NotConnectedError;

export function brandKey(name: string): string {
  return name.trim().toLowerCase();
}

// Everything saved about these brands, by brand key. A missing key has
// nothing saved yet.
export async function lookupBrandDeals(
  names: string[],
): Promise<Result<Map<string, BrandDeal>, Failure>> {
  const found = new Map<string, BrandDeal>();
  if (names.length === 0) {
    return Ok(found);
  }
  const client = createAdminClient();
  if (client.err) {
    return Err(client.val);
  }
  const rows = await client.val.rpc("brand_deals_lookup", { brand_keys: names });
  if (rows.error) {
    return Err(new DBError(rows.error, "Could not read saved brand research."));
  }
  for (const row of rows.data as { brand_key: string; deal: BrandDeal }[]) {
    found.set(row.brand_key, row.deal);
  }
  return Ok(found);
}

// Saves only brands with a named contact or a paid post. An empty or
// half-filled brand is not saved: it would stop anyone researching it.
export async function saveBrandResearch(
  entries: { name: string; deal: BrandDeal | null }[],
  autumnTaskId: string,
): Promise<Result<number, Failure>> {
  const rows = [];
  for (const entry of entries) {
    if (entry.deal === null || !hasBrandDetails(entry.deal)) {
      continue;
    }
    rows.push({
      brand_key: brandKey(entry.name),
      deal: { ...entry.deal, fitReason: null },
      autumn_task_id: autumnTaskId,
      updated_at: new Date().toISOString(),
    });
  }
  if (rows.length === 0) {
    return Ok(0);
  }
  const client = createAdminClient();
  if (client.err) {
    return Err(client.val);
  }
  const saved = await client.val.from("brand_research").upsert(rows);
  if (saved.error) {
    return Err(new DBError(saved.error, "Could not save brand research."));
  }
  return Ok(rows.length);
}
