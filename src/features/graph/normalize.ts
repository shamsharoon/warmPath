import { profileKey } from "@/features/graph/merge-people";
import { readPublicSourceUrl } from "@/features/autumn/rows";
import { z } from "zod";

import type {
  EdgeStrength,
  Graph,
  Observation,
  OwnerOverride,
  Person,
  PersonId,
  RelationshipKind,
} from "./types";

// Two inputs feed the graph:
// - synthetic fixture: pair-wise relationship rows + known_contacts
// - flat Autumn connector rows: one row per candidate connector
// Both lower-case profile URLs to the same PersonId namespace.

export type SyntheticFixture = z.infer<typeof syntheticFixtureSchema>;
export type AutumnConnectorRow = z.infer<typeof connectorRowSchema>;

const cellSchema = z.looseObject({
  value: z.unknown(),
  source_id: z.string().nullish(),
  source_ids: z.array(z.string()).nullish(),
});

const sourceEntrySchema = z.union([
  z.string(),
  z.looseObject({ url: z.string() }),
]);

const rowSchema = z.looseObject({
  _row_id: z.union([z.string(), z.number()]).nullish(),
  _sources: z.record(z.string(), sourceEntrySchema).nullish(),
});

const relationshipRowSchema = rowSchema.extend({
  connector_profile_url: cellSchema,
  candidate_profile_url: cellSchema,
  relationship_type: cellSchema.nullish(),
  relationship_date: cellSchema.nullish(),
  relationship_evidence: cellSchema.nullish(),
  shared_context: cellSchema.nullish(),
});

const knownContactSchema = z.looseObject({
  name: z.string(),
  profile_url: z.string(),
  relationship: z.string(),
  strength: z.enum(["strong", "medium", "weak"]).optional(),
  confirmed_by_owner: z.boolean().optional(),
});

const networkSchema = z.looseObject({
  id: z.string(),
  owner: z.looseObject({ name: z.string(), profile_url: z.string() }),
  known_contacts: z.array(knownContactSchema).default([]),
});

export const syntheticFixtureSchema = z.looseObject({
  networks: z.array(networkSchema),
  autumn_relationships: z
    .looseObject({
      output: z.looseObject({ rows: z.array(relationshipRowSchema) }),
    })
    .nullish(),
});

// Signal columns from the expanded brief. Each maps to a RelationshipKind.
// Legacy single-summary columns (`requester_to_connector_evidence`,
// `connector_to_target_evidence`) still accepted for older fixtures.
// Kinds here must match the strength tiers in load-supabase.ts SIGNAL_BASE.
const SIGNAL_KINDS: Record<string, RelationshipKind> = {
  project_collaboration: "documented_collaboration",
  work_overlap: "team_overlap",
  event_colocation: "team_overlap",
  public_recognition: "team_overlap",
  social_signal: "team_overlap",
  public_discourse: "team_overlap",
  education_overlap: "shared_affiliation",
};
const SIGNAL_KEYS = Object.keys(SIGNAL_KINDS);

const connectorRowSchema = rowSchema.extend({
  connector_name: cellSchema.nullish(),
  connector_profile_url: cellSchema,
  target_profile_url: cellSchema,
  route_type: cellSchema.nullish(),
  requester_to_connector_evidence: cellSchema.nullish(),
  connector_to_target_evidence: cellSchema.nullish(),
  relationship_date: cellSchema.nullish(),
}).catchall(cellSchema.nullish());

type Cell = z.infer<typeof cellSchema>;
type Row = z.infer<typeof rowSchema>;

type ReadCell = {
  value: string | null;
  sourceUrl: string | null;
  unresolvedIds: string[];
};

function readCellValue(cell: Cell | null | undefined, row: Row): ReadCell {
  if (!cell) return { value: null, sourceUrl: null, unresolvedIds: [] };
  const raw = cell.value;
  const value =
    raw === null || raw === undefined
      ? null
      : typeof raw === "string"
        ? raw
        : typeof raw === "number" || typeof raw === "boolean"
          ? String(raw)
          : null;

  const sources = row._sources ?? {};
  const ids: string[] = [];
  if (cell.source_id) ids.push(cell.source_id);
  for (const id of cell.source_ids ?? []) ids.push(id);

  let sourceUrl: string | null = null;
  const unresolvedIds: string[] = [];
  for (const id of ids) {
    const entry = sources[id];
    if (entry === undefined) {
      unresolvedIds.push(id);
      continue;
    }
    const url = typeof entry === "string" ? entry : entry.url;
    if (sourceUrl === null) sourceUrl = url;
  }
  return { value, sourceUrl, unresolvedIds };
}

