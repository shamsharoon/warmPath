import { createHash } from "node:crypto";
import { Err, Ok, type Result } from "ts-results";
import { z } from "zod";
import { personIdFromUrl } from "@/features/graph/normalize";
import type { Graph } from "@/features/graph/types";
import { DBError, type NotConnectedError } from "@/lib/errors";
import { createAdminClient } from "@/lib/supabase/admin";

// Saved research lives in two tables:
// - people: one row per profile URL (lower-cased, same id the graph uses),
//   plus `info`, the details Autumn found about that person.
// - relationships: one row per sourced claim between two people.
// Saving the same research twice adds nothing.

type SaveFailure = DBError | NotConnectedError;

export type PersonRef = { profileUrl: string; name: string | null };

export type Claim = {
  from: string;
  to: string;
  type: string | null;
  date: string | null;
  evidence: string | null;
  sourceUrl: string | null;
};

type RelationshipRow = {
  key: string;
  from_profile_url: string;
  to_profile_url: string;
  type: string | null;
  date: string | null;
  evidence: string | null;
  source_url: string | null;
};

const savedPersonSchema = z.object({
  profile_url: z.string(),
  name: z.string().nullable(),
  info: z.record(z.string(), z.unknown()).nullable(),
  info_updated_at: z.string().nullable(),
});

export type SavedPerson = z.infer<typeof savedPersonSchema>;

const PERSON_COLUMNS = "profile_url, name, info, info_updated_at";

function relationshipKey(row: Omit<RelationshipRow, "key">): string {
  const parts = [
    row.from_profile_url,
    row.to_profile_url,
    row.type ?? "",
    row.source_url ?? "",
    row.evidence ?? "",
  ];
  return createHash("sha256").update(parts.join("\n")).digest("hex");
}

function parsePerson(data: unknown): Result<SavedPerson, DBError> {
  const parsed = savedPersonSchema.safeParse(data);
  if (!parsed.success) {
    return Err(new DBError(parsed.error, "Saved person has an unexpected shape."));
  }
  return Ok(parsed.data);
}

// Saves people and the claims between them. Profile URLs are lower-cased.
// Claims with no evidence and no source say nothing, so they are skipped.
// So are claims between a person and themselves: Autumn sometimes lists
// the requester as their own connector, and the table rejects those rows.
async function savePeopleAndClaims(
  people: PersonRef[],
  claims: Claim[],
): Promise<Result<{ people: number; newRelationships: number }, SaveFailure>> {
  const names = new Map<string, string | null>();
  for (const person of people) {
    const id = personIdFromUrl(person.profileUrl);
    if (id === null) {
      continue;
    }
    if (person.name !== null || !names.has(id)) {
      names.set(id, person.name);
    }
  }

  const relationships: RelationshipRow[] = [];
  for (const claim of claims) {
    const from = personIdFromUrl(claim.from);
    const to = personIdFromUrl(claim.to);
    if (from === null || to === null || from === to) {
      continue;
    }
    if (claim.evidence === null && claim.sourceUrl === null) {
      continue;
    }
    if (!names.has(from)) {
      names.set(from, null);
    }
    if (!names.has(to)) {
      names.set(to, null);
    }

    const row = {
      from_profile_url: from,
      to_profile_url: to,
      type: claim.type,
      date: claim.date,
      evidence: claim.evidence,
      source_url: claim.sourceUrl,
    };
    relationships.push({ ...row, key: relationshipKey(row) });
  }

  const named: { profile_url: string; name: string }[] = [];
  const unnamed: { profile_url: string }[] = [];
  for (const [profileUrl, name] of names) {
    if (name === null) {
      unnamed.push({ profile_url: profileUrl });
    } else {
      named.push({ profile_url: profileUrl, name });
    }
  }

  const client = createAdminClient();
  if (client.err) {
    return Err(client.val);
  }
  const db = client.val;

  // A name we found replaces an older one. A missing name never erases one.
  if (named.length > 0) {
    const namedSaved = await db
      .from("people")
      .upsert(named, { onConflict: "profile_url" });
    if (namedSaved.error) {
      return Err(new DBError(namedSaved.error, "Could not save people."));
    }
  }
  if (unnamed.length > 0) {
    const unnamedSaved = await db
      .from("people")
      .upsert(unnamed, { onConflict: "profile_url", ignoreDuplicates: true });
    if (unnamedSaved.error) {
      return Err(new DBError(unnamedSaved.error, "Could not save people."));
    }
  }

  let newRelationships = 0;
  if (relationships.length > 0) {
    const relationshipsSaved = await db
      .from("relationships")
      // Vincent's unique index (relationships_unique) covers rows written
      // without a key too, so skip duplicates on it rather than on `key`.
      .upsert(relationships, {
        onConflict: "from_profile_url,to_profile_url,type,evidence,source_url",
        ignoreDuplicates: true,
      })
      .select("id");
    if (relationshipsSaved.error) {
      return Err(
        new DBError(relationshipsSaved.error, "Could not save relationships."),
      );
    }
    newRelationships = relationshipsSaved.data.length;
  }

  return Ok({ people: named.length + unnamed.length, newRelationships });
}

