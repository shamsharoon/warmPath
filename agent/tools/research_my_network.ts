import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import type { AutumnRow } from "@/features/autumn/types";
import { runAutumnTask } from "../lib/autumn-run";
import { cellText, resolvePerson, type ResolvedPerson } from "../lib/resolve-person";
import { personInputSchema } from "../lib/schemas";

// Fills in who the user already knows: people with public evidence of
// working with them. Saves each as a sourced relationship.

const COLUMNS = {
  person_name: { type: "str", description: "Full name of the person." },
  person_profile_url: {
    type: "url",
    description: "Their main public profile URL: GitHub, then LinkedIn, then personal site.",
  },
  relationship_type: {
    type: "str",
    description:
      "One of: project_collaboration, coworkers, classmates, hackathon_teammates, co_authors, event_co_speakers, public_interaction.",
  },
  evidence: {
    type: "str",
    description: "One sentence naming the shared project, team, class, or event.",
  },
  relationship_date: {
    type: "str",
    description: "Most recent date of the shared work (YYYY-MM or YYYY-MM-DD).",
  },
} as const;

const COLUMN_NAMES = Object.keys(COLUMNS);

export default defineWorkflowTool({
  description:
    "Find people the user has publicly worked with (shared repos, jobs, classes, hackathons, papers, events) and save them as the user's contacts, each with evidence and a source. Takes several minutes and costs Autumn credits. Use when the user wants to map who they know, or before searching routes for a new user.",
  inputSchema: z.object({
    me: personInputSchema.describe("The user."),
    maxPeople: z
      .number()
      .int()
      .min(1)
      .max(25)
      .default(10)
      .describe("How many contacts to look for."),
  }),
  async task({ me, maxPeople }, ctx) {
    "use workflow";
    const user = await resolvePerson(me, ctx.abortSignal);

    const lines = [
      `Find up to ${maxPeople} distinct people who have publicly worked with ${user.name ?? user.profileUrl}.`,
      `Their profile: ${user.profileUrl}`,
    ];
    if (me.hint) {
      lines.push(`What we know about them: ${me.hint}.`);
    }
    lines.push(
      "Count shared repositories and commits, co-authored papers, hackathon teams, shared employers with overlapping dates, classes or labs, and events where both spoke. Prefer the strongest and most recent evidence. Every row must cite a public source that names both people. Do not include the person themselves.",
    );
    const run = await runAutumnTask(
      {
        prompt: lines.join("\n"),
        schema: COLUMNS,
        schemaOrder: COLUMN_NAMES,
        targetCount: maxPeople,
      },
      ctx.abortSignal,
    );

    const saved = await saveContacts(user, run.rows);
    return { me: user, creditsUsed: run.creditsUsed, ...saved };
  },
});

async function saveContacts(user: ResolvedPerson, rows: AutumnRow[]) {
  "use step";
  const { DB_UTILS } = await import("@/features/research/db/dbUtils");

  const people = [{ profileUrl: user.profileUrl, name: user.name }];
  const claims = [];
  const contacts = [];
  for (const row of rows) {
    const profileUrl = cellText(row, "person_profile_url")?.trim().toLowerCase() ?? null;
    if (profileUrl === null) {
      continue;
    }
    const name = cellText(row, "person_name");
    const type = cellText(row, "relationship_type");
    const evidence = cellText(row, "evidence");
    const sourceUrl = row.sources.evidence ?? row.sources.person_profile_url ?? null;

    people.push({ profileUrl, name });
    claims.push({
      from: user.profileUrl,
      to: profileUrl,
      type,
      date: cellText(row, "relationship_date"),
      evidence,
      sourceUrl,
    });
    contacts.push({ name, profileUrl, type, evidence, sourceUrl });
  }

  const saved = await DB_UTILS.savePeopleAndClaims(people, claims);
  if (saved.err) {
    return { contacts, saved: { error: saved.val.message } };
  }
  return { contacts, saved: saved.val };
}
