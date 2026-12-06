import { pickBestSharedContext } from "./jev";
import {
  collectLeads,
  findAllPaths,
  findResearchGap,
  pickBackup,
  pickClosestToTarget,
  pickDefault,
} from "./rank";
import type {
  FindConnectionInput,
  FindConnectionResult,
  RankedPath,
} from "./types";

// Top-level entry Eve calls. Runs graph search, then the baseline ranker,
// then optionally Jev for the shared-context view. The baseline is always
// preserved so a Jev outage does not change the default recommendation.
export async function findConnection(
  input: FindConnectionInput,
): Promise<FindConnectionResult> {
  const { graph, query } = input;
  // A merged-away profile URL still finds its person.
  const targetId = input.targetId ? (graph.aliases?.[input.targetId] ?? input.targetId) : null;

  if (!targetId) {
    return {
      default: null,
      alternatives: [],
      leads: collectLeads(graph),
      researchGap: null,
      people: graph.people,
    };
  }

  const paths = findAllPaths(graph, targetId);
  const def = pickDefault(paths);
  const alternatives: RankedPath[] = [];

  if (def) {
    const backup = pickBackup(paths, def);
    if (backup) alternatives.push(backup);

    const closest = pickClosestToTarget(paths, def);
    if (closest && !samePath(closest, def) && !hasAlternative(alternatives, closest)) {
      alternatives.push(closest);
    }

    if (query) {
      const eligible = paths.filter((p) => p.weakestStrength >= 2);
      const shared = await pickBestSharedContext(query, eligible, graph.people);
      if (shared && !samePathPeople(shared.path.people, def.people)) {
        alternatives.push({
          ...shared.path,
          perspective: "best_shared_context",
          reason: `Jev: ${shared.verdict.choice}. ${shared.verdict.reason}`,
        });
      }
    }
  }

  const researchGap = def ? null : findResearchGap(paths);

  return {
    default: def,
    alternatives: dedupePaths(alternatives),
    leads: collectLeads(graph),
    researchGap,
    people: graph.people,
  };
}

function samePathPeople(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

function samePath(a: RankedPath, b: RankedPath): boolean {
  return samePathPeople(a.people, b.people);
}

function hasAlternative(list: RankedPath[], p: RankedPath): boolean {
  return list.some((x) => samePath(x, p));
}

function dedupePaths(list: RankedPath[]): RankedPath[] {
  const seen = new Set<string>();
  const out: RankedPath[] = [];
  for (const p of list) {
    const key = p.people.join(">");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}
