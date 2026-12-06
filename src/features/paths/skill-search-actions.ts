"use server";

import { createHash } from "node:crypto";
import { z } from "zod";
import { getMe } from "@/features/auth/me";
import { getAutumnClient } from "@/features/autumn/client";
import { skillResearchInput } from "@/features/autumn/skill-research";
import { createTaskGrant, readTaskGrant } from "@/features/autumn/task-grant";
import { saveSkillCandidates } from "@/features/research/save-skill-candidates";
import { canUseAiGateway, serverEnv } from "@/lib/server-env";

const goalSchema = z.string().trim().min(1).max(500);
const purpose = "skill-search";
const inputHash = (goal: string) => createHash("sha256").update(goal).digest("hex");

export async function startSkillSearch(goal: string): Promise<{ token: string } | { error: string }> {
  const query = goalSchema.safeParse(goal);
  if (!query.success) return { error: "Describe the skill in 500 characters or fewer." };
  const me = await getMe();
  if (!me?.requesterUrl) return { error: "Add a public profile to search for people." };
  const key = serverEnv.AUTUMN_API_KEY;
  const client = getAutumnClient();
  if (!key || client.err || canUseAiGateway()) return { error: "This research option is unavailable right now." };
  const started = await client.val.startTask(skillResearchInput(query.data, 3));
  if (started.err) return { error: started.val.message };
  return {
    token: createTaskGrant({ taskId: started.val.taskId, userId: me.userId, inputHash: inputHash(query.data) }, key, purpose),
  };
}

async function authorize(token: string) {
  const key = serverEnv.AUTUMN_API_KEY;
  const grant = key ? readTaskGrant(token, key, purpose) : null;
  if (!grant) return null;
  const me = await getMe();
  const client = getAutumnClient();
  return me?.userId === grant.userId && !client.err ? { grant, autumn: client.val } : null;
}

export async function checkSkillSearch(token: string, goal: string) {
  const query = goalSchema.safeParse(goal);
  const research = await authorize(token);
  if (!query.success || !research || research.grant.inputHash !== inputHash(query.data)) {
    return { state: "failed", error: "This search expired. Start a new search." } as const;
  }
  const { autumn, grant } = research;
  const status = await autumn.getState(grant.taskId);
  if (status.err) return { state: "retry", error: status.val.message } as const;
  if (status.val.state === "needs_input") {
    await autumn.stopTask(grant.taskId);
    return { state: "failed", error: "Try naming a specific skill, project, or community." } as const;
  }
  if (!status.val.done) return { state: "working", found: status.val.rows } as const;
  if (status.val.state !== "completed") return { state: "failed", error: "Public research ended before it could finish." } as const;
  const results = await autumn.getRows(grant.taskId, null);
  if (results.err) return { state: "retry", error: results.val.message } as const;
  const { candidates } = await saveSkillCandidates(query.data, results.val.rows);
  return { state: "done", output: { goal: query.data, candidates } } as const;
}

export async function stopSkillSearch(token: string) {
  const research = await authorize(token);
  if (!research) return { error: "This search expired." };
  const stopped = await research.autumn.stopTask(research.grant.taskId);
  return stopped.err ? { error: stopped.val.message } : {};
}
