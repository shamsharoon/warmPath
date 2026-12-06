import { readSkillCandidates } from "@/features/autumn/skill-research";
import type { AutumnRow } from "@/features/autumn/types";
import { DB_UTILS } from "./db/dbUtils";

export async function saveSkillCandidates(goal: string, rows: AutumnRow[]) {
  const candidates = readSkillCandidates(rows);
  const saveErrors: string[] = [];
  for (const candidate of candidates) {
    const saved = await DB_UTILS.savePersonInfo({
      profileUrl: candidate.profileUrl,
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
    if (saved.err) saveErrors.push(saved.val.message);
  }
  return { candidates, saveErrors };
}
