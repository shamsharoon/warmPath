// Focused probe: ask Autumn to confirm education overlap for a known set of
// candidate connectors. Each row gets one question: does this person share a
// school or program with Julian, and separately with Vincent?
//
// Run: node --env-file=.env.local scripts/probe-education.mjs

import { writeFileSync } from "node:fs";

const API_KEY = process.env.AUTUMN_API_KEY;
if (!API_KEY) { console.error("AUTUMN_API_KEY missing"); process.exit(1); }

const BASE = "https://api.autumn.ai";
const OUT_PATH = "fixtures/probe-education.live.json";

const REQUESTER = { profileUrl: "https://github.com/vinceklw", name: "Vincent Wong" };
const TARGET = { profileUrl: "https://github.com/juliancruzet", name: "Julian Cruzet" };

// Candidates we already have in the graph. Ask Autumn to add specific
// education claims for each. Autumn picks the connectors itself but we hint.
const KNOWN_CONNECTORS = [
  "https://github.com/shamsharoon",
  "https://github.com/jmckesey",
  "https://github.com/shambo2",
  "https://github.com/mohsin123-04",
  "https://github.com/kirstensotelo",
  "https://ca.linkedin.com/in/wasayaamir",
  "https://ca.linkedin.com/in/jb-cheng",
  "https://ca.linkedin.com/in/taha-rana-haha",
];

const schema = {
  person_profile_url: { type: "url", description: "Profile URL for the person this row is about." },
  person_name: { type: "str", description: "Full name of the person." },
  school: { type: "str", description: "Name of the school, university, college, bootcamp, or program. If multiple, pick the most recent/primary one." },
  program: { type: "str", description: "Specific program, major, degree, or cohort name." },
  years: { type: "str", description: "Years attended or cohort year (e.g. '2022-2026', '2026', 'Class of 2026')." },
  shared_with_vincent: { type: "str", description: "'yes' if this person attended the same school/program as Vincent Wong, 'no' if different, 'unknown' if not determinable." },
  shared_with_julian: { type: "str", description: "'yes' if this person attended the same school/program as Julian Cruzet, 'no' if different, 'unknown' if not determinable." },
  school_source_url: { type: "url", description: "Direct public URL that evidences the school claim. Use the specific LinkedIn /in/ profile, GitHub bio, personal site, or alumni page where the school is stated." },
};
const schemaOrder = ["person_profile_url", "person_name", "school", "program", "years", "shared_with_vincent", "shared_with_julian", "school_source_url"];

const prompt = [
  "For each person below, find their most recent school/university/program and determine whether it matches Vincent Wong's or Julian Cruzet's school.",
  "",
  `Vincent Wong: ${REQUESTER.profileUrl}`,
  `Julian Cruzet: ${TARGET.profileUrl}`,
  "",
  "People to research (one row per person):",
  ...KNOWN_CONNECTORS.map((u) => `- ${u}`),
  "",
  "Pull from any public source: LinkedIn /in/ profiles, personal sites and portfolios, GitHub bios, university alumni pages, student club rosters, Devpost bios, resume PDFs if public, conference speaker bios.",
  "",
  "For `school`, name the institution plainly (e.g. 'Ontario Tech University', 'University of Waterloo'). For `program`, the degree/major if stated.",
  "",
  "For `shared_with_vincent` and `shared_with_julian`: compare school names case-insensitively. Return 'unknown' if you cannot find Vincent's or Julian's school with evidence.",
  "",
  "Always populate `school_source_url` with the single URL that most directly evidences the school claim. If you cannot find the school at all, leave `school` blank but set `school_source_url` to the profile you checked.",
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

  console.log(`[${fmt()}] starting task candidates=${KNOWN_CONNECTORS.length}`);
  const started = await api("POST", "/task/start", {
    task: { brief: prompt, output: { kind: "research", schema, schema_order: schemaOrder, target_count: KNOWN_CONNECTORS.length } },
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
  writeFileSync(OUT_PATH, JSON.stringify({ task_id: taskId, requester: REQUESTER, target: TARGET, candidates: KNOWN_CONNECTORS, output }, null, 2));
  console.log(`[${fmt()}] wrote ${OUT_PATH}`);

  const rows = output.rows ?? [];
  console.log(`\nrows=${rows.length}`);
  console.log("\nperson | school | program | shared_vincent | shared_julian | source");
  for (const r of rows) {
    const cells = [
      r.person_name?.value || r.person_profile_url?.value,
      r.school?.value || "-",
      r.program?.value || "-",
      r.shared_with_vincent?.value || "-",
      r.shared_with_julian?.value || "-",
      r.school_source_url?.value || "-",
    ];
    console.log("  " + cells.map((c) => String(c).slice(0, 48)).join(" | "));
  }

  const creditsAfter = await api("GET", "/credits");
  console.log(`\ncredits_remaining=${creditsAfter.credits_remaining} delta=${creditsBefore.credits_remaining - creditsAfter.credits_remaining}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
