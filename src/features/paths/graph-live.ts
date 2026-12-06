import { findConnection } from "@/features/graph/find-connection";
import { loadGraphFromSupabase } from "@/features/graph/load-supabase";
import { findAllPaths, pickDefault } from "@/features/graph/rank";
import type {
  Edge,
  Graph,
  Observation,
  PersonId,
  RankedPath,
} from "@/features/graph/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { type CompanyQuery, cleanDomain, companyIdFor, companyMatcher } from "./company";
import { companyLogos } from "./company-logo";
import { companyScore } from "./company-rank";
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
  hackathon_teammates: "Hackathon teammates",
  classmates: "Classmates",
  coworkers: "Coworkers",
  event_co_speakers: "Spoke at the same event",
};

// What a relationship type reads as: its set label, else the type in words
// ("some_new_type" → "Some new type"), never the raw snake_case.
function signalLabel(type: string): string {
  const set = SIGNAL_LABEL[type];
  if (set) return set;
  const words = type.replace(/[_-]+/g, " ").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const SIGNAL_RANK: Record<string, number> = {
  project_collaboration: 3,
  work_overlap: 2,
  event_colocation: 2,
  public_recognition: 2,
  social_signal: 2,
  public_discourse: 2,
  education_overlap: 1,
  hackathon_teammates: 3,
  coworkers: 2,
  event_co_speakers: 2,
  classmates: 1,
};

function profileHandle(url: string): string {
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

// "linkedin.com/in/simon-gotera-8b3930" → "Simon Gotera": a better guess at
// a name than a GitHub username. Drops number-and-hex suffixes.
function nameFromLinkedIn(url: string | null | undefined): string | null {
  const handle = url?.match(/linkedin\.com\/in\/([^/?#]+)/i)?.[1];
  if (!handle) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(handle);
  } catch {
    return null;
  }
  const words = decoded
    .split(/[-_]/)
    .filter((word) => word && !/\d/.test(word));
  return words.length >= 2 ? titleFromId(words.join("-")) : null;
}

function personFor(profileUrl: string, graphPeople: Graph["people"]): Person {
  const id = profileUrl;
  const entry = graphPeople[profileUrl];
  const name = entry?.name ?? nameFromLinkedIn(entry?.linkedinUrl) ?? titleFromId(profileHandle(profileUrl));
  return entry?.linkedinUrl ? { id, name, profileUrl, linkedinUrl: entry.linkedinUrl } : { id, name, profileUrl };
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
  const confirmed = obs.filter((o) => o.confirmed);
  const sourced = obs.filter((o) => o.summary && o.sourceUrl);
  const withEvidence = obs.filter((o) => o.summary);
  const pool = confirmed.length ? confirmed : sourced.length ? sourced : withEvidence.length ? withEvidence : obs;
  if (pool.length === 0) return null;
  return [...pool].sort((x, y) => {
    const rx = x.relationshipType ? (SIGNAL_RANK[x.relationshipType] ?? 0) : 0;
    const ry = y.relationshipType ? (SIGNAL_RANK[y.relationshipType] ?? 0) : 0;
    if (rx !== ry) return ry - rx;
    return (y.sourceUrl ? 1 : 0) - (x.sourceUrl ? 1 : 0);
  })[0];
}

// The kinds of link "How you know them" lists, in this order.
const TIE_KINDS: [label: string, types: string[]][] = [
  ["Shared employer", ["work_overlap", "coworkers"]],
  ["Same school", ["education_overlap", "classmates"]],
  ["Shared project", ["project_collaboration", "hackathon_teammates"]],
];

function tieLabels(obs: Observation[]): string[] {
  const types = new Set(obs.map((o) => o.relationshipType));
  return TIE_KINDS.filter(([, kinds]) => kinds.some((kind) => types.has(kind))).map(([label]) => label);
}

function toUiHop(edge: Edge, from: PersonId, to: PersonId): Hop {
  const rep = pickRepresentative(edge.observations);
  const label = rep?.relationshipType
    ? signalLabel(rep.relationshipType)
    : "Relationship";
  // Owner-confirmed ground truth presents as "known"; everything else is
  // Autumn research.
  const confirmed = rep?.confirmed === true;
  const kind: Hop["kind"] = confirmed ? "known" : "researched";
  // A claim with no source URL is still shown, but marked unverified so the
  // UI never reads an unresolved citation as an established fact.
  const hasUnresolvedSource =
    !confirmed && rep !== null && rep.summary !== null && rep.sourceUrl === null;
  return {
    from,
    to,
    kind,
    label,
    labels: tieLabels(edge.observations),
    strength: edge.strength,
    evidence: rep?.summary ?? null,
    context: null,
    date: edge.mostRecentDate,
    sourceUrl: rep?.sourceUrl ?? null,
    hasUnresolvedSource,
  };
}

function toRoute(path: RankedPath): Route {
  const people = path.people;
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

// The person a name or URL means. Several people can share a name (a
// duplicate profile, a look-alike): the best-connected one wins, first
// anyone tied to the requester, then whoever has the most links. Exact name
// matches beat partial ones.
function resolveUrlByQuery(graph: Graph, query: string): PersonId | null {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return null;
  // A profile merged into someone else (same LinkedIn) finds that person.
  for (const [alias, kept] of Object.entries(graph.aliases ?? {})) {
    if (alias === wanted) return kept;
  }
  const exact: PersonId[] = [];
  const handles: PersonId[] = [];
  const partial: PersonId[] = [];
  const nameParts = (name: string) => name.normalize("NFKC").match(/[\p{L}\p{N}]+/gu) ?? [];
  const requestedNames = nameParts(wanted);
  for (const url of Object.keys(graph.people)) {
    // A full link is unambiguous.
    if (url === wanted) return url;
    const name = (graph.people[url].name ?? "").toLowerCase();
    const names = nameParts(name);
    if (name === wanted) exact.push(url);
    // A username ("vinceklw") only counts for someone with links: a stray
    // profile like github.com/boardy (Chris Board) must not answer for the
    // company Boardy.
    else if (profileHandle(url) === wanted) {
      if (edgesTouching(graph, url).some((edge) => edge.strength > 0 || edge.isLead)) handles.push(url);
    } else if (name.includes(wanted) || profileHandle(url).includes(wanted) || (
      requestedNames.length >= 2 && names.length >= 2 && requestedNames[0] === names[0] &&
      requestedNames.at(-1) === names.at(-1) && (requestedNames.length === 2 || names.length === 2)
    )) partial.push(url);
  }
  const pool = exact.length ? exact : handles.length ? handles : partial;
  if (pool.length <= 1) return pool[0] ?? null;
  const score = (url: PersonId) => {
    let tie = 0;
    let links = 0;
    for (const edge of edgesTouching(graph, url)) {
      if (edge.strength <= 0 && !edge.isLead) continue;
      links += 1;
      if (edge.a === graph.requesterId || edge.b === graph.requesterId) {
        tie = Math.max(tie, edge.strength);
      }
    }
    return tie * 1000 + links;
  };
  return [...pool].sort((a, b) => score(b) - score(a))[0];
}

// Current IDs are profile URLs. A previous Eve conversation may have stored
// a handle instead, so accept it when it still resolves unambiguously.
function urlForId(graph: Graph, id: string): PersonId | null {
  const wanted = id.trim().toLowerCase();
  if (Object.hasOwn(graph.people, wanted)) return wanted;
  const alias = graph.aliases?.[wanted];
  if (alias) return alias;
  const candidates = new Set(Object.keys(graph.people).filter((url) => profileHandle(url) === wanted));
  for (const [other, canonical] of Object.entries(graph.aliases ?? {})) {
    if (profileHandle(other) === wanted) candidates.add(canonical);
  }
  return candidates.size === 1 ? [...candidates][0] : null;
}

function contactsOf(graph: Graph, requester: PersonId): PathResult["contacts"] {
  const out: PathResult["contacts"] = [];
  for (const edge of edgesTouching(graph, requester)) {
    if (edge.strength <= 0 || edge.isLead) continue;
    const otherUrl = edge.a === requester ? edge.b : edge.a;
    const other = personFor(otherUrl, graph.people);
    const rep = pickRepresentative(edge.observations);
    const label = rep?.relationshipType
      ? signalLabel(rep.relationshipType)
      : "Known";
    out.push({ person: other, label, strength: edge.strength });
  }
  out.sort(
    (a, b) =>
      b.strength - a.strength || a.person.name.localeCompare(b.person.name),
  );
  return out;
}

// The people you know, best first: how well you know them (tie strength,
// and how many kinds of evidence back it), how many people they can reach
// that you can't, and the companies on their record (current roles count
// most; well-known tech companies most of all). Ties go by name.
function rankContacts(
  graph: Graph,
  requester: PersonId,
  rolesByPerson: Map<string, RoleRow[]>,
): PathResult["contacts"] {
  const contacts = contactsOf(graph, requester);
  const known = new Set([requester, ...contacts.map((contact) => contact.person.profileUrl)]);
  const scores = new Map<string, number>();
  for (const contact of contacts) {
    const url = contact.person.profileUrl;
    const tie = graph.edges.find(
      (edge) => (edge.a === requester && edge.b === url) || (edge.b === requester && edge.a === url),
    );
    const kinds = new Set(tie?.observations.map((obs) => obs.relationshipType).filter(Boolean)).size;
    const reach = new Set<string>();
    for (const edge of edgesTouching(graph, url)) {
      if (edge.strength < 2 || edge.isLead) continue;
      const other = edge.a === url ? edge.b : edge.a;
      if (!known.has(other)) reach.add(other);
    }
    let company = 0;
    for (const role of rolesByPerson.get(url) ?? []) {
      const score = companyScore(role.company) * (isCurrentRole(role) ? 1 : 0.75);
      company = Math.max(company, score);
    }
    // A contact with zero researched second-hop reach is a dead end for warm
    // introductions until we research their network — downrank hard so they
    // don't dominate the browse row ahead of real connectors.
    const reachBonus = reach.size === 0 ? -12 : Math.min(reach.size, 6);
    scores.set(
      url,
      contact.strength * 2 + Math.min(kinds, 3) + reachBonus + company * 1.5,
    );
  }
  return [...contacts].sort(
    (a, b) =>
      (scores.get(b.person.profileUrl) ?? 0) - (scores.get(a.person.profileUrl) ?? 0) ||
      a.person.name.localeCompare(b.person.name),
  );
}

function leadsAround(graph: Graph, requester: PersonId, target: PersonId): Route[] {
  const results: Route[] = [];
  for (const edge of edgesTouching(graph, requester)) {
    if (!edge.isLead) continue;
    const otherUrl = edge.a === requester ? edge.b : edge.a;
    if (otherUrl !== target) continue;
    const hop = toUiHop(edge, requester, otherUrl);
    const people = [requester, otherUrl];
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

// Short names the research writes for schools, spelled out.
const SCHOOL_NAMES: Record<string, string> = {
  otu: "Ontario Tech University",
  uoit: "Ontario Tech University",
  tmu: "Toronto Metropolitan University",
  uoft: "University of Toronto",
  uw: "University of Waterloo",
};

// The institution named in a line of evidence, or null: "University of X",
// "X University", "X College", "X Institute of Technology", or a known
// short name like "OTU".
function institutionIn(text: string): string | null {
  const name =
    /\bUniversity of(?: [A-Z][\w&.-]*)+/.exec(text)?.[0] ??
    /(?:[A-Z][\w&.-]* )+(?:University|College|Polytechnic)\b/.exec(text)?.[0] ??
    /(?:[A-Z][\w&.-]* )+Institute of Technology\b/.exec(text)?.[0];
  if (name) return name.replace(/^(?:Both|At|The) /, "").trim();
  for (const word of text.match(/\b[A-Za-z]{2,5}\b/g) ?? []) {
    const known = SCHOOL_NAMES[word.toLowerCase()];
    if (known && word === word.toUpperCase()) return known;
  }
  return null;
}

async function loadAbout(
  graph: Graph,
): Promise<{ about: Record<string, PersonAbout>; rolesByPerson: Map<string, RoleRow[]> }> {
  const admin = createAdminClient();
  if (admin.err) return { about: {}, rolesByPerson: new Map() };
  const supabase = admin.val;
  const [rolesRes, interestsRes, peopleRes] = await Promise.all([
    supabase
      .from("person_roles")
      .select("profile_url, company, team, role, start_date, end_date")
      .returns<RoleRow[]>(),
    supabase
      .from("person_interests")
      .select("profile_url, topic")
      .returns<InterestRow[]>(),
    supabase
      .from("people")
      .select("profile_url, info")
      .not("info->school", "is", null)
      .returns<{ profile_url: string; info: { school?: unknown } | null }[]>(),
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

  // School: the person's own, saved on their people row
  // (scripts/ingest-education-probe.mjs), else the institution most often
  // named on their education_overlap edges. Edge text is free-form ("Both
  // Ontario Tech University (OTU) students."), so match an institution name
  // in it rather than taking the text as is.
  const schoolByPerson = new Map<string, string>();
  for (const row of peopleRes.data ?? []) {
    const school = row.info?.school;
    if (typeof school === "string" && school.trim()) {
      const kept = keptOf(row.profile_url);
      if (!schoolByPerson.has(kept)) schoolByPerson.set(kept, school.trim());
    }
  }
  const schoolVotes = new Map<string, Map<string, number>>();
  for (const edge of graph.edges) {
    for (const obs of edge.observations) {
      if (obs.relationshipType !== "education_overlap" || !obs.summary) continue;
      const school = institutionIn(obs.summary);
      if (!school) continue;
      for (const url of [edge.a, edge.b]) {
        const votes = schoolVotes.get(url) ?? new Map<string, number>();
        votes.set(school, (votes.get(school) ?? 0) + 1);
        schoolVotes.set(url, votes);
      }
    }
  }
  for (const [url, votes] of schoolVotes) {
    if (schoolByPerson.has(url)) continue;
    const [top] = [...votes.entries()].sort((a, b) => b[1] - a[1]);
    if (top) schoolByPerson.set(url, top[0]);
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
    out[profileUrl] = {
      currentCompany: current?.company ?? null,
      currentTeam: current?.team ?? null,
      currentRole: current?.role ?? null,
      school: schoolByPerson.get(profileUrl) ?? null,
      topics: (topicsByPerson.get(profileUrl) ?? []).slice(0, 4),
    };
  }
  return { about: out, rolesByPerson };
}

function isCurrentRole(role: RoleRow): boolean {
  return !role.end_date || /present|current|now/i.test(role.end_date);
}

function roleText(role: RoleRow): string {
  const what = [role.role, role.team ? `on ${role.team}` : null, `at ${role.company}`]
    .filter(Boolean)
    .join(" ");
  const when = role.start_date ? ` (${role.start_date} to ${role.end_date ?? "now"})` : "";
  return `${what}${when}`;
}

type Employee = { current: boolean; evidence: string; sourceUrl: string | null; date: string | null };

// Everyone in the graph who works or worked at the company: from their saved
// roles first, then from "shared employer" evidence that names it.
function employeesOf(
  graph: Graph,
  company: CompanyQuery,
  rolesByPerson: Map<string, RoleRow[]>,
): Map<PersonId, Employee> {
  const matches = companyMatcher(company);
  const out = new Map<PersonId, Employee>();
  for (const url of Object.keys(graph.people)) {
    const roles = (rolesByPerson.get(url) ?? []).filter((role) => matches(role.company));
    if (roles.length === 0) continue;
    const role =
      roles.find(isCurrentRole) ??
      [...roles].sort((a, b) => (b.start_date ?? "").localeCompare(a.start_date ?? ""))[0];
    out.set(url, {
      current: isCurrentRole(role),
      evidence: roleText(role),
      sourceUrl: null,
      date: role.start_date,
    });
  }
  for (const edge of graph.edges) {
    for (const obs of edge.observations) {
      if (obs.relationshipType !== "work_overlap" || !matches(obs.summary)) continue;
      for (const url of [edge.a, edge.b]) {
        if (out.has(url) || !graph.people[url]) continue;
        out.set(url, { current: false, evidence: obs.summary!, sourceUrl: obs.sourceUrl, date: obs.date });
      }
    }
  }
  return out;
}

// Routes to a company: the best route to each person who works or worked
// there, plus one last step from them to the company. Routes reach the
// employee in at most two hops, so the whole route fits the stage's columns
// (you, who you know, who they know, the company).
function companyRoutes(
  graph: Graph,
  requester: PersonId,
  company: CompanyQuery,
  rolesByPerson: Map<string, RoleRow[]>,
) {
  const companyId = companyIdFor(company.name);
  const domain = cleanDomain(company.domain);
  const target: Person = {
    id: companyId,
    name: company.name,
    profileUrl: domain ? `https://${domain}` : "",
  };
  const employees = employeesOf(graph, company, rolesByPerson);
  const notes: string[] = [];

  const own = employees.get(requester);
  employees.delete(requester);
  const others = [...employees.keys()].map((url) => personFor(url, graph.people).name);
  if (own) {
    notes.push(`You ${own.current ? "work" : "worked"} there yourself: ${own.evidence}.`);
  }
  // You're already in: show that one tie, and leave routes through other
  // people until the user asks for them.
  if (own && !company.throughOthers) {
    const hop: Hop = {
      from: requester,
      to: companyId,
      kind: "known",
      label: `${own.current ? "Work" : "Worked"} at ${company.name}`,
      strength: 3,
      evidence: own.evidence,
      context: null,
      date: own.date,
      sourceUrl: own.sourceUrl,
    };
    const people = [requester, companyId];
    notes.push(
      others.length > 0
        ? `${others.length} other ${others.length === 1 ? "person" : "people"} in your graph also worked there. Routes through them are not shown: only if the user asks, call again with companyThroughOthers: true.`
        : "No one else in your graph has worked there.",
    );
    return {
      target,
      routes: [{ id: people.join(">"), people, hops: [hop], status: "route" as const, weakest: 3 }],
      companyTies: [{ ...hop, from: companyId, to: requester }],
      employeeTies: { [requester]: hop },
      notes,
    };
  }

  const routes: (Route & { current: boolean })[] = [];
  const companyTies: Hop[] = [];
  const employeeTies: Record<string, Hop> = {};
  const noRoute: string[] = [];
  for (const [url, employee] of employees) {
    const hop: Hop = {
      from: url,
      to: companyId,
      kind: "researched",
      label: `${employee.current ? "Works" : "Worked"} at ${company.name}`,
      strength: employee.current ? 3 : 2,
      evidence: employee.evidence,
      context: null,
      date: employee.date,
      sourceUrl: employee.sourceUrl,
    };
    employeeTies[url] = hop;
    companyTies.push({ ...hop, from: companyId, to: url });

    const best = pickDefault(findAllPaths(graph, url).filter((path) => path.hops.length <= 2));
    if (!best) {
      noRoute.push(personFor(url, graph.people).name);
      continue;
    }
    const base = toRoute(best);
    const people = [...base.people, companyId];
    routes.push({
      id: people.join(">"),
      people,
      hops: [...base.hops, hop],
      status: "route",
      weakest: Math.min(base.weakest, hop.strength),
      current: employee.current,
    });
  }

  routes.sort(
    (a, b) =>
      b.weakest - a.weakest ||
      Number(b.current) - Number(a.current) ||
      a.people.length - b.people.length ||
      a.id.localeCompare(b.id),
  );

  if (employees.size === 0) {
    notes.push(`No one in your saved graph has ${company.name} in their saved work history.`);
  } else {
    notes.push(`People in your graph who work or worked at ${company.name}: ${others.join(", ")}.`);
  }
  if (noRoute.length > 0) {
    notes.push(`No route with strong enough evidence to: ${noRoute.join(", ")}.`);
  }

  return {
    target,
    routes: routes.slice(0, 6).map((route): Route => ({
      id: route.id,
      people: route.people,
      hops: route.hops,
      status: route.status,
      weakest: route.weakest,
    })),
    companyTies,
    employeeTies,
    notes,
  };
}

function buildTiesIndex(graph: Graph): Record<string, Hop[]> {
  const out: Record<string, Hop[]> = {};
  for (const edge of graph.edges) {
    if (edge.strength <= 0 && !edge.isLead) continue;
    const aHop = toUiHop(edge, edge.a, edge.b);
    const bHop = toUiHop(edge, edge.b, edge.a);
    (out[edge.a] ??= []).push(aHop);
    (out[edge.b] ??= []).push(bHop);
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

  // A company search, unless someone has since picked a person instead.
  const company =
    search.company && (!search.targetId || search.targetId === companyIdFor(search.company.name))
      ? search.company
      : null;
  const targetUrl =
    search.targetId && !company
      ? (urlForId(graph, search.targetId) ?? resolveUrlByQuery(graph, search.targetId))
      : null;
  if (search.targetId && !company && !targetUrl) {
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

  const [result, { about, rolesByPerson }] = await Promise.all([
    findConnection({
      graph: filteredGraph,
      targetId: targetUrl,
      query: search.topic ?? null,
    }),
    loadAbout(filteredGraph),
  ]);
  const photos: Record<string, string[]> = {};
  for (const [url, links] of Object.entries(saved)) {
    photos[url] = [links.photoUrl, links.linkedinUrl].filter((link): link is string => Boolean(link));
  }

  if (company) {
    const found = companyRoutes(filteredGraph, requesterUrl, company, rolesByPerson);
    const logos = await companyLogos(company);
    const ties = buildTiesIndex(filteredGraph);
    ties[found.target.id] = found.companyTies;
    for (const [id, hop] of Object.entries(found.employeeTies)) (ties[id] ??= []).push(hop);
    if (logos.length > 0) photos[found.target.id] = logos;
    return {
      search: { ...search, networkId: search.networkId || "personal", targetId: found.target.id },
      owner,
      contacts: rankContacts(filteredGraph, requesterUrl, rolesByPerson),
      target: found.target,
      candidates: [],
      routes: found.routes,
      leads: [],
      picks: { best: found.routes[0]?.id ?? null, closest: null, context: null },
      notes: [...notes, ...found.notes],
      people: { ...people, [found.target.id]: found.target },
      ties,
      about,
      photos,
    };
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
      people[result.researchGap.from]?.name ?? result.researchGap.from;
    const toName =
      people[result.researchGap.to]?.name ?? result.researchGap.to;
    notes.push(`${result.researchGap.reason} (${fromName} → ${toName})`);
  }

  return {
    search: { ...search, networkId: search.networkId || "personal" },
    owner,
    contacts: rankContacts(filteredGraph, requesterUrl, rolesByPerson),
    target: targetUrl ? (people[targetUrl] ?? null) : null,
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
