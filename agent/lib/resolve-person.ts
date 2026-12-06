import type { AutumnRow } from "@/features/autumn/types";
import { previewColumns, researchWithProgress, type ResearchProgress } from "./autumn-run";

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

// A one-row lookup should land in well under a minute.
const LOOKUP_MAX_MS = 45_000;

export async function resolvePerson(
  person: PersonInput,
  signal: AbortSignal,
): Promise<ResolvedPerson> {
  const stream = resolvePersonWithProgress(person, signal);
  for (;;) {
    const next = await stream.next();
    if (next.done) {
      return next.value;
    }
  }
}

// Same as resolvePerson, but yields Autumn's live progress so the chat can
// show the lookup. Use with yield* in a tool body.
export async function* resolvePersonWithProgress(
  person: PersonInput,
  signal: AbortSignal,
): AsyncGenerator<ResearchProgress, ResolvedPerson> {
  // Profile URLs are compared lower-cased everywhere (see personIdFromUrl).
  if (person.profileUrl) {
    return { name: person.name ?? null, profileUrl: person.profileUrl.trim().toLowerCase() };
  }
  if (!person.name) {
    throw new Error("Give a name or a profile URL for each person.");
  }

  const saved = await findSavedByName(person.name);
  if (saved !== null) {
    return saved;
  }

  const lines = [`Find the public profile of this person: ${person.name}.`];
  if (person.hint) {
    lines.push(`What we know about them: ${person.hint}.`);
  }
  lines.push(
    "Prefer their GitHub profile, then LinkedIn, then a personal site. Return exactly one person, the most likely match. Save the row as soon as you find them.",
  );
  const run = yield* researchWithProgress(
    {
      start: {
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
      maxMs: LOOKUP_MAX_MS,
    },
    signal,
    previewColumns("name", "profile_url"),
  );

  const row = run.rows[0];
  const profileUrl = row ? (cellText(row, "profile_url")?.trim().toLowerCase() ?? null) : null;
  if (!row || profileUrl === null) {
    throw new Error(
      `Could not find a public profile for ${person.name}. Ask the user for a link.`,
    );
  }
  // Web research returns its closest match, which can be someone else
  // entirely ("Boardy" found "Chris Board"). Every word the user gave must
  // start a word of the found name, so a short first name still counts:
  // "Tobi Lutke" matches "Tobias Lütke".
  const foundName = cellText(row, "name");
  if (foundName) {
    const have = words(foundName);
    const missing = words(person.name).filter((word) => !startsAWord(word, have));
    if (missing.length > 0) {
      throw new Error(
        `Web research found ${foundName}, whose name does not match "${person.name}". Do not use them. If "${person.name}" is a company, product or brand, use find_warm_path with company. Otherwise ask the user for a link or a hint.`,
      );
    }
  }
  return { name: foundName ?? person.name, profileUrl };
}

// A saved person whose name has every word the user said, as whole words:
// "Vincent" finds "Vincent Wong", "Shams" doesn't find "Ali Shamsi".
// When several match, the one with the most saved relationships wins: a
// duplicate or look-alike profile rarely has any.
export async function findSavedByName(name: string) {
  "use step";
  const { DB_UTILS } = await import("@/features/research/db/dbUtils");
  const found = await DB_UTILS.findPeopleByName(name);
  if (found.err) {
    return null;
  }

  const wanted = words(name);
  const matches: { name: string | null; profileUrl: string }[] = [];
  for (const person of found.val) {
    const have = words(person.name ?? "");
    let all = true;
    for (const word of wanted) {
      if (!have.includes(word)) {
        all = false;
      }
    }
    if (all) {
      matches.push({ name: person.name, profileUrl: person.profile_url });
    }
  }

  if (matches.length === 1) {
    return matches[0];
  }
  if (matches.length > 1) {
    const counts = await DB_UTILS.countRelationships(matches.map((match) => match.profileUrl));
    if (counts.err) {
      return matches[0];
    }
    return [...matches].sort(
      (a, b) => (counts.val[b.profileUrl] ?? 0) - (counts.val[a.profileUrl] ?? 0),
    )[0];
  }
  return null;
}

// Lower-cased words with accents removed, so "Lütke" reads as "lutke".
function words(text: string): string[] {
  const plain = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return plain.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function startsAWord(word: string, have: string[]): boolean {
  for (const other of have) {
    if (other.startsWith(word)) {
      return true;
    }
  }
  return false;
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
