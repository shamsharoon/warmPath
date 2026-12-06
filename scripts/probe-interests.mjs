// Probe: extract public topics (projects, posts, repos) that each listed
// person engages with. One row per (person, topic) with an evidence URL.
//
// Run: node --env-file=.env scripts/probe-interests.mjs [profile_url[=Name] ...]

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
const OUT_PATH = `fixtures/probe-interests-${people.length === 1 ? slug(people[0].profileUrl) : `batch-${new Date().toISOString().slice(0, 10)}`}.live.json`;
const TOPICS_PER_PERSON = 5;

const schema = {
  profile_url: { type: "url", description: "Profile URL of the person this topic row belongs to. Must match one of the people listed in the prompt." },
  topic: { type: "str", description: "Short label for the interest or topic (3-6 words). Examples: 'vector databases', 'running training plans', 'swift ios development'." },
  summary: { type: "str", description: "One-sentence summary of what the person says or has engaged with on this topic." },
  evidence_type: { type: "str", description: "Shape of the evidence: 'post', 'comment', 'like', 'repost', 'repository', 'blog_article', 'talk', 'profile_bio', 'project_page'." },
  surface: { type: "str", description: "Where the evidence lives: 'linkedin', 'x_twitter', 'bluesky', 'threads', 'github', 'personal_site', 'devpost', 'hackernews', 'reddit', 'medium', 'youtube', 'podcast'." },
  topic_source_url: { type: "url", description: "Direct public URL of the specific post, comment, repo, article, or page that evidences this topic." },
  date: { type: "str", description: "Date of the evidence item (YYYY-MM or YYYY-MM-DD) when visible." },
};
const schemaOrder = ["profile_url", "topic", "summary", "evidence_type", "surface", "topic_source_url", "date"];

const prompt = [
  `For each person listed below, find up to ${TOPICS_PER_PERSON} distinct public topics they personally engage with. One row per (person, topic). Use the \`profile_url\` column to attribute each topic to its person.`,
  "",
  "People to research:",
  ...people.map((p) => `- ${p.profileUrl}${p.name ? ` (${p.name})` : ""}`),
  "",
  "Pull from any public surface where this person has expressed interest in a topic: LinkedIn posts/article shares/visible likes and comments on /in/ pages, X/Twitter and Bluesky posts/replies/quote tweets/visible likes, GitHub repos they created or contributed to (the repo subject is the topic), personal site essays/project write-ups/bios, Devpost projects they're credited on, Hacker News comments, Reddit posts, Medium articles, podcast appearances, talk recordings.",
  "",
  "A topic should be a thing they publicly care about or work on, not a one-off reaction. Prefer topics backed by multiple pieces of evidence, but each row cites the single strongest URL.",
  "",
  "`evidence_type` must match what the URL points at. A LinkedIn post about running is `post`; a GitHub repo called `running-tracker` is `repository`; a 'congrats' comment is `comment`.",
  "",
  "Do not invent. If a person has no credible public topics, return fewer rows for them. Every row must populate `topic_source_url` with a direct, resolvable URL.",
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
  const targetCount = people.length * TOPICS_PER_PERSON;
  console.log(`[${fmt()}] starting interests task people=${people.length} target_count=${targetCount}`);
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
  const perPerson = new Map();
  for (const r of rows) {
    const p = (r.profile_url?.value || "unknown").toLowerCase();
    perPerson.set(p, (perPerson.get(p) || 0) + 1);
  }
  for (const [p, c] of perPerson) console.log(`  ${p}: ${c} topics`);

  const creditsAfter = await api("GET", "/credits");
  console.log(`\ncredits_remaining=${creditsAfter.credits_remaining} delta=${creditsBefore.credits_remaining - creditsAfter.credits_remaining}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
