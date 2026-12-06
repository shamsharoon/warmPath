import { findConnection } from "@/features/graph/find-connection";
import { loadGraphFromSupabase } from "@/features/graph/load-supabase";
import type {
  Edge,
  Graph,
  Observation,
  PersonId,
  RankedPath,
} from "@/features/graph/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { savedPhotoLinks } from "./linkedin-photos";
import type {
  Hop,
  PathResult,
  Person,
  PersonAbout,
  Route,
  Search,
} from "./graph";

// Supabase-backed sibling of `graph.ts`. Matches the same PathResult contract
// so the eve tool and future UI calls can switch by import path only.
// Async because every call loads the graph from Supabase.

// Every call takes `requesterUrl`: the signed-in user's main profile URL
// (src/features/auth/profile.ts). Routes start from them.

const SIGNAL_LABEL: Record<string, string> = {
  project_collaboration: "Shared project",
  work_overlap: "Shared employer",
  event_colocation: "Same event",
  public_recognition: "Public shout-out",
  social_signal: "Social interaction",
  public_discourse: "Public discussion",
  education_overlap: "Same school",
};

const SIGNAL_RANK: Record<string, number> = {
  project_collaboration: 3,
  work_overlap: 2,
  event_colocation: 2,
  public_recognition: 2,
  social_signal: 2,
  public_discourse: 2,
  education_overlap: 1,
};

function idOf(url: string): string {
  const slash = url.lastIndexOf("/");
  const tail = slash >= 0 ? url.slice(slash + 1) : url;
  return (tail || url).toLowerCase();
}

