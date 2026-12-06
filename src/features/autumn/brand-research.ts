import { Err, Ok, type Result } from "ts-results";
import type { BrandDeal } from "@/features/autumn/brand-deals-brief";
import { DBError, type NotConnectedError } from "@/lib/errors";
import { createAdminClient } from "@/lib/supabase/admin";

// Brand research shared by every user (table brand_research), so a brand
// is researched with Autumn once. The fit reason is left out: it was
// written for the user who asked first.

type Failure = DBError | NotConnectedError;

export function brandKey(name: string): string {
  return name.trim().toLowerCase();
}

// Saved research by brand key. A key with a null value was researched
// and the brand paid no creators. A key that is missing was never
// researched.
export async function getBrandResearch(
  names: string[],
): Promise<Result<Map<string, BrandDeal | null>, Failure>> {
  const found = new Map<string, BrandDeal | null>();
  if (names.length === 0) {
    return Ok(found);
  }
  const client = createAdminClient();
  if (client.err) {
    return Err(client.val);
  }
  const keys: string[] = [];
  for (const name of names) {
    keys.push(brandKey(name));
  }
  const rows = await client.val
    .from("brand_research")
    .select("brand_key, deal")
    .in("brand_key", keys);
  if (rows.error) {
    return Err(new DBError(rows.error, "Could not read saved brand research."));
  }
  for (const row of rows.data) {
    found.set(row.brand_key as string, (row.deal as BrandDeal | null) ?? null);
  }
  return Ok(found);
}

export async function saveBrandResearch(
  entries: { name: string; deal: BrandDeal | null }[],
  autumnTaskId: string,
): Promise<Result<number, Failure>> {
  if (entries.length === 0) {
    return Ok(0);
  }
  const client = createAdminClient();
  if (client.err) {
    return Err(client.val);
  }
  const rows = [];
  for (const entry of entries) {
    const deal = entry.deal === null ? null : { ...entry.deal, fitReason: null };
    rows.push({
      brand_key: brandKey(entry.name),
      deal,
      autumn_task_id: autumnTaskId,
      updated_at: new Date().toISOString(),
    });
  }
  const saved = await client.val.from("brand_research").upsert(rows);
  if (saved.error) {
    return Err(new DBError(saved.error, "Could not save brand research."));
  }
  return Ok(rows.length);
}
