// Load fixtures/probe-education.live.json into public.relationships.
// For each candidate with shared_with_vincent == "yes" we emit a
// vincent->candidate education_overlap row; similarly for shared_with_julian
// we emit a candidate->julian row. Evidence is "<school>: <program>".
//
// Run: node --env-file=.env scripts/ingest-education-probe.mjs

import { readFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";

const PROBE_PATH = "fixtures/probe-education.live.json";
const PSQL = process.env.PSQL || "psql";
const SIG = "education_overlap";

const probe = JSON.parse(readFileSync(PROBE_PATH, "utf8"));
const rows = probe.output?.rows ?? [];
const requester = probe.requester.profileUrl.toLowerCase();
const target = probe.target.profileUrl.toLowerCase();

const conn = process.env.POSTGRES_URL_NON_POOLING;
if (!conn) { console.error("POSTGRES_URL_NON_POOLING missing"); process.exit(1); }

// Use the profile URL already in public.people: the probe returns
// "ca.linkedin.com/in/x" where the table may hold "linkedin.com/in/x".
const existing = new Set(
  spawnSync(PSQL, [conn, "-At", "-c", "SELECT profile_url FROM public.people"], { encoding: "utf8" })
    .stdout.split("\n").filter(Boolean),
);
const resolveUrl = (url) => {
  if (existing.has(url)) return url;
  const plain = url.replace(/^https:\/\/[a-z]{2}\.linkedin\.com\//, "https://linkedin.com/");
  const www = plain.replace("https://linkedin.com/", "https://www.linkedin.com/");
  return [plain, www].find((u) => existing.has(u)) ?? url;
};

const sqlLit = (v) => (v == null ? "NULL" : "'" + String(v).replace(/'/g, "''") + "'");

const peopleUpserts = [];
// Each person's own school, for the profile panel (graph-live.ts loadAbout).
// A research stint is not enrolment, so it's left out.
const schoolUpdates = [];
const relInserts = [];

for (const row of rows) {
  const url = resolveUrl((row.person_profile_url?.value || "").toLowerCase());
  if (!url) continue;
  const name = row.name?.value || null;
  const school = row.school?.value || null;
  const program = row.program?.value || null;
  const sourceUrl = row.school_source_url?.value || null;
  const sharedV = (row.shared_with_vincent?.value || "").toLowerCase();
  const sharedJ = (row.shared_with_julian?.value || "").toLowerCase();

  const evidence = school ? (program ? `${school}: ${program}` : school) : null;

  peopleUpserts.push(`(${sqlLit(url)}, ${sqlLit(name)})`);
  const years = row.years?.value || "";
  if (school && !/research/i.test(`${years} ${program ?? ""}`)) {
    const info = { school, school_program: program, school_source_url: sourceUrl };
    schoolUpdates.push(
      `UPDATE public.people SET info = COALESCE(info, '{}'::jsonb) || ${sqlLit(JSON.stringify(info))}::jsonb WHERE profile_url = ${sqlLit(url)};`,
    );
  }

  if (sharedV === "yes" && url !== requester) {
    relInserts.push(`(${sqlLit(requester)}, ${sqlLit(url)}, ${sqlLit(SIG)}, NULL, ${sqlLit(evidence)}, ${sqlLit(sourceUrl)}, FALSE)`);
  }
  if (sharedJ === "yes" && url !== target) {
    relInserts.push(`(${sqlLit(url)}, ${sqlLit(target)}, ${sqlLit(SIG)}, NULL, ${sqlLit(evidence)}, ${sqlLit(sourceUrl)}, FALSE)`);
  }
}

const sql = `
BEGIN;

INSERT INTO public.people (profile_url, name) VALUES
  ${peopleUpserts.join(",\n  ")}
ON CONFLICT (profile_url) DO UPDATE
  SET name = COALESCE(public.people.name, EXCLUDED.name);

${relInserts.length
  ? `INSERT INTO public.relationships (from_profile_url, to_profile_url, type, date, evidence, source_url, confirmed) VALUES
  ${relInserts.join(",\n  ")}
ON CONFLICT ON CONSTRAINT relationships_unique DO NOTHING;`
  : "-- no relationships to insert"}

${schoolUpdates.join("\n")}

COMMIT;

SELECT type,
       COUNT(*)                                     AS total,
       COUNT(*) FILTER (WHERE evidence IS NOT NULL) AS with_evidence
FROM public.relationships
WHERE type = '${SIG}'
GROUP BY type;
`;

console.log(`planned: ${peopleUpserts.length} people upserts, ${relInserts.length} education_overlap rows`);

const psql = spawn(PSQL, [conn, "-v", "ON_ERROR_STOP=1", "-f", "-"], { stdio: ["pipe", "inherit", "inherit"] });
psql.stdin.write(sql);
psql.stdin.end();
psql.on("exit", (code) => process.exit(code ?? 0));
