// Types only. The real data lives in Supabase and is read via graph-live.ts
// (server action: fetchPathResult, eve tool: find_warm_path).
// This module no longer loads the mock fixture; nothing here invents people.

export type Person = { id: string; name: string; profileUrl: string };

export type Hop = {
  from: string;
  to: string;
  // "known" is the owner's own relationship; "researched" came from Autumn.
  kind: "known" | "researched";
  label: string;
  strength: number; // 0 to 3
  evidence: string | null;
  context: string | null;
  date: string | null;
  sourceUrl: string | null;
};

export type Route = {
  id: string;
  people: string[];
  hops: Hop[];
  // A lead has a link too thin to recommend until someone verifies it.
  status: "route" | "lead";
  weakest: number;
};

export type Candidate = {
  person: Person;
  fitEvidence: string | null;
  sourceUrl: string | null;
  availability: string | null;
  bestRouteId: string | null;
};

export type Search = {
  networkId: string;
  targetId?: string;
  goal?: string;
  topic?: string;
  excluded: string[];
};

export type PersonAbout = {
  currentCompany: string | null;
  currentTeam: string | null;
  currentRole: string | null;
  school: string | null;
  topics: string[];
};

export type PathResult = {
  search: Search;
  owner: Person;
  contacts: { person: Person; label: string; strength: number }[];
  target: Person | null;
  candidates: Candidate[];
  routes: Route[];
  leads: Route[];
  picks: { best: string | null; closest: string | null; context: string | null };
  notes: string[];
  people: Record<string, Person>;
  // Precomputed by the loader so client components do not need another trip.
  ties?: Record<string, Hop[]>;
  // Per-person breakdown (roles + school + interests) keyed by short id.
  about?: Record<string, PersonAbout>;
};

export const GOALS: Record<string, string> = {};

// Only the personal network is live. Brand is a planned second lane that
// has no Supabase data yet, so it's omitted from the switcher until it does.
export const NETWORKS: { id: string; name: string }[] = [
  { id: "personal", name: "Your network" },
];

// Legacy stubs kept so existing components can still import them. They always
// return empty so no fixture people ever surface in the UI; use `result.ties`
// (populated by graph-live) for live data instead.
export function tiesOf(_personIdOrUrl: string): Hop[] {
  return [];
}

export function findPerson(_query: string): Person | null {
  return null;
}

export function findPaths(search: Search): PathResult {
  const owner: Person = { id: "you", name: "You", profileUrl: "" };
  return {
    search,
    owner,
    contacts: [],
    target: null,
    candidates: [],
    routes: [],
    leads: [],
    picks: { best: null, closest: null, context: null },
    notes: [],
    people: { [owner.id]: owner },
  };
}
