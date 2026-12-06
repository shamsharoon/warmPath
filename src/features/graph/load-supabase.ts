import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { applyTieCorrections, loadTieCorrections } from "./corrections";
import { mergePeople } from "./merge-people";
import type {
  Edge,
  EdgeStrength,
  Graph,
  Observation,
  Person,
  PersonId,
  RelationshipKind,
} from "./types";

// Build a Graph from public.people + public.relationships, applying the
// locked strength rules from RANKING.md:
//   1. base strength = max per-signal strength over rows with evidence.
//   2. +1 if the pair has >= 3 distinct signal types (cap at 3).
//   3. any row confirmed = true  ⇒  pin to 3.
//   4. all rows have evidence IS NULL  ⇒  isLead = true, no strength.

const SIGNAL_BASE: Record<string, { kind: RelationshipKind; level: EdgeStrength }> = {
  // Core signals from the signals probe.
  project_collaboration: { kind: "documented_collaboration", level: 3 },
  work_overlap: { kind: "team_overlap", level: 2 },
  event_colocation: { kind: "team_overlap", level: 2 },
  public_recognition: { kind: "team_overlap", level: 2 },
  social_signal: { kind: "shared_affiliation", level: 2 },
  public_discourse: { kind: "shared_affiliation", level: 2 },
  education_overlap: { kind: "shared_affiliation", level: 1 },
  // Types the research_my_network tool writes. Aliases of the core signals.
  hackathon_teammates: { kind: "documented_collaboration", level: 3 },
  co_authors: { kind: "documented_collaboration", level: 3 },
  coworkers: { kind: "team_overlap", level: 2 },
  event_co_speakers: { kind: "team_overlap", level: 2 },
  public_interaction: { kind: "shared_affiliation", level: 2 },
  classmates: { kind: "shared_affiliation", level: 1 },
};

const COMPOUND_BONUS_THRESHOLD = 3;

type RelationshipRow = {
  from_profile_url: string;
  to_profile_url: string;
  type: string | null;
  date: string | null;
  evidence: string | null;
  source_url: string | null;
  confirmed: boolean;
};

export type PeopleRow = { profile_url: string; name: string | null; info: Record<string, unknown> | null };

// Supabase returns at most 1000 rows per request, so read the whole table
// a page at a time. Without this the graph silently loses people past 1000.
const PAGE_SIZE = 1000;

