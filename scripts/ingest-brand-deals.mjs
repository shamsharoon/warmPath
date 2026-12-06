// Saves a brand deals probe result onto a Supabase login, in the same
// place the find_brand_deals tool saves (the user_brand_deals table),
// so Path shows it for free when that login asks.
//
// Run: node --env-file=.env.local scripts/ingest-brand-deals.mjs \
//   fixtures/brand-deals-shams-haroon.live.json dev@warmpath.test

import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { brandDealsFromRawRows } from "../src/features/autumn/brand-deals-brief.ts";
import { addYouTubeDetails } from "../src/features/autumn/youtube-videos.ts";

const [fixturePath, email] = process.argv.slice(2);
if (!fixturePath || !email) {
  console.error("Usage: ingest-brand-deals.mjs <fixture> <login email>");
  process.exit(1);
}

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
const found = brandDealsFromRawRows(fixture.output.rows);
const brands = await addYouTubeDetails(found.brands);
const deals = { niche: found.niche, autumnTaskId: fixture.task_id, brands };

const users = await supabase.auth.admin.listUsers();
if (users.error) {
  throw users.error;
}
const user = users.data.users.find((entry) => entry.email === email);
if (!user) {
  console.error(`No login with email ${email}`);
  process.exit(1);
}

const saved = await supabase
  .from("user_brand_deals")
  .upsert({ user_id: user.id, deals, updated_at: new Date().toISOString() });
if (saved.error) {
  throw saved.error;
}

let posts = 0;
for (const deal of deals.brands) {
  posts += deal.posts.length;
}
console.log(`saved ${deals.brands.length} brands and ${posts} sponsored posts on ${email}`);

// Old saves lived in app_metadata, which is copied into the session cookie
// and made it too big. Clear it.
const cleared = await supabase.auth.admin.updateUserById(user.id, {
  app_metadata: { brand_deals: null },
});
if (cleared.error) {
  throw cleared.error;
}
