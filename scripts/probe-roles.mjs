// Probe: extract public employment history for one or more people.
// Default run probes Vincent. Pass profile URLs as args to probe others.
//
// Run: node --env-file=.env scripts/probe-roles.mjs [profile_url[=Name] ...]

import { writeFileSync } from "node:fs";

const API_KEY = process.env.AUTUMN_API_KEY;
if (!API_KEY) { console.error("AUTUMN_API_KEY missing"); process.exit(1); }

const BASE = "https://api.autumn.ai";

const DEFAULT_PEOPLE = [
  { profileUrl: "https://github.com/vinceklw", name: "Vincent Wong" },
];
const args = process.argv.slice(2);
const people = args.length
  ? args.map((arg) => {
      // "url" or "url=Full Name": the name helps Autumn find the right person.
      const [url, ...name] = arg.split("=");
      return { profileUrl: url.toLowerCase(), name: name.join("=") || null };
    })
  : DEFAULT_PEOPLE;

const slug = (u) => u.replace(/^https?:\/\//, "").replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
const OUT_PATH = `fixtures/probe-roles-${people.length === 1 ? slug(people[0].profileUrl) : `batch-${new Date().toISOString().slice(0, 10)}`}.live.json`;

const schema = {
  profile_url: { type: "url", description: "Profile URL of the person this row is about. Must match one of the people listed in the prompt." },
  name: { type: "str", description: "Full name of the person." },
  company: { type: "str", description: "Employer name (e.g. 'Shopify', 'Scotiabank', 'Google')." },
  team: { type: "str", description: "Team, org, division, or product area inside the company when visible (e.g. 'Pricing & Agentic Payments', 'Shipping & Taxes', 'Ads Infra')." },
  role: { type: "str", description: "Job title (e.g. 'Software Engineer', 'SWE Intern', 'Product Manager')." },
  start_date: { type: "str", description: "Start date (YYYY, YYYY-MM, or YYYY-MM-DD) when visible." },
  end_date: { type: "str", description: "End date in the same format, or leave blank for currently held roles." },
  role_source_url: { type: "url", description: "Direct public URL that evidences this role (LinkedIn /in/ page, personal site, company team page, press release, or similar)." },
};
const schemaOrder = ["profile_url", "name", "company", "team", "role", "start_date", "end_date", "role_source_url"];

const prompt = [
  "Find all public employment history for the people listed below. One row per role. Include internships, part-time, and current roles.",
  "",
  "People to research:",
  ...people.map((p) => `- ${p.profileUrl}${p.name ? ` (${p.name})` : ""}`),
  "",
  "Pull from any public source: LinkedIn /in/ profiles (experience section), personal sites and resume PDFs, company team pages, press releases, Devpost bios, GitHub bio.",
  "",
  "For `team`: capture the specific team, org, or product area when the source names one (e.g. 'Pricing & Agentic Payments' at Shopify). If only the company is named, leave `team` blank.",
  "",
  "For `role_source_url`: cite the single most direct URL that evidences this specific role. If LinkedIn is the only source and you cannot see the specific entry, cite the /in/ profile.",
  "",
  "Do not invent. Leave a row out rather than guess. Prefer completeness of each row's cells over making up more rows.",
].join("\n");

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
  console.log(`[${fmt()}] starting roles task for ${people.length} people`);

  const targetCount = Math.max(people.length * 3, 5);
  const started = await api("POST", "/task/start", {
    task: { brief: prompt, output: { kind: "research", schema, schema_order: schemaOrder, target_count: targetCount } },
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
  writeFileSync(OUT_PATH, JSON.stringify({ task_id: taskId, people, output }, null, 2));
  console.log(`[${fmt()}] wrote ${OUT_PATH}`);

  const rows = output.rows ?? [];
  console.log(`\nrows=${rows.length}`);
  console.log("\nperson | company | team | role | start - end | source");
  for (const r of rows) {
    console.log("  " + [
      (r.name?.value || r.profile_url?.value || "-").slice(0, 28),
      (r.company?.value || "-").slice(0, 22),
      (r.team?.value || "-").slice(0, 30),
      (r.role?.value || "-").slice(0, 28),
      ((r.start_date?.value || "?") + " - " + (r.end_date?.value || "present")).slice(0, 22),
      (r.role_source_url?.value || "-").slice(0, 60),
    ].join(" | "));
  }

  const creditsAfter = await api("GET", "/credits");
  console.log(`\ncredits_remaining=${creditsAfter.credits_remaining} delta=${creditsBefore.credits_remaining - creditsAfter.credits_remaining}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
