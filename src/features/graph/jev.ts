import { Err, Ok, type Result } from "ts-results";
import { generateObject } from "ai";
import { z } from "zod";

import { MODEL } from "@/features/ai/model";

import type { Path, Person, PersonId } from "./types";

// "Jev" is a shared-context judge. It rules whether the evidence on a path
// gives the connector a concrete reason to introduce these people. The
// baseline ranker already decided every candidate is graph-eligible; Jev
// only reorders them for the best-shared-context view. On any failure we
// return the baseline unchanged.

export type JevChoice =
  | "directly_relevant"
  | "adjacent"
  | "unrelated"
  | "insufficient_evidence";

const choiceSchema = z.object({
  choice: z.enum([
    "directly_relevant",
    "adjacent",
    "unrelated",
    "insufficient_evidence",
  ]),
  reason: z.string().max(400),
});

export type JevVerdict = z.infer<typeof choiceSchema>;

export type JudgeInput = {
  query: string;
  path: Path;
  people: Record<PersonId, Person>;
};

const CHOICE_SCORE: Record<JevChoice, number> = {
  directly_relevant: 3,
  adjacent: 2,
  insufficient_evidence: 1,
  unrelated: 0,
};

export async function judgePathRelevance(
  input: JudgeInput,
): Promise<Result<JevVerdict, Error>> {
  try {
    const excerpts = pathExcerpts(input);
    if (excerpts.length === 0) {
      return Ok({
        choice: "insufficient_evidence",
        reason: "No sourced evidence to judge.",
      });
    }
    const result = await generateObject({
      model: MODEL,
      schema: choiceSchema,
      prompt: buildPrompt(input.query, excerpts),
    });
    return Ok(result.object);
  } catch (cause) {
    return Err(
      cause instanceof Error ? cause : new Error("Jev call failed.", { cause }),
    );
  }
}

export async function pickBestSharedContext(
  query: string,
  paths: Path[],
  people: Record<PersonId, Person>,
): Promise<{ path: Path; verdict: JevVerdict } | null> {
  if (paths.length === 0) return null;

  const judged = await Promise.all(
    paths.map(async (path) => {
      const verdict = await judgePathRelevance({ query, path, people });
      return { path, verdict };
    }),
  );

  const scored: { path: Path; verdict: JevVerdict; score: number }[] = [];
  for (const j of judged) {
    if (!j.verdict.ok) continue;
    const verdict = j.verdict.val;
    scored.push({ path: j.path, verdict, score: CHOICE_SCORE[verdict.choice] });
  }
  if (scored.length === 0) return null;

  scored.sort((a, b) => b.score - a.score);
  const top = scored[0];
  if (top.score <= 1) return null;
  return { path: top.path, verdict: top.verdict };
}

function pathExcerpts(input: JudgeInput): string[] {
  const lines: string[] = [];
  for (const hop of input.path.hops) {
    const fromName = input.people[hop.from]?.name ?? hop.from;
    const toName = input.people[hop.to]?.name ?? hop.to;
    for (const obs of hop.edge.observations) {
      if (!obs.summary) continue;
      const src = obs.sourceUrl ? ` (source: ${obs.sourceUrl})` : "";
      lines.push(`${fromName} <-> ${toName}: ${obs.summary}${src}`);
    }
  }
  return lines;
}

function buildPrompt(query: string, excerpts: string[]): string {
  return [
    "You are judging whether a documented relationship gives a connector a concrete reason to introduce two people for the user's request.",
    "",
    `Request: ${query}`,
    "",
    "Evidence excerpts:",
    ...excerpts.map((e, i) => `${i + 1}. ${e}`),
    "",
    "Choose one:",
    "- directly_relevant: the evidence is specifically about the request topic",
    "- adjacent: related area but not the specific topic",
    "- unrelated: different domain",
    "- insufficient_evidence: cannot tell from what is shown",
    "",
    "Return the choice and a one-sentence reason.",
  ].join("\n");
}
