import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import type { AutumnRow } from "@/features/autumn/types";
import { researchWithProgress } from "../lib/autumn-run";
import { cellText, findSavedByName, type ResolvedPerson } from "../lib/resolve-person";
import { personInputSchema } from "../lib/schemas";
import { MOCK_ONLY, usesMockData } from "../lib/data-mode";

// Researches one person: role, employer, projects, links. Saved details
// are reused, so asking about the same person again costs nothing.

const COLUMNS = {
  name: { type: "str", description: "Full name." },
  profile_url: { type: "url", description: "Main public profile URL." },
  current_role: { type: "str", description: "Current job title or role." },
  current_employer: { type: "str", description: "Current company, school, or organization." },
  location: { type: "str", description: "City or region, if public." },
  recent_projects: {
    type: "str",
    description: "Up to three recent public projects, repos, papers, or products, with one line each.",
  },
  past_roles: { type: "str", description: "Up to three past roles with employer and dates." },
  education: { type: "str", description: "School, program, and graduation year if public." },
  other_profiles: { type: "str", description: "Other public profile URLs: LinkedIn, X, personal site." },
  summary: { type: "str", description: "Two sentences on who they are and what they work on." },
} as const;

const COLUMN_NAMES = Object.keys(COLUMNS);

export default defineWorkflowTool({
  description:
    "Look up one person: current role, employer, recent projects, past roles, education, and links, each with a source. Uses saved details when we have them (free). Otherwise researches with Autumn (under a minute, a few credits). People can be given by name only.",
  inputSchema: z.object({
    person: personInputSchema,
    refresh: z
      .boolean()
      .default(false)
      .describe("Research again even if saved details exist. Costs credits."),
  }),
  async *task({ person, refresh }, ctx) {
    "use workflow";
    if (usesMockData(ctx)) throw new Error(MOCK_ONLY);
    // Known profile, or a saved person with this name: both free.
    let known: ResolvedPerson | null = null;
    if (person.profileUrl) {
      known = { name: person.name ?? null, profileUrl: person.profileUrl.trim().toLowerCase() };
    } else if (person.name) {
      known = await findSavedByName(person.name);
    } else {
      throw new Error("Give a name or a profile URL.");
    }

    if (known !== null && !refresh) {
      const saved = await readSaved(known.profileUrl);
      if (saved !== null) {
        return { fromSaved: true, person: saved };
      }
    }

    // One Autumn task: for a name-only person it finds the profile and
    // researches it together, instead of a lookup and then research.
    const label = known?.name ?? person.name ?? known?.profileUrl ?? "";
    const lines = [`Research this person: ${label}.`];
    if (known !== null) {
      lines.push(`Profile: ${known.profileUrl}`);
    } else {
      lines.push("Find their main public profile (GitHub, then LinkedIn, then personal site) and put it in profile_url.");
    }
    if (person.hint) {
      lines.push(`What we know about them: ${person.hint}.`);
    }
    lines.push(
      "Return exactly one row, for this person. Leave a cell empty when no public source supports it.",
      "Where to look: start from their profile page, then LinkedIn and GitHub. Save the row as soon as the main cells are filled.",
    );
    const run = yield* researchWithProgress(
      {
        start: {
          prompt: lines.join("\n"),
          schema: COLUMNS,
          schemaOrder: COLUMN_NAMES,
          targetCount: 1,
        },
      },
      ctx.abortSignal,
    );

    const row = run.rows[0];
    if (!row) {
      throw new Error(`Autumn found nothing public about ${label}.`);
    }
    const profileUrl = known?.profileUrl ?? cellText(row, "profile_url")?.trim().toLowerCase() ?? null;
    if (profileUrl === null) {
      throw new Error(`Could not find a public profile for ${label}. Ask the user for a link.`);
    }
    const resolved = { name: known?.name ?? person.name ?? null, profileUrl };
    const saved = await saveDetails(resolved, row);
    return { fromSaved: false, creditsUsed: run.creditsUsed, person: saved };
  },
});

async function readSaved(profileUrl: string) {
  "use step";
  const { DB_UTILS } = await import("@/features/research/db/dbUtils");
  const found = await DB_UTILS.getSavedPerson(profileUrl);
  if (found.err || found.val === null || found.val.info === null) {
    return null;
  }
  if (!("details" in found.val.info)) {
    return null;
  }
  return found.val;
}

async function saveDetails(person: ResolvedPerson, row: AutumnRow) {
  "use step";
  const { DB_UTILS } = await import("@/features/research/db/dbUtils");

  const details: Record<string, { value: string; source: string | null }> = {};
  for (const column of COLUMN_NAMES) {
    if (column === "name" || column === "profile_url") {
      continue;
    }
    const value = cellText(row, column);
    if (value !== null) {
      details[column] = { value, source: row.sources[column] ?? null };
    }
  }

  const saved = await DB_UTILS.savePersonInfo({
    profileUrl: person.profileUrl,
    name: cellText(row, "name") ?? person.name,
    info: { details },
  });
  if (saved.err) {
    // The research is still worth showing even if the save failed.
    return { profile_url: person.profileUrl, name: person.name, info: { details }, saveError: saved.val.message };
  }
  return saved.val;
}
