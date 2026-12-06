import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import type { AutumnRow } from "@/features/autumn/types";
import { researchWithProgress } from "../lib/autumn-run";
import { cellText } from "../lib/resolve-person";
import { MOCK_ONLY, usesMockData } from "../lib/data-mode";

// Turns a goal ("a hackathon teammate who knows vector databases") into
// candidate people, each with public evidence of fit. Saves them so a
// route search can use them next.

const COLUMNS = {
  name: { type: "str", description: "Full name." },
  profile_url: {
    type: "url",
    description: "Main public profile URL: GitHub, then LinkedIn, then personal site.",
  },
  current_role: { type: "str", description: "Current role and organization." },
  fit_evidence: {
    type: "str",
    description:
      "One or two sentences of concrete public evidence that this person fits the goal: a project, repo, paper, talk, or job. Name it.",
  },
  location: { type: "str", description: "City or region, if public." },
} as const;

const COLUMN_NAMES = Object.keys(COLUMNS);

export default defineWorkflowTool({
  description:
    "Find people who fit a goal the user describes, such as 'a hackathon teammate who knows vector databases' or 'an engineer at a YC startup in Toronto'. Each candidate comes with public evidence of fit and a source. Saves them. Takes several minutes and costs Autumn credits. Afterwards, use get_warm_lead to find a route to the candidate the user picks.",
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
      .default(5)
      .describe("How many candidates to look for."),
  }),
  async *task({ goal, near, maxPeople }, ctx) {
    "use workflow";
    if (usesMockData(ctx)) throw new Error(MOCK_ONLY);
    const lines = [`Find up to ${maxPeople} distinct people who fit this goal: ${goal}.`];
    if (near) {
      lines.push(`Prefer people in or connected to: ${near}.`);
    }
    lines.push(
      "Only include people with concrete public evidence of fit: a project, repo, paper, talk, or job that shows it. Cite the source for each. Do not rank them.",
    );
    const run = yield* researchWithProgress(
      {
        prompt: lines.join("\n"),
        schema: COLUMNS,
        schemaOrder: COLUMN_NAMES,
        targetCount: maxPeople,
      },
      ctx.abortSignal,
    );

    const saved = await saveCandidates(goal, run.rows);
    return { goal, creditsUsed: run.creditsUsed, ...saved };
  },
});

async function saveCandidates(goal: string, rows: AutumnRow[]) {
  "use step";
  const { DB_UTILS } = await import("@/features/research/db/dbUtils");

  const candidates = [];
  const saveErrors: string[] = [];
  for (const row of rows) {
    const profileUrl = cellText(row, "profile_url")?.trim().toLowerCase() ?? null;
    if (profileUrl === null) {
      continue;
    }
    const candidate = {
      name: cellText(row, "name"),
      profileUrl,
      currentRole: cellText(row, "current_role"),
      fitEvidence: cellText(row, "fit_evidence"),
      fitSource: row.sources.fit_evidence ?? null,
      location: cellText(row, "location"),
    };
    candidates.push(candidate);

    const saved = await DB_UTILS.savePersonInfo({
      profileUrl,
      name: candidate.name,
      info: {
        goal_fit: {
          goal,
          evidence: candidate.fitEvidence,
          source: candidate.fitSource,
          currentRole: candidate.currentRole,
          location: candidate.location,
        },
      },
    });
    if (saved.err) {
      saveErrors.push(saved.val.message);
    }
  }

  return { candidates, saveErrors };
}