function titleFromId(id: string): string {
  return id
    .split(/[-_]/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
}

function personFor(profileUrl: string, graphPeople: Graph["people"]): Person {
  const id = idOf(profileUrl);
  const entry = graphPeople[profileUrl];
  const name = entry?.name ?? titleFromId(id);
  return { id, name, profileUrl };
}

function peopleIndex(graph: Graph): Record<string, Person> {
  const out: Record<string, Person> = {};
  for (const url of Object.keys(graph.people)) {
    const p = personFor(url, graph.people);
    out[p.id] = p;
  }
  return out;
}

function pickRepresentative(obs: Observation[]): Observation | null {
  const withEvidence = obs.filter((o) => o.summary);
  const pool = withEvidence.length ? withEvidence : obs;
  if (pool.length === 0) return null;
  return [...pool].sort((x, y) => {
    const rx = x.relationshipType ? (SIGNAL_RANK[x.relationshipType] ?? 0) : 0;
    const ry = y.relationshipType ? (SIGNAL_RANK[y.relationshipType] ?? 0) : 0;
    if (rx !== ry) return ry - rx;
    return (y.sourceUrl ? 1 : 0) - (x.sourceUrl ? 1 : 0);
  })[0];
}

function toUiHop(edge: Edge, from: PersonId, to: PersonId): Hop {
  const rep = pickRepresentative(edge.observations);
  const label = rep?.relationshipType
    ? (SIGNAL_LABEL[rep.relationshipType] ?? rep.relationshipType)
    : "Relationship";
  // Owner-confirmed ground truth presents as "known"; everything else is
  // Autumn research.
  const confirmed = edge.strength === 3 && edge.observations.some((o) => o.summary);
  const kind: Hop["kind"] = confirmed ? "known" : "researched";
  return {
    from: idOf(from),
    to: idOf(to),
    kind,
    label,
    strength: edge.strength,
    evidence: rep?.summary ?? null,
    context: null,
    date: edge.mostRecentDate,
    sourceUrl: rep?.sourceUrl ?? null,
  };
}

function toRoute(path: RankedPath): Route {
  const people = path.people.map((p) => idOf(p));
  const hops: Hop[] = path.hops.map((h) => toUiHop(h.edge, h.from, h.to));
  return {
    id: people.join(">"),
    people,
    hops,
    status: "route",
    weakest: path.weakestStrength,
  };
}

function edgesTouching(graph: Graph, url: PersonId): Edge[] {
  const out: Edge[] = [];
  for (const edge of graph.edges) {
    if (edge.a === url || edge.b === url) out.push(edge);
  }
  return out;
}

function resolveUrlByQuery(graph: Graph, query: string): PersonId | null {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return null;
  // A profile merged into someone else (same LinkedIn) finds that person.
  for (const [alias, kept] of Object.entries(graph.aliases ?? {})) {
    if (alias === wanted || idOf(alias) === wanted) return kept;
  }
  let partial: PersonId | null = null;
  for (const url of Object.keys(graph.people)) {
    if (url === wanted || idOf(url) === wanted) return url;
    const name = (graph.people[url].name ?? "").toLowerCase();
    if (name === wanted) return url;
    if (!partial && (name.includes(wanted) || idOf(url).includes(wanted))) {
      partial = url;
    }
  }
  return partial;
}

function contactsOf(graph: Graph, requester: PersonId): PathResult["contacts"] {
  const out: PathResult["contacts"] = [];
  for (const edge of edgesTouching(graph, requester)) {
    if (edge.strength <= 0 || edge.isLead) continue;
    const otherUrl = edge.a === requester ? edge.b : edge.a;
    const other = personFor(otherUrl, graph.people);
    const rep = pickRepresentative(edge.observations);
    const label = rep?.relationshipType
      ? (SIGNAL_LABEL[rep.relationshipType] ?? rep.relationshipType)
      : "Known";
    out.push({ person: other, label, strength: edge.strength });
  }
  out.sort(
    (a, b) =>
      b.strength - a.strength || a.person.name.localeCompare(b.person.name),
  );
  return out;
}

function leadsAround(graph: Graph, requester: PersonId, target: PersonId): Route[] {
  const results: Route[] = [];
  for (const edge of edgesTouching(graph, requester)) {
    if (!edge.isLead) continue;
    const otherUrl = edge.a === requester ? edge.b : edge.a;
    if (otherUrl !== target) continue;
    const hop = toUiHop(edge, requester, otherUrl);
    const people = [idOf(requester), idOf(otherUrl)];
    results.push({ id: people.join(">"), people, hops: [hop], status: "lead", weakest: 0 });
  }
  return results;
}

// The graph with LinkedIn names in place of GitHub usernames, plus the
// saved LinkedIn photo links (src/features/paths/linkedin-photos.ts).
async function loadGraph(requesterUrl: string) {
  const graph = await loadGraphFromSupabase(requesterUrl);
  const aliases = graph.aliases ?? {};
  const saved = await savedPhotoLinks([...Object.keys(graph.people), ...Object.keys(aliases)]);
  // A merged person's photo and LinkedIn name can sit on any of their rows:
  // their own first, then the merged ones.
  const extras: typeof saved = {};
  const ordered = Object.entries(saved).sort(([a], [b]) => Number(a in aliases) - Number(b in aliases));
  for (const [url, extra] of ordered) {
    const kept = aliases[url] ?? url;
    const current = extras[kept];
    extras[kept] = current
      ? {
          photoUrl: current.photoUrl ?? extra.photoUrl,
          linkedinUrl: current.linkedinUrl ?? extra.linkedinUrl,
          linkedinName: current.linkedinName ?? extra.linkedinName,
        }
      : extra;
  }
  for (const [url, extra] of Object.entries(extras)) {
    const entry = graph.people[url];
    if (entry && extra.linkedinName) entry.name = extra.linkedinName;
  }
  return { graph, extras };
}

export async function findPerson(
  query: string,
  requesterUrl: string,
): Promise<Person | null> {
  const { graph } = await loadGraph(requesterUrl);
  const url = resolveUrlByQuery(graph, query);
  return url ? personFor(url, graph.people) : null;
}

export async function tiesOf(
  personIdOrUrl: string,
  requesterUrl: string,
): Promise<Hop[]> {
  const { graph } = await loadGraph(requesterUrl);
  const url = resolveUrlByQuery(graph, personIdOrUrl);
  if (!url) return [];
  const hops: Hop[] = [];
  for (const edge of edgesTouching(graph, url)) {
    if (edge.strength <= 0 && !edge.isLead) continue;
    const otherUrl = edge.a === url ? edge.b : edge.a;
    hops.push(toUiHop(edge, url, otherUrl));
  }
  return hops;
}

type RoleRow = {
  profile_url: string;
  company: string | null;
  team: string | null;
  role: string | null;
  start_date: string | null;
  end_date: string | null;
};

type InterestRow = { profile_url: string; topic: string | null };

async function loadAbout(
  graph: Graph,
): Promise<Record<string, PersonAbout>> {
  const admin = createAdminClient();
  if (admin.err) return {};
  const supabase = admin.val;
  const [rolesRes, interestsRes] = await Promise.all([
    supabase
      .from("person_roles")
      .select("profile_url, company, team, role, start_date, end_date")
      .returns<RoleRow[]>(),
    supabase
      .from("person_interests")
      .select("profile_url, topic")
      .returns<InterestRow[]>(),
  ]);

  // Rows saved under a merged profile belong to the person it merged into.
  const keptOf = (url: string) => graph.aliases?.[url] ?? url;

  const rolesByPerson = new Map<string, RoleRow[]>();
  for (const row of rolesRes.data ?? []) {
    if (!row.profile_url) continue;
    const kept = keptOf(row.profile_url);
    (rolesByPerson.get(kept) ?? rolesByPerson.set(kept, []).get(kept)!).push(row);
  }

  const topicsByPerson = new Map<string, string[]>();
  for (const row of interestsRes.data ?? []) {
    if (!row.profile_url || !row.topic) continue;
    const kept = keptOf(row.profile_url);
    const list = topicsByPerson.get(kept) ?? [];
    if (!list.includes(row.topic)) list.push(row.topic);
    topicsByPerson.set(kept, list);
  }

  // School: scan education_overlap edges and pull a plausible institution
  // out of the evidence text ("Ontario Tech University: Computer Science").
  const schoolByPerson = new Map<string, string>();
  for (const edge of graph.edges) {
    for (const obs of edge.observations) {
      if (obs.relationshipType !== "education_overlap" || !obs.summary) continue;
      const school = obs.summary.split(/[:;,]/)[0]?.trim();
      if (!school) continue;
      if (!schoolByPerson.has(edge.a)) schoolByPerson.set(edge.a, school);
      if (!schoolByPerson.has(edge.b)) schoolByPerson.set(edge.b, school);
    }
  }

  function pickCurrent(roles: RoleRow[]): RoleRow | null {
    const current = roles.filter((r) => !r.end_date);
    const pool = current.length ? current : roles;
    if (pool.length === 0) return null;
    return [...pool].sort((a, b) => (b.start_date ?? "").localeCompare(a.start_date ?? ""))[0];
  }

  const out: Record<string, PersonAbout> = {};
  for (const profileUrl of Object.keys(graph.people)) {
    const roles = rolesByPerson.get(profileUrl) ?? [];
    const current = pickCurrent(roles);
    out[idOf(profileUrl)] = {
      currentCompany: current?.company ?? null,
      currentTeam: current?.team ?? null,
      currentRole: current?.role ?? null,
      school: schoolByPerson.get(profileUrl) ?? null,
      topics: (topicsByPerson.get(profileUrl) ?? []).slice(0, 4),
    };
  }
  return out;
}

function buildTiesIndex(graph: Graph): Record<string, Hop[]> {
  const out: Record<string, Hop[]> = {};
  for (const edge of graph.edges) {
    if (edge.strength <= 0 && !edge.isLead) continue;
    const aHop = toUiHop(edge, edge.a, edge.b);
    const bHop = toUiHop(edge, edge.b, edge.a);
    (out[idOf(edge.a)] ??= []).push(aHop);
    (out[idOf(edge.b)] ??= []).push(bHop);
  }
  return out;
}

export async function findPaths(
  search: Search,
  requesterUrl: string,
): Promise<PathResult> {
  const { graph, extras: saved } = await loadGraph(requesterUrl);
  const owner = personFor(requesterUrl, graph.people);
  const people = peopleIndex(graph);
  const notes: string[] = [];

  const targetUrl = search.targetId ? resolveUrlByQuery(graph, search.targetId) : null;
  if (search.targetId && !targetUrl) {
    notes.push(`No one matching "${search.targetId}" in the graph.`);
  }

  const excludedUrls = new Set<string>();
  for (const ex of search.excluded) {
    const resolved = resolveUrlByQuery(graph, ex);
    if (resolved) excludedUrls.add(resolved);
  }

  const filteredGraph: Graph = excludedUrls.size
    ? {
        ...graph,
        edges: graph.edges.filter(
          (e) => !excludedUrls.has(e.a) && !excludedUrls.has(e.b),
        ),
      }
    : graph;

  const [result, about] = await Promise.all([
    findConnection({
      graph: filteredGraph,
      targetId: targetUrl,
      query: search.topic ?? null,
    }),
    loadAbout(filteredGraph),
  ]);
  const photos: Record<string, string[]> = {};
  for (const [url, links] of Object.entries(saved)) {
    photos[idOf(url)] = [links.photoUrl, links.linkedinUrl].filter((link): link is string => Boolean(link));
  }

  const routes: Route[] = [];
  if (result.default) routes.push(toRoute(result.default));
  for (const alt of result.alternatives) routes.push(toRoute(alt));

  const leads = targetUrl ? leadsAround(filteredGraph, requesterUrl, targetUrl) : [];

  const closest =
    result.alternatives.find((p) => p.perspective === "closest_to_target") ?? null;
  const context =
    result.alternatives.find((p) => p.perspective === "best_shared_context") ?? null;

  if (targetUrl && !result.default) {
    notes.push("No route where every hop has strong enough evidence.");
  }
  if (result.researchGap) {
    const fromName =
      people[idOf(result.researchGap.from)]?.name ?? result.researchGap.from;
    const toName =
      people[idOf(result.researchGap.to)]?.name ?? result.researchGap.to;
    notes.push(`${result.researchGap.reason} (${fromName} → ${toName})`);
  }

  return {
    search: { ...search, networkId: search.networkId || "personal" },
    owner,
    contacts: contactsOf(filteredGraph, requesterUrl),
    target: targetUrl ? (people[idOf(targetUrl)] ?? null) : null,
    candidates: [],
    routes,
    leads,
    picks: {
      best: result.default ? toRoute(result.default).id : null,
      closest: closest ? toRoute(closest).id : null,
      context: context ? toRoute(context).id : null,
    },
    notes,
    people,
    ties: buildTiesIndex(filteredGraph),
    about,
    photos,
  };
}
