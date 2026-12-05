import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import { runAutumnTask } from "../lib/autumn-run";

const personSchema = z.object({
  profileUrl: z
    .url()
    .describe("Public profile URL: GitHub, LinkedIn, or personal site."),
  name: z.string().optional(),
});

type Person = z.infer<typeof personSchema>;

// Researches who can introduce the requester to the target, then saves and
// ranks what Autumn found. Runs as a background task: Autumn takes minutes.
export default defineWorkflowTool({
  description:
    "Research new routes from the requester to a target person with Autumn (public web research, takes several minutes, costs Autumn credits). Saves every sourced relationship it finds, then returns the ranked routes: a default recommendation, alternatives, and leads that need verifying. Use when the saved graph has no good route to the target.",
  inputSchema: z.object({
    requester: personSchema.describe("The user asking for the introduction."),
    target: personSchema.describe("The person the user wants to reach."),
    topic: z
      .string()
      .optional()
      .describe("What the user wants to talk to the target about, in a few words."),
    maxConnectors: z
      .number()
      .int()
      .min(1)
      .max(10)
      .default(10)
      .describe("How many possible connectors Autumn should look for."),
  }),
  async task({ requester, target, topic, maxConnectors }, ctx) {
    "use workflow";
    const brief = await buildBrief(requester, target, maxConnectors);
    const run = await runAutumnTask(brief, ctx.abortSignal);
    const rawRows = run.rows.map((row) => row.raw);
    const result = await saveAndRank(rawRows, requester, target, topic ?? null);
    return {
      autumnTaskId: run.taskId,
      creditsUsed: run.creditsUsed,
      rowsFound: run.rows.length,
      ...result,
    };
  },
});

async function buildBrief(requester: Person, target: Person, maxConnectors: number) {
  "use step";
  const { buildConnectorBrief } = await import("@/features/autumn/brief");
  return buildConnectorBrief({ requester, target, targetCount: maxConnectors });
}

async function saveAndRank(
  rawRows: Record<string, unknown>[],
  requester: Person,
  target: Person,
  topic: string | null,
) {
  "use step";
  const { findConnection, normalizeAutumnConnectorRows, personIdFromUrl } =
    await import("@/features/graph");
  const { DB_UTILS } = await import("@/features/research/db/dbUtils");

  const graph = normalizeAutumnConnectorRows(rawRows, { requester, target });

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
