import type { Search } from "@/features/paths/graph";
import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import { previewColumns, researching, researchWithProgress } from "../lib/autumn-run";
import { resolvePerson, resolvePersonWithProgress, type ResolvedPerson } from "../lib/resolve-person";
import { personInputSchema } from "../lib/schemas";
import { MOCK_ONLY, usesMockData } from "../lib/data-mode";
import { meOrSignedIn } from "../lib/me";

// Finds who can introduce the requester to the target. Ranks the saved
// relationships first (free, seconds). Only when that finds no route does it
// research with Autumn, save the results, and rank again. Runs as a
// background task: Autumn takes about a minute.

const FIRST_ROUTES = 2;
const ROUTE_MAX_MS = 90_000;
export default defineWorkflowTool({
  description:
    "Find the warmest route from the requester to a target person: a default recommendation, alternatives, and leads that need verifying, each with evidence. Checks saved relationships first (free). If none gives a route, researches with Autumn (under a minute or so, costs credits), returns as soon as two routes are found, and saves them. People can be given by name only.",
  inputSchema: z.object({
    requester: personInputSchema
      .optional()
      .describe("The user asking for the introduction. Leave out when they are signed in with a profile."),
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
    refresh: z
      .boolean()
      .default(false)
      .describe("Research with Autumn even if a saved route exists. Costs credits."),
  }),
  async *task(input, ctx) {
    "use workflow";
    if (usesMockData(ctx)) throw new Error(MOCK_ONLY);
    yield researching("Finding both people");
    // Both lookups at once. The requester is usually the signed-in user
    // (instant); the target may need an Autumn search, so stream that one.
    const requesterLookup = resolvePerson(meOrSignedIn(ctx, input.requester), ctx.abortSignal);
    // Awaited below; this only stops an early failure counting as unhandled.
    requesterLookup.catch(() => {});
    const target = yield* resolvePersonWithProgress(input.target, ctx.abortSignal);
    const requester = await requesterLookup;
    const topic = input.topic ?? null;
    const search: Search = {
      networkId: "personal",
      targetId: target.profileUrl,
      targetName: target.name ?? input.target.name,
      topic: input.topic,
      excluded: [],
    };

    if (!input.refresh) {
      const saved = await rankSaved(requester, target, topic);
      if (saved !== null && saved.default !== null) {
        return { requester, target, fromSaved: true, search, ...saved };
      }
    }

    const brief = await buildBrief(requester, target, input.maxConnectors);
    // Return at the first two routes (a default and one alternative)
    // instead of waiting on the rest: the last rows take as long as the
    // first ones.
    const run = yield* researchWithProgress(
      { start: brief, enough: Math.min(FIRST_ROUTES, input.maxConnectors), maxMs: ROUTE_MAX_MS },
      ctx.abortSignal,
      previewColumns("connector_name", "connector_profile_url"),
    );
    const rawRows = run.rows.map((row) => row.raw);
    const result = await saveAndRank(rawRows, requester, target, topic);
    return {
      requester,
      target,
      fromSaved: false,
      search,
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

// Null when the saved graph can't be read; the caller then researches.
async function rankSaved(
  requester: ResolvedPerson,
  target: ResolvedPerson,
  topic: string | null,
) {
  "use step";
  const { findConnection, personIdFromUrl } = await import("@/features/graph");
  const { loadGraphFromSupabase } = await import("@/features/graph/load-supabase");

  let graph;
  try {
    graph = await loadGraphFromSupabase(requester.profileUrl);
  } catch {
    return null;
  }
  return findConnection({
    graph,
    targetId: personIdFromUrl(target.profileUrl),
    query: topic,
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
  const { loadGraphFromSupabase } = await import("@/features/graph/load-supabase");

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

  // Rank everything saved, not only this run, so the new research joins
  // up with routes found before. Fall back to this run alone if the save
  // or the read failed.
  let rankGraph = graph;
  if (saved.ok) {
    try {
      rankGraph = await loadGraphFromSupabase(requester.profileUrl);
    } catch {
      // Keep this run's graph.
    }
  }

  const ranked = await findConnection({
    graph: rankGraph,
    targetId: personIdFromUrl(target.profileUrl),
    query: topic,
  });
  return { saved: savedSummary, ...ranked };
}