async function selectAll<Row>(
  supabase: SupabaseClient,
  table: string,
  columns: string,
  orderBy: string,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .order(orderBy)
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const page = (data ?? []) as Row[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

function canonicalPair(a: PersonId, b: PersonId): [PersonId, PersonId] {
  return a < b ? [a, b] : [b, a];
}

function newerDate(x: string | null, y: string | null): string | null {
  if (!x) return y;
  if (!y) return x;
  return x > y ? x : y;
}

function cap(n: number): EdgeStrength {
  if (n <= 0) return 0;
  if (n >= 3) return 3;
  return n as EdgeStrength;
}

function toObservation(row: RelationshipRow, pair: [PersonId, PersonId]): Observation {
  const base = row.type ? SIGNAL_BASE[row.type] : undefined;
  return {
    pair,
    projectId: row.source_url ?? null,
    kind: base?.kind ?? "none",
    relationshipType: row.type,
    summary: row.evidence,
    sourceUrl: row.source_url,
    unresolvedSourceIds: [],
    date: row.date,
  };
}

function buildEdges(rows: RelationshipRow[]): Edge[] {
  type Bucket = {
    pair: [PersonId, PersonId];
    rows: RelationshipRow[];
  };
  const buckets = new Map<string, Bucket>();
  for (const row of rows) {
    const [a, b] = canonicalPair(row.from_profile_url, row.to_profile_url);
    if (a === b) continue; // CHECK enforces this; defensive.
    const key = `${a}|${b}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { pair: [a, b], rows: [] };
      buckets.set(key, bucket);
    }
    bucket.rows.push(row);
  }

  const edges: Edge[] = [];
  for (const { pair, rows: bucketRows } of buckets.values()) {
    const [a, b] = pair;
    const observations = bucketRows.map((r) => toObservation(r, pair));

    const confirmed = bucketRows.some((r) => r.confirmed);
    const withEvidence = bucketRows.filter((r) => r.evidence != null);
    const isLead = !confirmed && withEvidence.length === 0;

    let strength: EdgeStrength = 0;
    if (confirmed) {
      strength = 3;
    } else if (withEvidence.length > 0) {
      let base = 0;
      const typesSeen = new Set<string>();
      for (const row of withEvidence) {
        if (!row.type) continue;
        const sig = SIGNAL_BASE[row.type];
        if (!sig) continue;
        if (sig.level > base) base = sig.level;
        typesSeen.add(row.type);
      }
      if (typesSeen.size >= COMPOUND_BONUS_THRESHOLD) base += 1;
      strength = cap(base);
    }

    const distinctSources = new Set<string>();
    for (const row of withEvidence) {
      if (row.source_url) distinctSources.add(row.source_url);
    }

    let mostRecent: string | null = null;
    for (const row of bucketRows) {
      mostRecent = newerDate(mostRecent, row.date);
    }

    edges.push({
      a,
      b,
      strength,
      independentCollaborations: distinctSources.size,
      mostRecentDate: mostRecent,
      observations,
      isLead,
    });
  }
  return edges;
}

export async function loadGraphFromSupabase(requesterProfileUrl: string): Promise<Graph> {
  const { graph } = await loadGraphWithRows(requesterProfileUrl);
  return graph;
}

// The graph plus the raw people rows it was built from, so callers that
// also need saved photos and LinkedIn names don't read the table twice.
// The user's tie corrections are applied.
export async function loadGraphWithRows(
  requesterProfileUrl: string,
): Promise<{ graph: Graph; rows: PeopleRow[] }> {
  const clientResult = createAdminClient();
  if (clientResult.err) throw clientResult.val;
  const supabase = clientResult.val;
  const requesterId = requesterProfileUrl.toLowerCase();

  const [rows, relationships, corrections] = await Promise.all([
    selectAll<PeopleRow>(supabase, "people", "profile_url, name, info", "profile_url"),
    selectAll<RelationshipRow>(
      supabase,
      "relationships",
      "id, from_profile_url, to_profile_url, type, date, evidence, source_url, confirmed",
      "id",
    ),
    loadTieCorrections(supabase, requesterId),
  ]);

  // One person per LinkedIn profile: their GitHub, LinkedIn and site rows
  // become one node, and their relationships move onto it.
  const relationshipCount = new Map<PersonId, number>();
  for (const rel of relationships) {
    for (const url of [rel.from_profile_url, rel.to_profile_url]) {
      relationshipCount.set(url, (relationshipCount.get(url) ?? 0) + 1);
    }
  }
  const canonical = mergePeople(rows, relationshipCount, requesterId);
  const canonicalOf = (url: PersonId) => canonical.get(url) ?? url;
  const aliases: Record<PersonId, PersonId> = {};
  for (const [url, kept] of canonical) {
    if (url !== kept) aliases[url] = kept;
  }

  // Names and links favour LinkedIn: a merged person's LinkedIn row names
  // them before their GitHub row does, and any row's LinkedIn becomes theirs.
  const isLinkedIn = (url: string) => /linkedin\.com\/in\//i.test(url);
  const linkedInOf = (row: PeopleRow): string | null => {
    if (isLinkedIn(row.profile_url)) return row.profile_url;
    const saved = row.info?.linkedin_url;
    return typeof saved === "string" && isLinkedIn(saved) ? saved : null;
  };
  const rank = (row: PeopleRow, id: PersonId) =>
    (isLinkedIn(row.profile_url) ? 2 : 0) + (row.profile_url === id ? 1 : 0);
  const people: Record<PersonId, Person> = {};
  const nameRank = new Map<PersonId, number>();
  for (const row of rows) {
    const id = canonicalOf(row.profile_url);
    people[id] ??= { id, name: null, profileUrl: id };
    const person = people[id];
    if (row.name && rank(row, id) >= (nameRank.get(id) ?? -1)) {
      person.name = row.name;
      nameRank.set(id, rank(row, id));
    }
    const linkedin = linkedInOf(row);
    if (linkedin && (!person.linkedinUrl || isLinkedIn(row.profile_url))) person.linkedinUrl = linkedin;
  }
  // The requester may not be in the people table yet; synthesise a row so
  // path search still works.
  if (!people[requesterId]) {
    people[requesterId] = { id: requesterId, name: null, profileUrl: requesterId };
  }

  const edges = buildEdges(
    relationships.map((rel) => ({
      ...rel,
      from_profile_url: canonicalOf(rel.from_profile_url),
      to_profile_url: canonicalOf(rel.to_profile_url),
    })),
  );

  const graph: Graph = { requesterId, people, aliases, edges, overrides: [] };
  applyTieCorrections(graph, corrections);
  return { graph, rows };
}
