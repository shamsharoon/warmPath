// Shared types for the graph + ranking module.
// Evidence from Autumn turns into Observations. Observations collapse into
// Edges with a 0-3 strength. Paths are sequences of Hops. Ranked paths are
// returned to Eve under a labeled perspective.

export type PersonId = string;

export type Person = {
  id: PersonId;
  name: string | null;
  profileUrl: string | null;
  // Their LinkedIn profile, when any of their rows knows it. Links and names
  // favour LinkedIn over GitHub.
  linkedinUrl?: string | null;
};

// Strength levels come from the brief:
// 3 = documented collaboration, 2 = specific team overlap,
// 1 = shared affiliation, 0 = missing or rejected.
export type EdgeStrength = 0 | 1 | 2 | 3;

export type RelationshipKind =
  | "documented_collaboration"
  | "team_overlap"
  | "shared_affiliation"
  | "none";

export type Observation = {
  pair: [PersonId, PersonId];
  // Dedup key: two citations to the same project count once. Resolved source
  // URL where possible, else a normalized summary.
  projectId: string | null;
  kind: RelationshipKind;
  relationshipType: string | null;
  summary: string | null;
  sourceUrl: string | null;
  unresolvedSourceIds: string[];
  date: string | null;
};

export type OwnerOverride = {
  personId: PersonId;
  relationship: "do_not_ask" | "confirmed_strong" | "confirmed_weak";
};

// How well the user says they know someone (src/features/graph/corrections.ts).
export type Closeness = "close" | "barely";

export type Edge = {
  a: PersonId;
  b: PersonId;
  strength: EdgeStrength;
  independentCollaborations: number;
  mostRecentDate: string | null;
  observations: Observation[];
  // True when every supporting observation has no resolved source URL.
  isLead: boolean;
  // Set on the user's own tie when they corrected it; strength follows it.
  correction?: Closeness;
};

export type Hop = {
  from: PersonId;
  to: PersonId;
  edge: Edge;
};

export type Path = {
  people: PersonId[];
  hops: Hop[];
  weakestStrength: EdgeStrength;
  independentCollaborations: number;
  mostRecentDate: string | null;
};

export type Perspective =
  | "default"
  | "closest_to_target"
  | "best_shared_context"
  | "direct";

export type RankedPath = Path & {
  perspective: Perspective;
  reason: string;
};

export type Graph = {
  requesterId: PersonId;
  people: Record<PersonId, Person>;
  // Profile URLs merged into another person (same LinkedIn), mapped to the
  // URL that stands for them in `people` and `edges`. See merge-people.ts.
  aliases?: Record<PersonId, PersonId>;
  edges: Edge[];
  overrides: OwnerOverride[];
};

export type ResearchGap = {
  from: PersonId;
  to: PersonId;
  reason: string;
};

export type FindConnectionInput = {
  graph: Graph;
  targetId: PersonId | null;
  query: string | null;
};

export type FindConnectionResult = {
  default: RankedPath | null;
  alternatives: RankedPath[];
  leads: Edge[];
  researchGap: ResearchGap | null;
  people: Record<PersonId, Person>;
};
