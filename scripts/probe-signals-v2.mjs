// Probe v2: same signal columns as v1, plus an explicit `*_source_url`
// column per signal (workaround for the missing `_sources` map), and
// target_count bumped to 10.
//
// Run: node --env-file=.env.local scripts/probe-signals-v2.mjs

import { writeFileSync } from "node:fs";

const API_KEY = process.env.AUTUMN_API_KEY;
if (!API_KEY) { console.error("AUTUMN_API_KEY missing"); process.exit(1); }

const BASE = "https://api.autumn.ai";
const OUT_PATH = "fixtures/signals-probe-vince-jmckesey.live.json";
const TARGET_COUNT = 10;

const SIGNAL_COLUMNS = [
  ["project_collaboration", "A specific co-authored repository, paper, hackathon project, commit history, or shipped product. Include repo or project name and role or contribution counts if visible."],
  ["work_overlap", "Shared employer with role and date range when both people were there. Call out team or org overlap if cited."],
  ["education_overlap", "Same school, program, lab, cohort, student club, or fellowship. Include year or cohort when visible."],
  ["social_signal", "Public social interactions each has made toward the other on X/Twitter, Mastodon, Bluesky, LinkedIn, Threads, or similar. Include replies, reposts, quote tweets, and visible likes. Cite the specific post URL."],
  ["public_discourse", "Public threads where both engaged: Hacker News comments, Reddit threads, GitHub issues or PR reviews, Discord or Slack community transcripts if indexed, Lobsters, Stack Overflow. Cite the thread URL."],
  ["event_colocation", "Same conference, meetup, hackathon, podcast, panel, or workshop. Include event name and date. Panel co-appearances and co-interviews count."],
  ["public_recognition", "One person has publicly thanked, cited, endorsed, or recommended the other. Include the specific post, acknowledgment, testimonial, or recommendation URL."],
];

const CORE_SCHEMA = {
  connector_name: { type: "str", description: "Full name of the connector you identified." },
  connector_profile_url: { type: "url", description: "Primary public profile URL for the connector (GitHub, LinkedIn, personal site)." },
  target_profile_url: { type: "url", description: "Public profile URL for the named target, when applicable." },
  route_type: { type: "str", description: "'direct' when the requester themselves is the connector, else 'via_connector'." },
  relationship_date: { type: "str", description: "Most recent dated interaction or collaboration across all evidence for this row (YYYY-MM or YYYY-MM-DD)." },
};
const CORE_ORDER = ["connector_name", "connector_profile_url", "target_profile_url", "route_type", "relationship_date"];

function hopSchema(prefix) {
  const s = {};
  for (const [k, d] of SIGNAL_COLUMNS) {
    s[`${prefix}_${k}`] = { type: "str", description: d };
    s[`${prefix}_${k}_source_url`] = {
      type: "url",
      description: `Direct public URL that supports the \`${prefix}_${k}\` claim. Required whenever \`${prefix}_${k}\` is populated; leave blank only if \`${prefix}_${k}\` is also blank.`,
    };
  }
  return s;
}
function hopOrder(prefix) {
  const out = [];
  for (const [k] of SIGNAL_COLUMNS) {
    out.push(`${prefix}_${k}`);
    out.push(`${prefix}_${k}_source_url`);
  }
  return out;
}

const REQUESTER = { profileUrl: "https://github.com/VinceKLW", name: "Vincent Wong" };
const TARGET = { profileUrl: "https://github.com/JMcKesey", name: "Jonathan David McKesey" };

const prompt = [
  "Find up to the requested number of distinct people who could introduce the requester to the target. Include a direct-route row only when the requester is already connected to the target themselves.",
  "",
  `Requester: ${REQUESTER.name}`,
  `Requester profile: ${REQUESTER.profileUrl}`,
  `Target: ${TARGET.name}`,
  `Target profile: ${TARGET.profileUrl}`,
  "",
  "For every connector row, research both hops in depth and fill every evidence column you can with cited public sources:",
  "- `r2c_*` columns: evidence between the requester and this connector.",
  "- `c2t_*` columns: evidence between this connector and the target.",
  "",
  "Every evidence cell has a paired `_source_url` cell. Whenever you fill in an evidence cell, also fill the matching `_source_url` with the single public URL that most directly supports that specific claim. Do not leave `_source_url` blank if the evidence cell has text.",
  "",
  "Pull from any public surface: GitHub (co-contributed repos, PR reviews, issue threads), LinkedIn (work history, mutual roles, endorsements), X/Twitter and Bluesky (replies, reposts, quote tweets, visible likes), personal sites and blogs, conference and meetup pages, podcast transcripts, YouTube appearances, Hacker News and Reddit threads, Devpost and Hackathon project pages, academic papers and co-author lists, Stack Overflow, press releases, podcast guest lists, and public endorsements or testimonials.",
  "",
  "Spend meaningful effort searching X/Twitter, LinkedIn, Bluesky, Threads, Hacker News, and Reddit. Likes, replies, reposts, and quote tweets on public posts all count as social_signal when visible.",
  "",
  "Leave a cell empty when no credible public evidence of that kind exists. Do not infer. Every cell you populate must carry a source URL that directly supports the claim.",
  "",
  "Prefer breadth of distinct connectors. Do not rank them. Do not deduplicate by shared project unless two rows describe the same connector.",
].join("\n");