export function personIdFromUrl(url: string | null | undefined): PersonId | null {
  if (!url) return null;
  return url.trim().toLowerCase();
}

export function strengthToKind(
  strength: "strong" | "medium" | "weak" | undefined,
): { kind: RelationshipKind; level: EdgeStrength } {
  switch (strength) {
    case "strong":
      return { kind: "documented_collaboration", level: 3 };
    case "medium":
      return { kind: "team_overlap", level: 2 };
    case "weak":
      return { kind: "shared_affiliation", level: 1 };
    default:
      return { kind: "none", level: 0 };
  }
}

export function relationshipTypeToKind(
  type: string | null | undefined,
): { kind: RelationshipKind; level: EdgeStrength } {
  if (!type) return { kind: "none", level: 0 };
  const t = type.toLowerCase();
  if (
    t.includes("shared_project") ||
    t.includes("co_authored") ||
    t.includes("co-authored") ||
    t.includes("campaign_collaboration") ||
    t.includes("co_contributor") ||
    t.includes("co-contributor")
  ) {
    return { kind: "documented_collaboration", level: 3 };
  }
  if (
    t.includes("teammate") ||
    t.includes("teammates") ||
    t.includes("project_collaborator")
  ) {
    return { kind: "team_overlap", level: 2 };
  }
  if (
    t.includes("shared_employer") ||
    t.includes("shared_affiliation") ||
    t.includes("same_school") ||
    t.includes("same_club") ||
    t.includes("shared_school") ||
    t.includes("shared_club") ||
    t.includes("alumni")
  ) {
    return { kind: "shared_affiliation", level: 1 };
  }
  return { kind: "none", level: 0 };
}

function evidenceTextToKind(
  summary: string | null,
): { kind: RelationshipKind; level: EdgeStrength } {
  if (!summary) return { kind: "none", level: 0 };
  const s = summary.toLowerCase();
  if (s.includes("n/a") || s.startsWith("no ") || s === "none") {
    return { kind: "none", level: 0 };
  }
  if (
    s.includes("co-contributor") ||
    s.includes("co-author") ||
    s.includes("co-produced") ||
    s.includes("co-founded") ||
    s.includes("repo") ||
    s.includes("project") ||
    s.includes("credited") ||
    s.includes("campaign")
  ) {
    return { kind: "documented_collaboration", level: 3 };
  }
  if (s.includes("teammate") || s.includes("team page")) {
    return { kind: "team_overlap", level: 2 };
  }
  if (s.includes("same employer") || s.includes("same company") || s.includes("alumni")) {
    return { kind: "shared_affiliation", level: 1 };
  }
  return { kind: "documented_collaboration", level: 3 };
}

function sortedPair(a: PersonId, b: PersonId): [PersonId, PersonId] {
  return a < b ? [a, b] : [b, a];
}

export type SyntheticNormalizeOptions = {
  networkId: string;
  ownerOverride?: { profileUrl: string; relationship: OwnerOverride["relationship"] };
};

