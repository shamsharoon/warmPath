import { defineTool } from "eve/tools";
import { z } from "zod";
import { usesMockData } from "../lib/data-mode";

// PROTOTYPE: searches the mock fixture graph. Vincent's graph tool replaces
// the body; the web UI reads `search` from the output to draw the routes.
export default defineTool({
  description:
    "Search the saved relationship graph for warm routes. Pass `target` for a named person, or `goal` to find people who fit a goal. Returns ranked routes with evidence for every hop, leads that still need verifying, and notes.",
  inputSchema: z.object({
    target: z.string().optional().describe("Name of the person to reach."),
    goal: z
      .enum(["vector_database_teammate", "running_creator"])
      .optional()
      .describe("Use instead of target when the user describes who they need."),
    topic: z
      .string()
      .optional()
      .describe("What the user wants to talk about, in a few words."),
    network: z
      .enum(["personal", "brand"])
      .default("personal")
      .describe("`brand` for a brand looking for creators."),
    exclude: z
      .array(z.string())
      .default([])
      .describe("First names of connectors the user does not want to ask."),
  }),
  async execute({ target, goal, topic, network, exclude }, ctx) {
    // The header's "Mock data" toggle: answer from the mock fixture only.
    const { findPaths, findPerson } = usesMockData(ctx)
      ? await import("@/features/paths/graph-mock")
      : await import("@/features/paths/graph-live");

    let targetId: string | undefined;
    if (target) {
      const found = await findPerson(target);
      if (!found) {
        throw new Error(`No one named "${target}" in the saved graph.`);
      }
      targetId = found.id;
    }
    if (!targetId && !goal) {
      throw new Error("Pass a target or a goal.");
    }

    const excluded: string[] = [];
    for (const name of exclude) {
      const found = await findPerson(name);
      if (found) {
        excluded.push(found.id);
      }
    }

    const result = await findPaths({
      networkId: network,
      targetId,
      goal,
      topic,
      excluded,
    });
    // The UI has the people lookup already; keep the model's copy small.
    const { contacts: _contacts, ...rest } = result;
    return rest;
  },
});
