import type {
  Edge,
  EdgeStrength,
  Graph,
  Hop,
  Path,
  PersonId,
  RankedPath,
  ResearchGap,
} from "./types";

// Graph search + ranking per the handoff brief:
// - Paths up to 2 intermediaries (edge count 1..3).
// - Default: every hop strength >= 2; sort by weakest hop, then fewer hops,
//   then independent collaborations, then recency, then stable tiebreaker.
// - Closest-to-target: target-adjacent hop must be >= 2; prior hops >= 1.
// - Backups: different first connector; prefer independent onward projects.

const MAX_INTERMEDIARIES = 2;

type Adjacency = Map<PersonId, Edge[]>;

function buildAdjacency(graph: Graph): Adjacency {
  const adj: Adjacency = new Map();
  for (const edge of graph.edges) {
    if (edge.strength <= 0) continue;
    const forA = adj.get(edge.a) ?? [];
    forA.push(edge);
    adj.set(edge.a, forA);
    const forB = adj.get(edge.b) ?? [];
    forB.push(edge);
    adj.set(edge.b, forB);
  }
  return adj;
}

function otherEnd(edge: Edge, from: PersonId): PersonId {
  return edge.a === from ? edge.b : edge.a;
}

function makePath(people: PersonId[], hops: Hop[]): Path {
  let weakest: EdgeStrength = 3;
  let independent = 0;
  let mostRecent: string | null = null;
  for (const hop of hops) {
    if (hop.edge.strength < weakest) weakest = hop.edge.strength;
    independent += hop.edge.independentCollaborations;
    if (hop.edge.mostRecentDate) {
      if (!mostRecent || hop.edge.mostRecentDate > mostRecent) {
        mostRecent = hop.edge.mostRecentDate;
      }
    }
  }
  return { people, hops, weakestStrength: weakest, independentCollaborations: independent, mostRecentDate: mostRecent };
}

// A tie strong enough that nobody needs an intro across it. Routes that walk
// around one are dropped: "You → Ahmed → Vincent → Matthew" is pointless when
// you can ask Vincent yourself.
const SHORTCUT_MIN_STRENGTH = 2;

export function findAllPaths(graph: Graph, targetId: PersonId): Path[] {
  const adj = buildAdjacency(graph);
  const results: Path[] = [];
  const visited = new Set<PersonId>([graph.requesterId]);

  const shortcuts = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.strength < SHORTCUT_MIN_STRENGTH || edge.isLead) continue;
    shortcuts.add(`${edge.a}\n${edge.b}`);
    shortcuts.add(`${edge.b}\n${edge.a}`);
  }
  // True when `next` is strongly tied to someone earlier on the route than
  // `current`, so the route could skip ahead.
  const skipsAhead = (people: PersonId[], next: PersonId) =>
    people.slice(0, -1).some((earlier) => shortcuts.has(`${earlier}\n${next}`));

  function step(current: PersonId, people: PersonId[], hops: Hop[]) {
    if (hops.length > MAX_INTERMEDIARIES + 1) return;
    if (current === targetId && hops.length >= 1) {
      results.push(makePath(people, hops));
      return;
    }
    if (hops.length >= MAX_INTERMEDIARIES + 1) return;
    const neighbors = adj.get(current) ?? [];
    for (const edge of neighbors) {
      const next = otherEnd(edge, current);
      if (visited.has(next)) continue;
      if (skipsAhead(people, next)) continue;
      visited.add(next);
      step(
        next,
        [...people, next],
        [...hops, { from: current, to: next, edge }],
      );
      visited.delete(next);
    }
  }

  step(graph.requesterId, [graph.requesterId], []);
  return results;
}

function stableKey(path: Path): string {
  return path.people.join(">");
}

function compareDefault(a: Path, b: Path): number {
  if (b.weakestStrength !== a.weakestStrength) return b.weakestStrength - a.weakestStrength;
  if (a.hops.length !== b.hops.length) return a.hops.length - b.hops.length;
  if (b.independentCollaborations !== a.independentCollaborations) {
    return b.independentCollaborations - a.independentCollaborations;
  }
  const ar = a.mostRecentDate ?? "";
  const br = b.mostRecentDate ?? "";
  if (ar !== br) return ar < br ? 1 : -1;
  return stableKey(a).localeCompare(stableKey(b));
}

function compareClosestToTarget(a: Path, b: Path): number {
  const aLast = a.hops[a.hops.length - 1].edge.strength;
  const bLast = b.hops[b.hops.length - 1].edge.strength;
  if (bLast !== aLast) return bLast - aLast;
  return compareDefault(a, b);
}

export function eligibleAsDefault(path: Path): boolean {
  return path.weakestStrength >= 2;
}