export function normalizeSyntheticFixture(
  fixtureInput: unknown,
  options: SyntheticNormalizeOptions,
): Graph {
  const fixture = syntheticFixtureSchema.parse(fixtureInput);
  const network = fixture.networks.find((n) => n.id === options.networkId);
  if (!network) {
    throw new Error(`Unknown network: ${options.networkId}`);
  }

  const people: Record<PersonId, Person> = {};
  const observations: Observation[] = [];

  const ownerId = personIdFromUrl(network.owner.profile_url);
  if (!ownerId) throw new Error("Owner has no profile URL");
  people[ownerId] = {
    id: ownerId,
    name: network.owner.name,
    profileUrl: network.owner.profile_url,
  };

  for (const contact of network.known_contacts) {
    const contactId = personIdFromUrl(contact.profile_url);
    if (!contactId) continue;
    people[contactId] = {
      id: contactId,
      name: contact.name,
      profileUrl: contact.profile_url,
    };
    const { kind } = strengthToKind(contact.strength);
    observations.push({
      pair: sortedPair(ownerId, contactId),
      projectId: `owner:${ownerId}:${contactId}`,
      kind,
      relationshipType: contact.relationship,
      summary: `Owner-confirmed ${contact.relationship.replace(/_/g, " ")}.`,
      sourceUrl: network.owner.profile_url,
      unresolvedSourceIds: [],
      date: null,
    });
  }

  const relRows = fixture.autumn_relationships?.output.rows ?? [];
  for (const row of relRows) {
    const connector = readCellValue(row.connector_profile_url, row);
    const candidate = readCellValue(row.candidate_profile_url, row);
    const connectorId = personIdFromUrl(connector.value);
    const candidateId = personIdFromUrl(candidate.value);
    if (!connectorId || !candidateId) continue;

    people[connectorId] ??= {
      id: connectorId,
      name: null,
      profileUrl: connector.value,
    };
    people[candidateId] ??= {
      id: candidateId,
      name: null,
      profileUrl: candidate.value,
    };

    const typeCell = readCellValue(row.relationship_type, row);
    const evidenceCell = readCellValue(row.relationship_evidence, row);
    const dateCell = readCellValue(row.relationship_date, row);
    const contextCell = readCellValue(row.shared_context, row);

    const { kind } = relationshipTypeToKind(typeCell.value);
    const projectId = evidenceCell.sourceUrl ?? contextCell.value ?? null;

    observations.push({
      pair: sortedPair(connectorId, candidateId),
      projectId,
      kind,
      relationshipType: typeCell.value,
      summary: evidenceCell.value,
      sourceUrl: evidenceCell.sourceUrl ?? contextCell.sourceUrl,
      unresolvedSourceIds: [
        ...typeCell.unresolvedIds,
        ...evidenceCell.unresolvedIds,
        ...contextCell.unresolvedIds,
      ],
      date: dateCell.value,
    });
  }

  const overrides: OwnerOverride[] = [];
  if (options.ownerOverride) {
    const id = personIdFromUrl(options.ownerOverride.profileUrl);
    if (id) {
      overrides.push({ personId: id, relationship: options.ownerOverride.relationship });
    }
  }

  const edges = buildEdges(observations, overrides);
  return { requesterId: ownerId, people, edges, overrides };
}

export type AutumnConnectorNormalizeOptions = {
  requester: { profileUrl: string; name?: string };
  target: { profileUrl: string; name?: string };
};

export function normalizeAutumnConnectorRows(
  rawRows: unknown,
  options: AutumnConnectorNormalizeOptions,
): Graph {
  const rows = z.array(connectorRowSchema).parse(rawRows);
  const requesterId = personIdFromUrl(options.requester.profileUrl);
  const targetId = personIdFromUrl(options.target.profileUrl);
  if (!requesterId || !targetId) {
    throw new Error("Requester and target profile URLs are required");
  }

  const people: Record<PersonId, Person> = {
    [requesterId]: {
      id: requesterId,
      name: options.requester.name ?? null,
      profileUrl: options.requester.profileUrl,
    },
    [targetId]: {
      id: targetId,
      name: options.target.name ?? null,
      profileUrl: options.target.profileUrl,
    },
  };
  const observations: Observation[] = [];

  for (const row of rows) {
    const connectorUrl = readCellValue(row.connector_profile_url, row);
    const targetUrlCell = readCellValue(row.target_profile_url, row);
    const nameCell = readCellValue(row.connector_name, row);
    const routeType = readCellValue(row.route_type, row);
    const r2c = readCellValue(row.requester_to_connector_evidence, row);
    const c2t = readCellValue(row.connector_to_target_evidence, row);
    const date = readCellValue(row.relationship_date, row);

    const reportedTarget = personIdFromUrl(targetUrlCell.value);
    if (reportedTarget && profileKey(reportedTarget) !== profileKey(targetId)) continue;
    const rowTargetId = targetId;
    const connectorId = personIdFromUrl(connectorUrl.value);

    if (routeType.value === "direct") {
      if (!connectorId || connectorId !== requesterId) continue;
      pushSignalObservations(
        observations,
        row,
        "c2t",
        [requesterId, rowTargetId],
        date.value,
      );
      pushLegacySummary(observations, c2t, [requesterId, rowTargetId], date.value, "direct");
      continue;
    }

    if (!connectorId || connectorId === requesterId || connectorId === targetId) continue;
    people[connectorId] ??= {
      id: connectorId,
      name: nameCell.value,
      profileUrl: connectorUrl.value,
    };

    pushSignalObservations(
      observations,
      row,
      "r2c",
      [requesterId, connectorId],
      date.value,
    );
    pushLegacySummary(observations, r2c, [requesterId, connectorId], date.value, null);

    pushSignalObservations(
      observations,
      row,
      "c2t",
      [connectorId, rowTargetId],
      date.value,
    );
    pushLegacySummary(observations, c2t, [connectorId, rowTargetId], date.value, null);
  }

  const edges = buildEdges(observations, []);
  return { requesterId, people, edges, overrides: [] };
}

