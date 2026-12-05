import fixture from "../../../fixtures/warm-path-sample.mock.json";
import { PLAZA } from "@/lib/flags";

// PROTOTYPE, Plaza flag only: Ali Shamsi joins the personal network so the
// Plaza can show a character built from a real headshot. Never shown with
// the flag off.
if (PLAZA) {
  const personal = fixture.networks.find((network) => network.id === "personal");
  if (personal && !personal.known_contacts.some((contact) => contact.name === "Ali Shamsi")) {
    personal.known_contacts.push({
      name: "Ali Shamsi",
      profile_url: "https://warmpath.example/people/ali",
      relationship: "project_collaborator",
      strength: "medium",
      confirmed_by_owner: true,
    });
  }
}

// PROTOTYPE. Path search and ranking over the mock fixture, so the UI and the
// eve tool have something real to call. Vincent's graph tool replaces this:
// keep `findPaths` and `PathResult` as the seam.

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
};

type Cell = { value: unknown; source_id?: string | null };
type Row = Record<string, unknown> & {
  _row_id: string;
  _sources?: Record<string, { url: string }>;
};

const STRENGTH: Record<string, number> = { strong: 3, medium: 2, weak: 1 };
const LINK_STRENGTH: Record<string, number> = {
  current_teammates: 3,
  shared_project: 2.5,
  campaign_collaboration: 2.5,
  former_teammates: 2,
  shared_employer: 0.5,
};
const LEAD_BELOW = 1;

export const GOALS: Record<string, string> = {
  vector_database_teammate: "Hackathon teammate who knows vector databases",
  running_creator: "Running creator for a campaign",
};

export const NETWORKS = fixture.networks.map((network) => ({
  id: network.id,
  name: network.owner.name,
}));

function idOf(url: string) {
  return url.slice(url.lastIndexOf("/") + 1);
}