export function eligibleAsClosestToTarget(path: Path): boolean {
  if (path.hops.length === 0) return false;
  // This view tolerates a thin early hop, but not one the user said they
  // barely know: they've told us they won't ask that person.
  for (const hop of path.hops) {
    if (hop.edge.correction === "barely") return false;
  }
  const last = path.hops[path.hops.length - 1].edge.strength;
  if (last < 2) return false;
  for (let i = 0; i < path.hops.length - 1; i += 1) {
    if (path.hops[i].edge.strength < 1) return false;
  }
  return true;
}

export function pickDefault(paths: Path[]): RankedPath | null {
  const eligible = paths.filter(eligibleAsDefault);
  if (eligible.length === 0) return null;
  const sorted = [...eligible].sort(compareDefault);
  const best = sorted[0];
  return {
    ...best,
    perspective: best.hops.length === 1 ? "direct" : "default",
    reason: reasonForDefault(best),
  };
}

export function pickClosestToTarget(
  paths: Path[],
  excludePath: Path | null,
): RankedPath | null {
  const eligible = paths.filter(
    (p) =>
      eligibleAsClosestToTarget(p) &&
      (!excludePath || stableKey(p) !== stableKey(excludePath)),
  );
  if (eligible.length === 0) return null;
  const sorted = [...eligible].sort(compareClosestToTarget);
  const best = sorted[0];
  return {
    ...best,
    perspective: "closest_to_target",
    reason: reasonForClosestToTarget(best),
  };
}

// Prefer a backup with a different first connector; then prefer one that
// does not share the strongest project with the default.
export function pickBackup(
  paths: Path[],
  def: RankedPath,
): RankedPath | null {
  const defaultFirst = def.people[1];
  const defaultProjects = new Set(
    def.hops.flatMap((h) =>
      h.edge.observations.map((o) => o.projectId).filter((x): x is string => !!x),
    ),
  );

  const candidates = paths
    .filter(eligibleAsDefault)
    .filter((p) => stableKey(p) !== stableKey(def))
    .filter((p) => p.people[1] !== defaultFirst);

  if (candidates.length === 0) return null;

  const withIndependence = candidates
    .map((p) => {
      const projects = new Set(
        p.hops.flatMap((h) =>
          h.edge.observations.map((o) => o.projectId).filter((x): x is string => !!x),
        ),
      );
      let independent = 0;
      for (const pid of projects) if (!defaultProjects.has(pid)) independent += 1;
      return { path: p, independent };
    })
    .sort((a, b) => {
      if (b.independent !== a.independent) return b.independent - a.independent;
      return compareDefault(a.path, b.path);
    });

  const picked = withIndependence[0].path;
  return {
    ...picked,
    perspective: "default",
    reason: reasonForBackup(picked),
  };
}

// If every candidate path has exactly one hop below strength 2 and that hop
// is the same in all top candidates, Eve can ask Autumn to dig into that pair.
export function findResearchGap(
  paths: Path[],
  minCandidateLimit = 3,
): ResearchGap | null {
  if (paths.some(eligibleAsDefault)) return null;
  const nearMisses = paths
    .map((p) => {
      const weak = p.hops.filter((h) => h.edge.strength < 2);
      return weak.length === 1 ? { path: p, weak: weak[0] } : null;
    })
    .filter((x): x is { path: Path; weak: Hop } => x !== null)
    .slice(0, minCandidateLimit);
  if (nearMisses.length === 0) return null;
  const { weak } = nearMisses[0];
  return {
    from: weak.from,
    to: weak.to,
    reason:
      "This hop has shared affiliation but no documented collaboration. Ask Autumn for project or team evidence.",
  };
}

export function collectLeads(graph: Graph): Edge[] {
  return graph.edges.filter((e) => e.isLead);
}

function strengthWord(level: EdgeStrength): string {
  if (level >= 3) return "a documented collaboration";
  if (level === 2) return "documented evidence";
  if (level === 1) return "shared affiliation only";
  return "no evidence";
}

function reasonForDefault(path: Path): string {
  if (path.hops.length === 1) {
    return "Direct link: you already know them. No connector needed.";
  }
  const parts: string[] = [];
  parts.push(
    `Every hop has ${strengthWord(path.weakestStrength)}; the route needs ${path.hops.length - 1} intermediary${path.hops.length - 1 === 1 ? "" : "s"}.`,
  );
  if (path.independentCollaborations > 1) {
    parts.push(
      `${path.independentCollaborations} independent collaborations back the route.`,
    );
  }
  if (path.mostRecentDate) {
    parts.push(`Most recent evidence: ${path.mostRecentDate}.`);
  }
  return parts.join(" ");
}

function reasonForClosestToTarget(path: Path): string {
  const last = path.hops[path.hops.length - 1];
  return `The hop into the target has ${strengthWord(last.edge.strength)}, even if an earlier hop is weaker.`;
}

function reasonForBackup(path: Path): string {
  return "Different first connector than the recommended route. Ask here if the first choice declines.";
}