const schema = { ...CORE_SCHEMA, ...hopSchema("r2c"), ...hopSchema("c2t") };
const schemaOrder = [...CORE_ORDER, ...hopOrder("r2c"), ...hopOrder("c2t")];

async function api(method, path, body) {
  const headers = { "X-API-Key": API_KEY };
  const init = { method, headers };
  if (body !== undefined) { headers["Content-Type"] = "application/json"; init.body = JSON.stringify(body); }
  const res = await fetch(`${BASE}${path}`, init);
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  if (!res.ok) throw new Error(`[${res.status}] ${path}: ${text.slice(0, 300)}`);
  return json;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmt = () => new Date().toISOString().slice(11, 19);

async function main() {
  const creditsBefore = await api("GET", "/credits");
  console.log(`[${fmt()}] credits_remaining=${creditsBefore.credits_remaining}`);

  console.log(`[${fmt()}] starting task target_count=${TARGET_COUNT} columns=${Object.keys(schema).length}`);
  const started = await api("POST", "/task/start", {
    task: { brief: prompt, output: { kind: "research", schema, schema_order: schemaOrder, target_count: TARGET_COUNT } },
    clarify: false,
    version: "magpie",
  });
  const taskId = started.task_id;
  console.log(`[${fmt()}] task_id=${taskId}`);

  let lastMsg = "";
  while (true) {
    const state = await api("GET", `/task/${encodeURIComponent(taskId)}/state`);
    const msg = `state=${state.state} rows=${state.progress?.rows ?? 0} credits=${state.credits_used ?? 0} ${state.stage ?? ""} ${state.message ?? ""}`.trim();
    if (msg !== lastMsg) { console.log(`[${fmt()}] ${msg}`); lastMsg = msg; }
    if (state.done) {
      if (state.state !== "completed") { console.error("task ended non-ok:", state); process.exit(2); }
      break;
    }
    await sleep(5000);
  }

  const output = await api("GET", `/task/${encodeURIComponent(taskId)}/output?limit=100&cursor=0`);
  writeFileSync(OUT_PATH, JSON.stringify({ task_id: taskId, requester: REQUESTER, target: TARGET, output }, null, 2));
  console.log(`[${fmt()}] wrote ${OUT_PATH}`);

  const rows = output.rows ?? [];
  const signalKeys = SIGNAL_COLUMNS.flatMap(([k]) => [`r2c_${k}`, `c2t_${k}`]);
  const urlKeys = signalKeys.map((k) => `${k}_source_url`);
  const cellCount = Object.fromEntries(signalKeys.map((k) => [k, 0]));
  const urlCount = Object.fromEntries(signalKeys.map((k) => [k, 0]));
  let rowsWithSourcesMap = 0;
  for (const row of rows) {
    if (row._sources) rowsWithSourcesMap += 1;
    for (const k of signalKeys) {
      if (row[k]?.value) cellCount[k] += 1;
      if (row[`${k}_source_url`]?.value) urlCount[k] += 1;
    }
  }
  console.log(`\nrows=${rows.length} rows_with_sources_map=${rowsWithSourcesMap}\n`);
  console.log("column                              cells  url_cells");
  for (const k of signalKeys) {
    const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
    console.log(`  ${pad(k, 34)}  ${String(cellCount[k]).padStart(5)}  ${String(urlCount[k]).padStart(9)}`);
  }

  const creditsAfter = await api("GET", "/credits");
  console.log(`\ncredits_remaining=${creditsAfter.credits_remaining} delta=${creditsBefore.credits_remaining - creditsAfter.credits_remaining}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
