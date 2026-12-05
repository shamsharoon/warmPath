// Probe: run the find_brand_deals question for one creator, outside the
// agent. Same brief and columns as the tool (src/features/autumn/brand-deals-brief.ts).
//
// Run: node --env-file=.env.local scripts/probe-brand-deals.mjs "Jayant Chopra" "Stan" [niche]

import { writeFileSync } from "node:fs";
import {
  BRAND_DEAL_COLUMN_NAMES,
  BRAND_DEAL_COLUMNS,
  brandDealsFromRawRows,
  buildBrandDealPrompt,
  POSTS_PER_BRAND,
} from "../src/features/autumn/brand-deals-brief.ts";

const API_KEY = process.env.AUTUMN_API_KEY;
if (!API_KEY) {
  console.error("AUTUMN_API_KEY missing");
  process.exit(1);
}
const BASE = "https://api.autumn.ai";

const [name, hint, niche] = process.argv.slice(2);
if (!name) {
  console.error('Usage: probe-brand-deals.mjs "<creator name>" [hint] [niche]');
  process.exit(1);
}

const prompt = buildBrandDealPrompt({
  creator: { name, profileUrl: null, hint: hint ?? null },
  niche: niche ?? null,
  audience: null,
  maxBrands: 4,
});
const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const OUT_PATH = `fixtures/brand-deals-${slug}.live.json`;

async function api(method, path, body) {
  const headers = { "X-API-Key": API_KEY };
  const init = { method, headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}${path}`, init);
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`[${res.status}] ${path}: ${text.slice(0, 300)}`);
  }
  return JSON.parse(text);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const now = () => new Date().toISOString().slice(11, 19);

async function main() {
  const before = await api("GET", "/credits");
  console.log(`[${now()}] credits_remaining=${before.credits_remaining}`);
  console.log(prompt);

  const started = await api("POST", "/task/start", {
    task: {
      brief: prompt,
      output: {
        kind: "research",
        schema: BRAND_DEAL_COLUMNS,
        schema_order: BRAND_DEAL_COLUMN_NAMES,
        target_count: 4 * POSTS_PER_BRAND,
      },
    },
    clarify: false,
    version: "magpie",
  });
  const taskId = started.task_id;
  console.log(`[${now()}] task_id=${taskId}`);

  let last = "";
  for (;;) {
    const state = await api("GET", `/task/${encodeURIComponent(taskId)}/state`);
    const line = `state=${state.state} rows=${state.progress?.rows ?? 0} credits=${state.credits_used ?? 0} ${state.message ?? ""}`;
    if (line !== last) {
      console.log(`[${now()}] ${line}`);
      last = line;
    }
    if (state.done) {
      if (state.state !== "completed") {
        console.error("task ended non-ok:", state);
        process.exit(2);
      }
      break;
    }
    await sleep(5000);
  }

  const output = await api("GET", `/task/${encodeURIComponent(taskId)}/output?limit=100&cursor=0`);
  writeFileSync(OUT_PATH, JSON.stringify({ task_id: taskId, prompt, output }, null, 2));
  console.log(`[${now()}] wrote ${OUT_PATH}\n`);

  const { niche, brands } = brandDealsFromRawRows(output.rows ?? []);
  console.log(`niche: ${niche}\n`);
  for (const deal of brands) {
    console.log(`${deal.brand} (${deal.brandUrl})`);
    for (const post of deal.posts) {
      console.log(`  ${post.creator.name} [${post.creator.audience ?? "?"}] ${post.platform ?? ""} ${post.date ?? ""}`);
      console.log(`    ${post.url}`);
      console.log(`    "${post.disclosure}"`);
    }
    console.log(`  contact: ${deal.contact.name}, ${deal.contact.role}`);
    console.log(`  program: ${deal.creatorProgramUrl}\n`);
  }

  const after = await api("GET", "/credits");
  console.log(`credits used: ${before.credits_remaining - after.credits_remaining}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
