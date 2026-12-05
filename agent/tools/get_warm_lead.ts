import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import { runAutumnTask } from "../lib/autumn-run";
import { resolvePerson, type ResolvedPerson } from "../lib/resolve-person";
import { personInputSchema } from "../lib/schemas";

// Researches who can introduce the requester to the target, then saves and
// ranks what Autumn found. Runs as a background task: Autumn takes minutes.
export default defineWorkflowTool({
  description:
    "Research new routes from the requester to a target person with Autumn (public web research, takes several minutes, costs Autumn credits). People can be given by name only. Saves every sourced relationship it finds, then returns the ranked routes: a default recommendation, alternatives, and leads that need verifying. Use when the saved graph has no good route to the target.",
  inputSchema: z.object({
    requester: personInputSchema.describe("The user asking for the introduction."),
    target: personInputSchema.describe("The person the user wants to reach."),
    topic: z
      .string()
      .optional()
      .describe("What the user wants to talk to the target about, in a few words."),
    maxConnectors: z
      .number()
      .int()
      .min(1)
      .max(10)
      .default(5)
      .describe("How many possible connectors Autumn should look for."),
  }),
  async task(input, ctx) {
    "use workflow";
    const requester = await resolvePerson(input.requester, ctx.abortSignal);
    const target = await resolvePerson(input.target, ctx.abortSignal);
    const brief = await buildBrief(requester, target, input.maxConnectors);
    const run = await runAutumnTask(brief, ctx.abortSignal);
    const rawRows = run.rows.map((row) => row.raw);
    const result = await saveAndRank(rawRows, requester, target, input.topic ?? null);
    return {
      requester,
      target,
      autumnTaskId: run.taskId,
      creditsUsed: run.creditsUsed,
      rowsFound: run.rows.length,
      ...result,
    };
  },
});

function toBriefPerson(person: ResolvedPerson) {
  return { profileUrl: person.profileUrl, name: person.name ?? undefined };
}

async function buildBrief(
  requester: ResolvedPerson,
  target: ResolvedPerson,
  maxConnectors: number,
) {
  "use step";
  const { buildConnectorBrief } = await import("@/features/autumn/brief");
  return buildConnectorBrief({
    requester: toBriefPerson(requester),
    target: toBriefPerson(target),
    targetCount: maxConnectors,
  });
}

async function saveAndRank(
  rawRows: Record<string, unknown>[],
  requester: ResolvedPerson,
  target: ResolvedPerson,
  topic: string | null,
) {
  "use step";
  const { findConnection, normalizeAutumnConnectorRows, personIdFromUrl } =
    await import("@/features/graph");
  const { DB_UTILS } = await import("@/features/research/db/dbUtils");

  const graph = normalizeAutumnConnectorRows(rawRows, {
    requester: toBriefPerson(requester),
    target: toBriefPerson(target),
  });

  // Saving is for later reuse. A failed save must not cost the user the
  // answer they just paid credits for, so report it and keep going.
  const saved = await DB_UTILS.saveGraph(graph);
  let savedSummary: { people: number; newRelationships: number } | { error: string };
  if (saved.ok) {
    savedSummary = saved.val;
  } else {
    savedSummary = { error: saved.val.message };
  }

  const ranked = await findConnection({
    graph,
    targetId: personIdFromUrl(target.profileUrl),
    query: topic,
  });
  return { saved: savedSummary, ...ranked };
}