// Collapse observations into edges. Dedup repeat citations to one project.
// An owner override forces strength (do_not_ask -> 0, confirmed -> 3 or 1).
export function buildEdges(
  observations: Observation[],
  overrides: OwnerOverride[],
) {
  const groups = new Map<string, Observation[]>();
  for (const obs of observations) {
    const key = `${obs.pair[0]}|${obs.pair[1]}`;
    const list = groups.get(key) ?? [];
    list.push(obs);
    groups.set(key, list);
  }

  const rejected = new Set(
    overrides
      .filter((o) => o.relationship === "do_not_ask")
      .map((o) => o.personId),
  );
  const forcedStrong = new Set(
    overrides
      .filter((o) => o.relationship === "confirmed_strong")
      .map((o) => o.personId),
  );
  const forcedWeak = new Set(
    overrides
      .filter((o) => o.relationship === "confirmed_weak")
      .map((o) => o.personId),
  );

  const edges = [];
  for (const [, obs] of groups) {
    const [a, b] = obs[0].pair;
    let strength: EdgeStrength = 0;
    const projects = new Set<string>();
    let mostRecent: string | null = null;
    let anyResolved = false;

    for (const o of obs) {
      if (!o.summary?.trim() || !readPublicSourceUrl(o.sourceUrl)) continue;
      strength = Math.max(strength, kindLevel(o.kind)) as EdgeStrength;
      if (o.projectId) projects.add(o.projectId);
      anyResolved = true;
      if (o.date && (!mostRecent || o.date > mostRecent)) {
        mostRecent = o.date;
      }
    }

    if (!anyResolved && obs.some((o) => o.summary?.trim())) strength = 1;
    if (rejected.has(a) || rejected.has(b)) strength = 0;
    else if (forcedStrong.has(a) || forcedStrong.has(b)) {
      strength = Math.max(strength, 3) as EdgeStrength;
    } else if (forcedWeak.has(a) || forcedWeak.has(b)) {
      strength = Math.min(strength, 1) as EdgeStrength;
    }

    edges.push({
      a,
      b,
      strength,
      independentCollaborations: projects.size,
      mostRecentDate: mostRecent,
      observations: obs,
      isLead: strength <= 1 || !anyResolved,
    });
  }
  return edges;
}

function pushSignalObservations(
  observations: Observation[],
  row: z.infer<typeof connectorRowSchema>,
  prefix: "r2c" | "c2t",
  pair: [PersonId, PersonId],
  date: string | null,
) {
  for (const key of SIGNAL_KEYS) {
    const columnName = `${prefix}_${key}`;
    const raw = (row as Record<string, unknown>)[columnName];
    const parsed = cellSchema.safeParse(raw);
    if (!parsed.success) continue;
    const cell = readCellValue(parsed.data, row);
    const explicit = cellSchema.safeParse((row as Record<string, unknown>)[`${columnName}_source_url`]);
    cell.sourceUrl = readPublicSourceUrl(explicit.success ? explicit.data.value : null) ?? readPublicSourceUrl(cell.sourceUrl);
    if (!cell.value && cell.unresolvedIds.length === 0) continue;
    observations.push({
      pair: sortedPair(pair[0], pair[1]),
      projectId: cell.sourceUrl ?? cell.value,
      kind: SIGNAL_KINDS[key],
      relationshipType: key,
      summary: cell.value,
      sourceUrl: cell.sourceUrl,
      unresolvedSourceIds: cell.unresolvedIds,
      date,
    });
  }
}

function pushLegacySummary(
  observations: Observation[],
  cell: ReadCell,
  pair: [PersonId, PersonId],
  date: string | null,
  relationshipType: string | null,
) {
  if (!cell.value && cell.unresolvedIds.length === 0) return;
  const { kind } = evidenceTextToKind(cell.value);
  if (kind === "none") return;
  observations.push({
    pair: sortedPair(pair[0], pair[1]),
    projectId: cell.sourceUrl ?? cell.value,
    kind,
    relationshipType,
    summary: cell.value,
    sourceUrl: cell.sourceUrl,
    unresolvedSourceIds: cell.unresolvedIds,
    date,
  });
}

function kindLevel(kind: RelationshipKind): EdgeStrength {
  switch (kind) {
    case "documented_collaboration":
      return 3;
    case "team_overlap":
      return 2;
    case "shared_affiliation":
      return 1;
    default:
      return 0;
  }
}
