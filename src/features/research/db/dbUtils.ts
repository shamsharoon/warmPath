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

// Every person and every sourced claim in the graph. Claims with no
// evidence and no source say nothing, so they are skipped. So are claims
// between a person and themselves: Autumn sometimes lists the requester as
// their own connector, and the table rejects those rows.
function graphToRows(graph: Graph) {
  const names = new Map<string, string | null>();
  for (const person of Object.values(graph.people)) {
    names.set(person.id, person.name);
  }

  const relationships: RelationshipRow[] = [];
  for (const edge of graph.edges) {
    for (const observation of edge.observations) {
      if (observation.summary === null && observation.sourceUrl === null) {
        continue;
      }
      const [from, to] = observation.pair;
      if (from === to) {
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
        type: observation.relationshipType ?? observation.kind,
        date: observation.date,
        evidence: observation.summary,
        source_url: observation.sourceUrl,
      };
      relationships.push({ ...row, key: relationshipKey(row) });
    }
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

  return { named, unnamed, relationships };
}

async function saveGraph(
  graph: Graph,
): Promise<Result<{ people: number; newRelationships: number }, SaveFailure>> {
  const client = createAdminClient();
  if (client.err) {
    return Err(client.val);
  }
  const db = client.val;
  const rows = graphToRows(graph);

  // A name we found replaces an older one. A missing name never erases one.
  const namedSaved = await db
    .from("people")
    .upsert(rows.named, { onConflict: "profile_url" });
  if (namedSaved.error) {
    return Err(new DBError(namedSaved.error, "Could not save people."));
  }
  const unnamedSaved = await db
    .from("people")
    .upsert(rows.unnamed, { onConflict: "profile_url", ignoreDuplicates: true });
  if (unnamedSaved.error) {
    return Err(new DBError(unnamedSaved.error, "Could not save people."));
  }

  const relationshipsSaved = await db
    .from("relationships")
    .upsert(rows.relationships, { onConflict: "key", ignoreDuplicates: true })
    .select("id");
  if (relationshipsSaved.error) {
    return Err(
      new DBError(relationshipsSaved.error, "Could not save relationships."),
    );
  }

  return Ok({
    people: rows.named.length + rows.unnamed.length,
    newRelationships: relationshipsSaved.data.length,
  });
}

async function savePersonInfo(input: {
  profileUrl: string;
  name: string | null;
  info: Record<string, unknown>;
}): Promise<Result<SavedPerson, SaveFailure>> {
  const profileUrl = personIdFromUrl(input.profileUrl);
  if (profileUrl === null) {
    return Err(new DBError(input, "A person needs a profile URL."));
  }
  const client = createAdminClient();
  if (client.err) {
    return Err(client.val);
  }

  const row: Record<string, unknown> = {
    profile_url: profileUrl,
    info: input.info,
    info_updated_at: new Date().toISOString(),
  };
  if (input.name !== null) {
    row.name = input.name;
  }

  const saved = await client.val
    .from("people")
    .upsert(row, { onConflict: "profile_url" })
    .select("profile_url, name, info, info_updated_at")
    .single();
  if (saved.error) {
    return Err(new DBError(saved.error, "Could not save the person."));
  }
  const parsed = savedPersonSchema.safeParse(saved.data);
  if (!parsed.success) {
    return Err(new DBError(parsed.error, "Saved person has an unexpected shape."));
  }
  return Ok(parsed.data);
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
    .select("profile_url, name, info, info_updated_at")
    .eq("profile_url", id)
    .maybeSingle();
  if (found.error) {
    return Err(new DBError(found.error, "Could not read the person."));
  }
  if (found.data === null) {
    return Ok(null);
  }
  const parsed = savedPersonSchema.safeParse(found.data);
  if (!parsed.success) {
    return Err(new DBError(parsed.error, "Saved person has an unexpected shape."));
  }
  return Ok(parsed.data);
}

export const DB_UTILS = { saveGraph, savePersonInfo, getSavedPerson };
