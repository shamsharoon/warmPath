import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import { skillResearchInput } from "@/features/autumn/skill-research";
import type { AutumnRow } from "@/features/autumn/types";
import { alreadyFound } from "../lib/already-found";
import { previewColumns, researchWithProgress } from "../lib/autumn-run";
import { MOCK_ONLY, usesMockData } from "../lib/data-mode";

// Turns a goal ("a hackathon teammate who knows vector databases") into
// candidate people, each with public evidence of fit. Saves them so a
// route search can use them next.

export default defineWorkflowTool({
  description:
    "Find people who fit a goal the user describes, such as 'a hackathon teammate who knows vector databases' or 'an engineer at a YC startup in Toronto'. Each candidate comes with public evidence of fit and a source. Saves them. Starts with 3 so results come back fast (under a minute, costs Autumn credits); if the user wants more, call again with moreFromTaskId set to the autumnTaskId from the last result: that search skips the people already found and returns only new ones. Afterwards, use get_warm_lead to find a route to the candidate the user picks.",
  inputSchema: z.object({
    goal: z.string().describe("Who the user is looking for, in their words."),
    near: z
      .string()
      .optional()
      .describe("Where, or what community, if the user said: a city, school, or event."),
    maxPeople: z
      .number()
      .int()
      .min(1)
      .max(10)
      .default(3)
      .describe("How many candidates to look for (or how many more, with moreFromTaskId)."),
    moreFromTaskId: z
      .string()
      .optional()
      .describe("The autumnTaskId of an earlier search for this goal, to find more people instead of starting over."),
  }),
  async *task({ goal, near, maxPeople, moreFromTaskId }, ctx) {
    "use workflow";
    if (usesMockData(ctx)) throw new Error(MOCK_ONLY);

    const exclusions = moreFromTaskId ? await alreadyFound(moreFromTaskId, "name", "profile_url") : undefined;
    const spec = { start: skillResearchInput(goal, maxPeople, { near, exclusions }) };
    const run = yield* researchWithProgress(
      spec,
      ctx.abortSignal,
      previewColumns("name", "current_role"),
    );

    const saved = await saveCandidates(goal, run.rows);
    return { goal, autumnTaskId: run.taskId, creditsUsed: run.creditsUsed, ...saved };
  },
});

async function saveCandidates(goal: string, rows: AutumnRow[]) {
  "use step";
  const { saveSkillCandidates } = await import("@/features/research/save-skill-candidates");
  return saveSkillCandidates(goal, rows);
}