function titleCase(text: string) {
  return text
    .split(/[_-]/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function sentenceCase(text: string) {
  const spaced = text.replaceAll("_", " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function text(row: Row, key: string): string | null {
  const cell = row[key] as Cell | undefined;
  return typeof cell?.value === "string" ? cell.value : null;
}

function source(row: Row, key: string): string | null {
  const cell = row[key] as Cell | undefined;
  const id = cell?.source_id;
  // Live Autumn output may omit the lookup, so a citation can be unresolved.
  return id ? (row._sources?.[id]?.url ?? null) : null;
}

const relationshipRows = fixture.autumn_relationships.output.rows as Row[];
const candidateRows = fixture.autumn_candidates.output.rows as Row[];

const NAMES: Record<string, string> = {
  "sam-designer": "Sam Rivera (designer)",
};
for (const network of fixture.networks) {
  NAMES[idOf(network.owner.profile_url)] = network.owner.name;
  for (const contact of network.known_contacts) {
    NAMES[idOf(contact.profile_url)] = contact.name;
  }
}
for (const row of candidateRows) {
  const url = text(row, "person_profile_url");
  const name = text(row, "name");
  if (url && name) {
    NAMES[idOf(url)] = name;
  }
}

function person(url: string): Person {
  const id = idOf(url);
  return { id, name: NAMES[id] ?? titleCase(id), profileUrl: url };
}

type Link = { hop: Hop; fromUrl: string; toUrl: string };

const links: Link[] = [];
const undocumented: { from: string; to: string }[] = [];
for (const row of relationshipRows) {
  const fromUrl = text(row, "connector_profile_url");
  const toUrl = text(row, "candidate_profile_url");
  if (!fromUrl || !toUrl) {
    continue;
  }
  const type = text(row, "relationship_type");
  if (!type) {
    undocumented.push({ from: idOf(fromUrl), to: idOf(toUrl) });
    continue;
  }
  links.push({
    fromUrl,
    toUrl,
    hop: {
      from: idOf(fromUrl),
      to: idOf(toUrl),
      kind: "researched",
      label: sentenceCase(type),
      strength: LINK_STRENGTH[type] ?? 1.5,
      evidence: text(row, "relationship_evidence"),
      context: text(row, "shared_context"),
      date: text(row, "relationship_date"),
      sourceUrl: source(row, "relationship_evidence"),
    },
  });
}

// Everyone this person has a documented link with, each hop pointing away
// from them. Lets the stage open up someone's own network.
export function tiesOf(personId: string): Hop[] {
  const ties: Hop[] = [];
  for (const { hop } of links) {
    if (hop.from === personId) {
      ties.push(hop);
    } else if (hop.to === personId) {
      ties.push({ ...hop, from: hop.to, to: hop.from });
    }
  }
  return ties;
}

export function findPerson(query: string): Person | null {
  const wanted = query.trim().toLowerCase();
  if (!wanted) {
    return null;
  }
  const urls = new Set<string>();
  for (const link of links) {
    urls.add(link.fromUrl);
    urls.add(link.toUrl);
  }
  let partial: Person | null = null;
  for (const url of urls) {
    const found = person(url);
    const name = found.name.toLowerCase();
    if (name === wanted || found.id === wanted) {
      return found;
    }
    // "Sam" should find Sam Rivera, never the look-alike designer.
    if (!partial && found.id !== "sam-designer" && name.includes(wanted)) {
      partial = found;
    }
  }
  return partial;
}

const GENERIC = new Set(["project", "about", "with", "work", "working"]);

function overlap(topic: string | undefined, context: string | null) {
  if (!topic || !context) {
    return 0;
  }
  const words = topic.toLowerCase().split(/\W+/);
  const haystack = context.toLowerCase();
  let count = 0;
  for (const word of words) {
    if (word.length > 3 && !GENERIC.has(word) && haystack.includes(word)) {
      count += 1;
    }
  }
  return count;
}

function routesTo(
  networkId: string,
  targetId: string,
  excluded: string[],
): Route[] {
  const network = fixture.networks.find((entry) => entry.id === networkId);
  if (!network) {
    return [];
  }
  const ownerId = idOf(network.owner.profile_url);
  const routes: Route[] = [];

  for (const contact of network.known_contacts) {
    const contactId = idOf(contact.profile_url);
    if (excluded.includes(contactId)) {
      continue;
    }
    const first: Hop = {
      from: ownerId,
      to: contactId,
      kind: "known",
      label: sentenceCase(contact.relationship),
      strength: STRENGTH[contact.strength] ?? 1,
      evidence: contact.confirmed_by_owner ? "Confirmed by you." : null,
      context: null,
      date: null,
      sourceUrl: null,
    };

    for (const link of links) {
      if (link.hop.from !== contactId) {
        continue;
      }
      const chains: Hop[][] = [];
      if (link.hop.to === targetId) {
        chains.push([first, link.hop]);
      }
      // One more intermediary, when both onward links have evidence.
      for (const onward of links) {
        if (onward.hop.from === link.hop.to && onward.hop.to === targetId) {
          chains.push([first, link.hop, onward.hop]);
        }
      }
      for (const hops of chains) {
        const people = [ownerId];
        let weakest = Infinity;
        for (const hop of hops) {
          people.push(hop.to);
          weakest = Math.min(weakest, hop.strength);
        }
        routes.push({
          id: people.join(">"),
          people,
          hops,
          status: weakest < LEAD_BELOW ? "lead" : "route",
          weakest,
        });
      }
    }
  }

  // Default order: strongest weakest-link, then fewer people, then the
  // owner's own tie to the first connector.
  routes.sort(
    (a, b) =>
      b.weakest - a.weakest ||
      a.people.length - b.people.length ||
      b.hops[0].strength - a.hops[0].strength,
  );
  return routes;
}

export function findPaths(search: Search): PathResult {
  const network =
    fixture.networks.find((entry) => entry.id === search.networkId) ??
    fixture.networks[0];
  const owner = person(network.owner.profile_url);
  const notes: string[] = [];

  const candidates: Candidate[] = [];
  if (search.goal) {
    for (const row of candidateRows) {
      const url = text(row, "person_profile_url");
      if (!url || text(row, "goal") !== search.goal) {
        continue;
      }
      const best = routesTo(network.id, idOf(url), search.excluded).find(
        (route) => route.status === "route",
      );
      candidates.push({
        person: person(url),
        fitEvidence: text(row, "fit_evidence"),
        sourceUrl: source(row, "fit_evidence"),
        availability: text(row, "availability"),
        bestRouteId: best?.id ?? null,
      });
    }
  }

  let targetId = search.targetId;
  if (!targetId) {
    targetId = candidates.find((entry) => entry.bestRouteId)?.person.id;
  }

  const all = targetId ? routesTo(network.id, targetId, search.excluded) : [];
  const routes = all.filter((route) => route.status === "route");
  const leads = all.filter((route) => route.status === "lead");

  let closest: Route | null = null;
  let context: Route | null = null;
  for (const route of routes) {
    const last = route.hops[route.hops.length - 1];
    if (!closest || last.strength > closest.hops.at(-1)!.strength) {
      closest = route;
    }
    const score = overlap(search.topic, last.context);
    if (score > 0 && (!context || score > overlap(search.topic, context.hops.at(-1)!.context))) {
      context = route;
    }
  }

  const people: Record<string, Person> = { [owner.id]: owner };
  const contacts: PathResult["contacts"] = [];
  for (const contact of network.known_contacts) {
    const found = person(contact.profile_url);
    people[found.id] = found;
    contacts.push({
      person: found,
      label: sentenceCase(contact.relationship),
      strength: STRENGTH[contact.strength] ?? 1,
    });
  }
  for (const link of links) {
    people[link.hop.from] ??= person(link.fromUrl);
    people[link.hop.to] ??= person(link.toUrl);
  }

  if (targetId) {
    for (const gap of undocumented) {
      if (gap.to === targetId && people[gap.from]) {
        notes.push(
          `No documented relationship between ${people[gap.from].name} and ${people[targetId]?.name ?? targetId}.`,
        );
      }
    }
    if (targetId === "sam") {
      notes.push(
        "Left out a different Sam Rivera, a designer linked to Marcus Bell. The profile URLs do not match.",
      );
    }
    if (routes.length === 0) {
      notes.push("No route where every link has evidence.");
    }
  }

  return {
    search: { ...search, networkId: network.id },
    owner,
    contacts,
    target: targetId ? (people[targetId] ?? null) : null,
    candidates,
    routes,
    leads,
    picks: {
      best: routes[0]?.id ?? null,
      closest: closest?.id ?? null,
      context: context?.id ?? null,
    },
    notes,
    people,
  };
}
