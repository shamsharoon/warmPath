// Types, plus stubs. The real data lives in Supabase and is read via
// graph-live.ts (server action: fetchPathResult, eve tool: find_warm_path).
// With the header's "Mock data" toggle on, the functions below answer from
// the mock fixture instead (graph-mock.ts); with it off, nothing here invents
// people.

import type { CompanyQuery } from "./company";
import { isMockData } from "./data-mode";
import * as mock from "./graph-mock";

// linkedinUrl: their LinkedIn, when known. Shown in place of profileUrl.
export type Person = { id: string; name: string; profileUrl: string; linkedinUrl?: string };

export type Hop = {
  from: string;
  to: string;
  // "known" is the owner's own relationship; "researched" came from Autumn.
  kind: "known" | "researched";
  label: string;
  // Every kind of link on this tie, up to three, in the order employer,
  // school, shared project. Unset when the tie has none of those.
  labels?: string[];
  strength: number; // 0 to 3
  evidence: string | null;
  context: string | null;
  date: string | null;
  sourceUrl: string | null;
  // True when Autumn cited a source but Path could not resolve the URL. The
  // claim is still shown, but the UI marks it as unverified.
  hasUnresolvedSource?: boolean;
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
  targetName?: string;
  goal?: string;
  topic?: string;
  excluded: string[];
  // Routes to anyone who works or worked there. The target is then the
  // company itself, with id companyIdFor(company.name).
  company?: CompanyQuery;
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
  // Saved LinkedIn photo and profile per person, keyed by short id, best
  // first. Avatars try these before the person's own profile URL.
  photos?: Record<string, string[]>;
};

export function goals(): Record<string, string> {
  return isMockData() ? mock.GOALS : {};
}

// Only the personal network is live. Brand is a planned second lane that
// has no Supabase data yet, so it's omitted from the switcher until it does.
export function networks(): { id: string; name: string }[] {
  return isMockData() ? mock.NETWORKS : [{ id: "personal", name: "Your network" }];
}

// Legacy stubs kept so existing components can still import them. They always
// return empty so no fixture people ever surface in the UI; use `result.ties`
// (populated by graph-live) for live data instead.
export function tiesOf(personIdOrUrl: string): Hop[] {
  return isMockData() ? mock.tiesOf(personIdOrUrl) : [];
}

export function findPerson(query: string): Person | null {
  return isMockData() ? mock.findPerson(query) : null;
}

export function findPaths(search: Search): PathResult {
  if (isMockData()) return mock.findPaths(search);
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
