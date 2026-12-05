// Saves a brand deals probe result to Supabase, in the same shape the
// find_brand_deals tool saves, so the agent reuses it for free.
//
// Run: node --env-file=.env.local scripts/ingest-brand-deals.mjs \
//   fixtures/brand-deals-jayant-chopra.live.json \
//   https://linkedin.com/in/jayantchopraa "Jayant Chopra"

import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { brandDealsFromRawRows } from "../src/features/autumn/brand-deals-brief.ts";

const [fixturePath, creatorUrlArg, creatorName] = process.argv.slice(2);
if (!fixturePath || !creatorUrlArg || !creatorName) {
  console.error("Usage: ingest-brand-deals.mjs <fixture> <creator profile url> <creator name>");
  process.exit(1);
}
const creatorUrl = creatorUrlArg.trim().toLowerCase();

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
const found = brandDealsFromRawRows(fixture.output.rows);
const deals = { niche: found.niche, autumnTaskId: fixture.task_id, brands: found.brands };

// Merge into existing info, like DB_UTILS.savePersonInfo.
async function savePersonInfo(profileUrl, name, info) {
  const existing = await supabase
    .from("people")
    .select("info")
    .eq("profile_url", profileUrl)
    .maybeSingle();
  if (existing.error) {
    throw existing.error;
  }
  const merged = { ...(existing.data?.info ?? {}), ...info };
  const saved = await supabase.from("people").upsert({
    profile_url: profileUrl,
    name,
    info: merged,
    info_updated_at: new Date().toISOString(),
  });
  if (saved.error) {
    throw saved.error;
  }
}

await savePersonInfo(creatorUrl, creatorName, { brand_deals: deals });
console.log(`saved ${deals.brands.length} brands on ${creatorName}`);

for (const deal of deals.brands) {
  if (!deal.contact.profileUrl) {
    continue;
  }
  await savePersonInfo(deal.contact.profileUrl, deal.contact.name, {
    brand_deal: {
      brand: deal.brand,
      brandUrl: deal.brandUrl,
      role: deal.contact.role,
      creatorProgramUrl: deal.creatorProgramUrl,
      sponsorshipEvidence: deal.sponsorshipEvidence,
      sponsorshipUrl: deal.sponsorshipUrl,
      foundFor: creatorUrl,
    },
  });
  console.log(`saved contact ${deal.contact.name} (${deal.brand})`);
}
