// Load fixtures/signals-probe-v2.live.json into public.people and
// public.relationships. One relationships row per populated (row, hop, signal)
// cell. Cells with only a source_url and no evidence text become unconfirmed
// leads (evidence IS NULL).
//
// Run: node --env-file=.env.local scripts/ingest-signals-probe-v2.mjs

import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";

const PROBE_PATH = process.argv[2] ?? "fixtures/signals-probe-v2.live.json";
const PSQL = "/opt/homebrew/Cellar/postgresql@15/15.15_1/bin/psql";

const SIGNALS = [
  "project_collaboration",
  "work_overlap",
  "education_overlap",
  "social_signal",
  "public_discourse",
  "event_colocation",
  "public_recognition",
];

const probe = JSON.parse(readFileSync(PROBE_PATH, "utf8"));
const rows = probe.output?.rows ?? [];
const requester = probe.requester.profileUrl.toLowerCase();
const target = probe.target.profileUrl.toLowerCase();

function looksLikeProfile(url) {
  if (!url || typeof url !== "string") return false;
  // Reject obvious non-profile LinkedIn URLs (posts, pulse articles).
  if (/linkedin\.com\/(posts|pulse|feed)/i.test(url)) return false;
  if (/github\.com\/[^/]+\/[^/]+/i.test(url) && !/github\.com\/[^/]+\/?$/.test(url)) {
    // github.com/user/repo is not a profile; github.com/user is.
    return false;
  }
  return /^https?:\/\//i.test(url);
}

const people = new Map(); // profile_url -> name | null
people.set(requester, probe.requester.name ?? null);
people.set(target, probe.target.name ?? null);

const relationships = []; // {from, to, type, date, evidence, source_url}
const skipped = [];

function norm(url) {
  return typeof url === "string" ? url.toLowerCase() : url;
}

for (const [i, row] of rows.entries()) {
  const connector = norm(row.connector_profile_url?.value ?? null);
  const connectorName = row.connector_name?.value ?? null;
  const routeType = row.route_type?.value ?? null;
  const date = row.relationship_date?.value ?? null;

  if (!connector) { skipped.push(`row ${i}: no connector_profile_url`); continue; }
  if (!looksLikeProfile(connector)) { skipped.push(`row ${i}: connector is not a profile URL (${connector})`); continue; }

  const isDirect = connector === norm(requester) || routeType === "direct";

  if (!isDirect) {
    people.set(connector, connectorName ?? people.get(connector) ?? null);
  }

  for (const sig of SIGNALS) {
    for (const prefix of ["r2c", "c2t"]) {
      // On direct routes, r2c is requester->requester (meaningless); skip it.
      // Emit c2t cells as requester->target (Vincent->Julian) evidence.
      if (isDirect && prefix === "r2c") continue;
      const evidence = row[`${prefix}_${sig}`]?.value ?? null;
      const sourceUrl = row[`${prefix}_${sig}_source_url`]?.value ?? null;
      if (evidence == null && sourceUrl == null) continue;
      const from = norm(prefix === "r2c" ? requester : connector);
      const to = norm(prefix === "r2c" ? connector : target);
      if (from === to) continue; // schema CHECK
      relationships.push({ from, to, type: sig, date, evidence, source_url: sourceUrl });
    }
  }
}

function sqlLit(v) {
  if (v === null || v === undefined) return "NULL";
  return "'" + String(v).replace(/'/g, "''") + "'";
}

const peopleValues = [...people.entries()]
  .map(([url, name]) => `(${sqlLit(url)}, ${sqlLit(name)})`)
  .join(",\n  ");

const relValues = relationships
  .map((r) => `(${sqlLit(r.from)}, ${sqlLit(r.to)}, ${sqlLit(r.type)}, ${sqlLit(r.date)}, ${sqlLit(r.evidence)}, ${sqlLit(r.source_url)}, FALSE)`)
  .join(",\n  ");

const sql = `
BEGIN;

INSERT INTO public.people (profile_url, name) VALUES
  ${peopleValues}
ON CONFLICT (profile_url) DO UPDATE
  SET name = COALESCE(EXCLUDED.name, public.people.name);

${relValues
  ? `INSERT INTO public.relationships (from_profile_url, to_profile_url, type, date, evidence, source_url, confirmed) VALUES
  ${relValues}
ON CONFLICT ON CONSTRAINT relationships_unique DO NOTHING;`
  : "-- no relationships to insert"}

COMMIT;

SELECT 'people' AS tbl, COUNT(*) FROM public.people
UNION ALL
SELECT 'relationships', COUNT(*) FROM public.relationships;
`;

console.log(`planned: ${people.size} people, ${relationships.length} relationships`);
if (skipped.length) {
  console.log("skipped rows:");
  for (const line of skipped) console.log("  -", line);
}

const connStr = process.env.POSTGRES_URL_NON_POOLING;
if (!connStr) { console.error("POSTGRES_URL_NON_POOLING missing in env"); process.exit(1); }

const psql = spawn(PSQL, [connStr, "-v", "ON_ERROR_STOP=1", "-f", "-"], { stdio: ["pipe", "inherit", "inherit"] });
psql.stdin.write(sql);
psql.stdin.end();
psql.on("exit", (code) => process.exit(code ?? 0));
