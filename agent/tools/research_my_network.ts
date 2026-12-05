import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import type { AutumnRow } from "@/features/autumn/types";
import type { Claim } from "@/features/research/db/dbUtils";
import { runAutumnTask } from "../lib/autumn-run";
import { cellText, resolvePerson, type ResolvedPerson } from "../lib/resolve-person";
import { personInputSchema } from "../lib/schemas";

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
    me: personInputSchema.describe("The user."),
    maxPeople: z
      .number()
      .int()
      .min(1)
      .max(25)
      .default(10)
      .describe("How many contacts the user wants."),
    refresh: z
      .boolean()
      .default(false)
      .describe("Research again even if enough contacts are saved. Costs credits."),
  }),
  async task({ me, maxPeople, refresh }, ctx) {
    "use workflow";
    const user = await resolvePerson(me, ctx.abortSignal);

    if (!refresh) {
      const saved = await readSavedContacts(user.profileUrl);
      if (saved.length >= maxPeople) {
        return { me: user, fromSaved: true, contacts: saved.slice(0, maxPeople) };
      }
    }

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
    return { me: user, fromSaved: false, creditsUsed: run.creditsUsed, ...saved };
  },
});

// One entry per person: the strongest saved claim about them.
async function readSavedContacts(profileUrl: string): Promise<Contact[]> {
  "use step";
  const { DB_UTILS } = await import("@/features/research/db/dbUtils");
  const found = await DB_UTILS.getContacts(profileUrl);
  if (found.err) {
    return [];
  }

  const rank = { documented_collaboration: 3, team_overlap: 2, shared_affiliation: 1, none: 0 };
  const best = new Map<string, (typeof found.val)[number]>();
  for (const contact of found.val) {
    const current = best.get(contact.profileUrl);
    if (current === undefined || rank[contact.kind] > rank[current.kind]) {
      best.set(contact.profileUrl, contact);
    }
  }

  const contacts: Contact[] = [];
  for (const contact of best.values()) {
    contacts.push({
      name: contact.name,
      profileUrl: contact.profileUrl,
      type: contact.type,
      evidence: contact.evidence,
      sourceUrl: contact.sourceUrl,
    });
  }
  return contacts;
}

async function saveContacts(user: ResolvedPerson, rows: AutumnRow[]) {
  "use step";
  const { DB_UTILS } = await import("@/features/research/db/dbUtils");
  const { kindForType } = await import("@/features/research/kinds");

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
      kind: kindForType(type),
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
