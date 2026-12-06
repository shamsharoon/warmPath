// Load a fixtures/probe-roles-*.live.json file into public.person_roles.
// Usage: node --env-file=.env scripts/ingest-roles.mjs <fixture_path>

import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";

const PSQL = process.env.PSQL || "psql";
const path = process.argv[2];
if (!path) { console.error("usage: ingest-roles.mjs <fixture_path>"); process.exit(1); }

const probe = JSON.parse(readFileSync(path, "utf8"));
const rows = probe.output?.rows ?? [];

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

const peopleSeen = new Map(); // profile_url -> name
const values = [];
for (const r of rows) {
  const profile = askedUrl(r.profile_url?.value);
  if (!profile) continue;
  const name = r.name?.value || null;
  peopleSeen.set(profile, name ?? peopleSeen.get(profile) ?? null);

  const company = r.company?.value;
  if (!company) continue;
  values.push(
    "(" +
      [
        sqlLit(profile),
        sqlLit(company),
        sqlLit(r.team?.value ?? null),
        sqlLit(r.role?.value ?? null),
        sqlLit(r.start_date?.value ?? null),
        sqlLit(r.end_date?.value ?? null),
        sqlLit(r.role_source_url?.value ?? null),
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
  ? `INSERT INTO public.person_roles (profile_url, company, team, role, start_date, end_date, source_url, confirmed) VALUES
  ${values.join(",\n  ")}
ON CONFLICT ON CONSTRAINT person_roles_unique DO NOTHING;`
  : "-- no roles"}

COMMIT;

SELECT profile_url, COUNT(*) AS role_count
FROM public.person_roles
GROUP BY profile_url
ORDER BY profile_url;
`;

console.log(`planned: ${peopleSeen.size} people upserts, ${values.length} role rows`);

const conn = process.env.POSTGRES_URL_NON_POOLING;
if (!conn) { console.error("POSTGRES_URL_NON_POOLING missing"); process.exit(1); }

const psql = spawn(PSQL, [conn, "-v", "ON_ERROR_STOP=1", "-f", "-"], { stdio: ["pipe", "inherit", "inherit"] });
psql.stdin.write(sql);
psql.stdin.end();
psql.on("exit", (code) => process.exit(code ?? 0));
