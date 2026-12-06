import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import type { AutumnRow } from "@/features/autumn/types";
import type { Claim } from "@/features/research/db/dbUtils";
import { alreadyFound } from "../lib/already-found";
import { previewColumns, researching, researchWithProgress } from "../lib/autumn-run";
import { cellText, resolvePersonWithProgress, type ResolvedPerson } from "../lib/resolve-person";
import { personInputSchema } from "../lib/schemas";
import { MOCK_ONLY, usesMockData } from "../lib/data-mode";
import { meOrSignedIn } from "../lib/me";

// Fills in who the user already knows: people with public evidence of
// working with them. Saved contacts come back free; Autumn runs only when
// we have fewer than asked for, or the user wants fresh research.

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

type Contact = {
  name: string | null;
  profileUrl: string;
  type: string | null;
  evidence: string | null;
  sourceUrl: string | null;
};

export default defineWorkflowTool({
  description:
    "List people the user has publicly worked with (shared repos, jobs, classes, hackathons, papers, events), each with evidence and a source. Returns saved contacts for free when there are enough. Otherwise researches with Autumn (several minutes, costs credits) and saves what it finds. Use when the user wants to see who they know.",
  inputSchema: z.object({
    me: personInputSchema
      .optional()
      .describe("The user. Leave out when they are signed in with a profile."),
    maxPeople: z
      .number()
      .int()
      .min(1)
      .max(25)
      .default(5)
      .describe("How many contacts the user wants (or how many more, with moreFromTaskId)."),
    moreFromTaskId: z
      .string()
      .optional()
      .describe("The autumnTaskId of an earlier network search. The new search skips the people it found and returns only new ones."),
    refresh: z
      .boolean()
      .default(false)
      .describe("Research again even if enough contacts are saved. Costs credits."),
  }),
  async *task({ me, maxPeople, refresh, moreFromTaskId }, ctx) {
    "use workflow";
    if (usesMockData(ctx)) throw new Error(MOCK_ONLY);
    yield researching("Finding your profile");
    const given = meOrSignedIn(ctx, me);
    const user = yield* resolvePersonWithProgress(given, ctx.abortSignal);

    if (!refresh && !moreFromTaskId) {
      const saved = await readSavedContacts(user.profileUrl);
      if (saved.length >= maxPeople) {
        return { me: user, fromSaved: true, contacts: saved.slice(0, maxPeople) };
      }
    }

    const lines = [
      `Find up to ${maxPeople} distinct people who have publicly worked with ${user.name ?? user.profileUrl}.`,
      `Their profile: ${user.profileUrl}`,
    ];
    if (given.hint) {
      lines.push(`What we know about them: ${given.hint}.`);
    }
    lines.push(
      "Count shared repositories and commits, co-authored papers, hackathon teams, shared employers with overlapping dates, classes or labs, and events where both spoke. Prefer the strongest and most recent evidence. Every row must cite a public source that names both people. Do not include the person themselves.",
      "Where to look: start from their profile, then GitHub (repos they share with others, contributors) and LinkedIn (shared employers and schools). Run one wave of searches, then save each person as soon as their row is filled. Do not re-check saved rows.",
    );
    if (moreFromTaskId) {
      lines.push(await alreadyFound(moreFromTaskId, "person_name", "person_profile_url"));
    }
    const spec = {
      start: {
        prompt: lines.join("\n"),
        schema: COLUMNS,
        schemaOrder: COLUMN_NAMES,
        targetCount: maxPeople,
      },
    };
    const run = yield* researchWithProgress(
      spec,
      ctx.abortSignal,
      previewColumns("person_name", "evidence"),
    );

    const saved = await saveContacts(user, run.rows);
    return { me: user, fromSaved: false, autumnTaskId: run.taskId, creditsUsed: run.creditsUsed, ...saved };
  },
});

// One entry per person the user has a usable saved link with, strongest
// first, scored by Vincent's rules (load-supabase.ts). Leads are left out.
async function readSavedContacts(profileUrl: string): Promise<Contact[]> {
  "use step";
  const { loadGraphFromSupabase } = await import("@/features/graph/load-supabase");

  let graph;
  try {
    graph = await loadGraphFromSupabase(profileUrl);
  } catch {
    return [];
  }

  const mine = [];
  for (const edge of graph.edges) {
    if (edge.isLead) {
      continue;
    }
    if (edge.a !== graph.requesterId && edge.b !== graph.requesterId) {
      continue;
    }
    mine.push(edge);
  }
  mine.sort((x, y) => y.strength - x.strength);

  const contacts: Contact[] = [];
  for (const edge of mine) {
    const other = edge.a === graph.requesterId ? edge.b : edge.a;
    let best = edge.observations[0];
    for (const observation of edge.observations) {
      if (observation.summary !== null && (best === undefined || best.summary === null)) {
        best = observation;
      }
    }
    contacts.push({
      name: graph.people[other]?.name ?? null,
      profileUrl: other,
      type: best?.relationshipType ?? null,
      evidence: best?.summary ?? null,
      sourceUrl: best?.sourceUrl ?? null,
    });
  }
  return contacts;
}

async function saveContacts(user: ResolvedPerson, rows: AutumnRow[]) {
  "use step";
  const { DB_UTILS } = await import("@/features/research/db/dbUtils");

  const people = [{ profileUrl: user.profileUrl, name: user.name }];
  const claims: Claim[] = [];
  const contacts: Contact[] = [];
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
