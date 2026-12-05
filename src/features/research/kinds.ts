import type { RelationshipKind } from "@/features/graph/types";

// Maps the finer relationship labels Autumn uses to the kind the ranker
// scores. Mirrored in supabase/migrations/*_relationship_kind.sql.
const KIND_FOR_TYPE: Record<string, RelationshipKind> = {
  documented_collaboration: "documented_collaboration",
  project_collaboration: "documented_collaboration",
  hackathon_teammates: "documented_collaboration",
  co_authors: "documented_collaboration",
  team_overlap: "team_overlap",
  work_overlap: "team_overlap",
  public_recognition: "team_overlap",
  coworkers: "team_overlap",
  shared_affiliation: "shared_affiliation",
  education_overlap: "shared_affiliation",
  event_colocation: "shared_affiliation",
  social_signal: "shared_affiliation",
  public_discourse: "shared_affiliation",
  classmates: "shared_affiliation",
  event_co_speakers: "shared_affiliation",
  public_interaction: "shared_affiliation",
  none: "none",
};

export function kindForType(type: string | null): RelationshipKind {
  if (type === null) {
    return "none";
  }
  return KIND_FOR_TYPE[type.trim().toLowerCase()] ?? "none";
}
