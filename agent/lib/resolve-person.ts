import type { AutumnRow } from "@/features/autumn/types";
import { runAutumnTask } from "./autumn-run";

// Lets the user name people in plain language. A person given only by name
// is found in the saved people first (free), then with a one-row Autumn
// search (a few credits). Call from a workflow body.

export type PersonInput = {
  name?: string;
  profileUrl?: string;
  // Anything that tells same-named people apart: school, company, city.
  hint?: string;
};

export type ResolvedPerson = { name: string | null; profileUrl: string };

export async function resolvePerson(
  person: PersonInput,
  signal: AbortSignal,
): Promise<ResolvedPerson> {
  // Profile URLs are compared lower-cased everywhere (see personIdFromUrl).
  if (person.profileUrl) {
    return { name: person.name ?? null, profileUrl: person.profileUrl.trim().toLowerCase() };
  }
  if (!person.name) {
    throw new Error("Give a name or a profile URL for each person.");
  }

  const saved = await findSavedByExactName(person.name);
  if (saved !== null) {
    return saved;
  }

  const lines = [`Find the public profile of this person: ${person.name}.`];
  if (person.hint) {
    lines.push(`What we know about them: ${person.hint}.`);
  }
  lines.push(
    "Prefer their GitHub profile, then LinkedIn, then a personal site. Return exactly one person, the most likely match.",
  );
  const run = await runAutumnTask(
    {
      prompt: lines.join("\n"),
      schema: {
        name: { type: "str", description: "Full name" },
        profile_url: {
          type: "url",
          description: "Main public profile URL: GitHub, then LinkedIn, then personal site.",
        },
      },
      schemaOrder: ["name", "profile_url"],
      targetCount: 1,
    },
    signal,
  );

  const row = run.rows[0];
  const profileUrl = row ? (cellText(row, "profile_url")?.trim().toLowerCase() ?? null) : null;
  if (!row || profileUrl === null) {
    throw new Error(
      `Could not find a public profile for ${person.name}. Ask the user for a link.`,
    );
  }
  return { name: cellText(row, "name") ?? person.name, profileUrl };
}

async function findSavedByExactName(name: string) {
  "use step";
  const { DB_UTILS } = await import("@/features/research/db/dbUtils");
  const found = await DB_UTILS.findPeopleByName(name);
  if (found.err) {
    return null;
  }
  const wanted = name.trim().toLowerCase();
  for (const person of found.val) {
    if (person.name?.trim().toLowerCase() === wanted) {
      return { name: person.name, profileUrl: person.profile_url };
    }
  }
  return null;
}

// A cell as text, or null when Autumn left it empty.
export function cellText(row: AutumnRow, column: string): string | null {
  const value = row.cells[column];
  if (value === null || value === undefined || value === "") {
    return null;
  }
  if (Array.isArray(value)) {
    return value.join("; ");
  }
  return String(value);
}