// Every person and every sourced claim in Vincent's graph.
async function saveGraph(graph: Graph) {
  const people: PersonRef[] = [];
  for (const person of Object.values(graph.people)) {
    people.push({ profileUrl: person.profileUrl ?? person.id, name: person.name });
  }

  const claims: Claim[] = [];
  for (const edge of graph.edges) {
    for (const observation of edge.observations) {
      claims.push({
        from: observation.pair[0],
        to: observation.pair[1],
        type: observation.relationshipType ?? observation.kind,
        date: observation.date,
        evidence: observation.summary,
        sourceUrl: observation.sourceUrl,
      });
    }
  }

  return savePeopleAndClaims(people, claims);
}

// Adds to a person's saved details. New keys replace old ones with the
// same name; other saved keys stay.
async function savePersonInfo(input: {
  profileUrl: string;
  name: string | null;
  info: Record<string, unknown>;
}): Promise<Result<SavedPerson, SaveFailure>> {
  const profileUrl = personIdFromUrl(input.profileUrl);
  if (profileUrl === null) {
    return Err(new DBError(input, "A person needs a profile URL."));
  }

  const existing = await getSavedPerson(profileUrl);
  if (existing.err) {
    return Err(existing.val);
  }
  const info: Record<string, unknown> = { ...(existing.val?.info ?? {}) };
  for (const [key, value] of Object.entries(input.info)) {
    info[key] = value;
  }

  const client = createAdminClient();
  if (client.err) {
    return Err(client.val);
  }

  const row: Record<string, unknown> = {
    profile_url: profileUrl,
    info,
    info_updated_at: new Date().toISOString(),
  };
  if (input.name !== null) {
    row.name = input.name;
  }

  const saved = await client.val
    .from("people")
    .upsert(row, { onConflict: "profile_url" })
    .select(PERSON_COLUMNS)
    .single();
  if (saved.error) {
    return Err(new DBError(saved.error, "Could not save the person."));
  }
  return parsePerson(saved.data);
}

// Null when we have never saved this person.
async function getSavedPerson(
  profileUrl: string,
): Promise<Result<SavedPerson | null, SaveFailure>> {
  const id = personIdFromUrl(profileUrl);
  if (id === null) {
    return Ok(null);
  }
  const client = createAdminClient();
  if (client.err) {
    return Err(client.val);
  }

  const found = await client.val
    .from("people")
    .select(PERSON_COLUMNS)
    .eq("profile_url", id)
    .maybeSingle();
  if (found.error) {
    return Err(new DBError(found.error, "Could not read the person."));
  }
  if (found.data === null) {
    return Ok(null);
  }
  return parsePerson(found.data);
}

// Saved people whose name contains the first word of `name`, ignoring
// case. At most 20.
async function findPeopleByName(
  name: string,
): Promise<Result<SavedPerson[], SaveFailure>> {
  const client = createAdminClient();
  if (client.err) {
    return Err(client.val);
  }

  // Match on the first word, then let the caller check the rest.
  const firstWord = name.trim().split(/\s+/)[0] ?? "";
  const pattern = `%${firstWord.replace(/[%_]/g, "")}%`;
  const found = await client.val
    .from("people")
    .select(PERSON_COLUMNS)
    .ilike("name", pattern)
    .limit(20);
  if (found.error) {
    return Err(new DBError(found.error, "Could not search people."));
  }

  const people: SavedPerson[] = [];
  for (const row of found.data) {
    const person = parsePerson(row);
    if (person.err) {
      return Err(person.val);
    }
    people.push(person.val);
  }
  return Ok(people);
}

// How many saved relationships each of these profiles has, to tell
// same-named people apart: the best-connected one is most likely the one
// the user means.
async function countRelationships(
  profileUrls: string[],
): Promise<Result<Record<string, number>, SaveFailure>> {
  const counts: Record<string, number> = {};
  for (const url of profileUrls) counts[url] = 0;
  if (profileUrls.length === 0) return Ok(counts);
  const client = createAdminClient();
  if (client.err) {
    return Err(client.val);
  }
  const list = profileUrls.map((url) => `"${url.replace(/"/g, "")}"`).join(",");
  const found = await client.val
    .from("relationships")
    .select("from_profile_url, to_profile_url")
    .or(`from_profile_url.in.(${list}),to_profile_url.in.(${list})`);
  if (found.error) {
    return Err(new DBError(found.error, "Could not count relationships."));
  }
  for (const row of found.data) {
    if (row.from_profile_url in counts) counts[row.from_profile_url] += 1;
    if (row.to_profile_url in counts) counts[row.to_profile_url] += 1;
  }
  return Ok(counts);
}

// Reading the graph back is Vincent's loadGraphFromSupabase
// (src/features/graph/load-supabase.ts), so there is one set of scoring rules.
export const DB_UTILS = {
  saveGraph,
  savePeopleAndClaims,
  savePersonInfo,
  getSavedPerson,
  findPeopleByName,
  countRelationships,
};
