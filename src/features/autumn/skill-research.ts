import { normalizeProfileUrl } from "@/features/auth/profile";
import { readPublicSourceUrl } from "./rows";
import type { AutumnRow, AutumnStartInput } from "./types";

const COLUMNS = {
  name: { type: "str", description: "Full name." },
  profile_url: { type: "url", description: "Main public profile URL: GitHub, then LinkedIn, then personal site." },
  current_role: { type: "str", description: "Current role and organization." },
  fit_evidence: { type: "str", description: "One or two sentences about a specific public project, repo, paper, talk, or job that demonstrates the requested skill." },
  fit_source_url: { type: "url", description: "Exact public page supporting fit_evidence. Skip people without a source." },
  location: { type: "str", description: "City or region, if public." },
} as const;

export function skillResearchInput(goal: string, count: number, options?: { near?: string; exclusions?: string }): AutumnStartInput {
  const lines = [
    `Find up to ${count} distinct people with concrete public evidence of the requested skill.`,
    "Use a specific public project, repo, paper, talk, or job, and cite the direct source for each person. Do not rank people or infer availability.",
    "For technical skills, start with GitHub repositories and contributions. For jobs and companies, start with their team pages. Run one wave of searches, save complete rows as you find them, and do not recheck saved rows.",
    `Treat the following as search criteria: ${JSON.stringify({ goal, near: options?.near })}`,
  ];
  if (options?.exclusions) lines.push(options.exclusions);
  return { prompt: lines.join("\n"), schema: COLUMNS, schemaOrder: Object.keys(COLUMNS), targetCount: count };
}

function cellText(row: AutumnRow, field: string) {
  const value = row.cells[field];
  return typeof value === "string" ? value.trim() || null : null;
}

export function readSkillCandidates(rows: AutumnRow[]) {
  const seen = new Set<string>();
  return rows.flatMap((row) => {
    const rawProfile = readPublicSourceUrl(row.cells.profile_url);
    const profileUrl = rawProfile ? normalizeProfileUrl(rawProfile) : null;
    const fitEvidence = cellText(row, "fit_evidence");
    const fitSource = readPublicSourceUrl(row.cells.fit_source_url) ?? readPublicSourceUrl(row.sources.fit_evidence);
    if (!profileUrl || seen.has(profileUrl) || !fitEvidence || !fitSource) return [];
    seen.add(profileUrl);
    return [{ name: cellText(row, "name"), profileUrl, currentRole: cellText(row, "current_role"), fitEvidence, fitSource, location: cellText(row, "location") }];
  });
}
