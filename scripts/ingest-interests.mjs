// Load a fixtures/probe-interests-*.live.json file into public.person_interests.
// Works for both single-person and batch probes (profile_url is read per row,
// falling back to the top-level person when the row cell is missing).
//
// Usage: node --env-file=.env scripts/ingest-interests.mjs <fixture_path>

import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";

const PSQL = process.env.PSQL || "psql";
const path = process.argv[2];
if (!path) { console.error("usage: ingest-interests.mjs <fixture_path>"); process.exit(1); }

const probe = JSON.parse(readFileSync(path, "utf8"));
const rows = probe.output?.rows ?? [];
const fallback = probe.person?.profileUrl?.toLowerCase() ?? null;

// Autumn may hand back a variant of the URL we asked about ("www.",
// "ca.linkedin.com", a trailing slash). Map each row onto the person we
// asked about, matching on the last path segment; drop rows for anyone else.
const asked = (probe.people ?? (probe.person ? [probe.person] : [])).map((p) => p.profileUrl.toLowerCase());
const handleOf = (url) => url.replace(/\/+$/, "").split("/").pop();
const askedUrl = (raw) => {
  const url = (raw || "").toLowerCase().replace(/\/+$/, "");
  if (!url) return null;
  if (asked.length === 0 || asked.includes(url)) return url;
  return asked.find((a) => handleOf(a) === handleOf(url)) ?? null;
};

const sqlLit = (v) => (v == null || v === "" ? "NULL" : "'" + String(v).replace(/'/g, "''") + "'");

const peopleSeen = new Map();
if (probe.person) peopleSeen.set(probe.person.profileUrl.toLowerCase(), probe.person.name ?? null);
for (const p of probe.people ?? []) {
  const url = p.profileUrl.toLowerCase();
  if (!peopleSeen.has(url)) peopleSeen.set(url, p.name ?? null);
}

const values = [];
for (const r of rows) {
  const profile = askedUrl(r.profile_url?.value) ?? (r.profile_url?.value ? null : fallback);
  if (!profile) continue;
  const topic = r.topic?.value;
  if (!topic) continue;
  peopleSeen.set(profile, peopleSeen.get(profile) ?? null);
  values.push(
    "(" +
      [
        sqlLit(profile),
        sqlLit(topic),
        sqlLit(r.summary?.value ?? null),
        sqlLit(r.evidence_type?.value ?? null),
        sqlLit(r.surface?.value ?? null),
        sqlLit(r.topic_source_url?.value ?? null),
        sqlLit(r.date?.value ?? null),
        "FALSE",
      ].join(", ") +
      ")",
  );
}

const peopleUpserts = [...peopleSeen.entries()]
  .map(([url, name]) => `(${sqlLit(url)}, ${sqlLit(name)})`)
  .join(",\n  ");

const sql = `
BEGIN;

INSERT INTO public.people (profile_url, name) VALUES
  ${peopleUpserts}
ON CONFLICT (profile_url) DO UPDATE
  SET name = COALESCE(public.people.name, EXCLUDED.name);

${values.length
  ? `INSERT INTO public.person_interests (profile_url, topic, summary, evidence_type, surface, source_url, date, confirmed) VALUES
  ${values.join(",\n  ")}
ON CONFLICT ON CONSTRAINT person_interests_unique DO NOTHING;`
  : "-- no rows"}

COMMIT;

SELECT profile_url, COUNT(*) AS topic_count
FROM public.person_interests
GROUP BY profile_url
ORDER BY profile_url;
`;

console.log(`planned: ${peopleSeen.size} people upserts, ${values.length} interest rows`);

const conn = process.env.POSTGRES_URL_NON_POOLING;
if (!conn) { console.error("POSTGRES_URL_NON_POOLING missing"); process.exit(1); }

const psql = spawn(PSQL, [conn, "-v", "ON_ERROR_STOP=1", "-f", "-"], { stdio: ["pipe", "inherit", "inherit"] });
psql.stdin.write(sql);
psql.stdin.end();
psql.on("exit", (code) => process.exit(code ?? 0));
