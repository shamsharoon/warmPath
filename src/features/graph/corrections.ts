import type { SupabaseClient } from "@supabase/supabase-js";
import { Err, Ok, type Result } from "ts-results";
import { DBError, type NotConnectedError } from "@/lib/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Closeness, Edge, Graph, PersonId } from "./types";

// What the user said about how well they know someone (table
// tie_corrections). Research guesses closeness from public evidence; a
// correction replaces that guess for the user's own tie only:
//   close  → strength 3, and a tie is added if research found none.
//   barely → strength 1, too thin to ask them for an intro. The person stays
//            in the graph, so routes can still reach them as a target.
// Ranking then reruns from saved data, with no new research.

export type TieCorrection = { personUrl: PersonId; closeness: Closeness };

const STRENGTH: Record<Closeness, 1 | 3> = { close: 3, barely: 1 };

const SUMMARY: Record<Closeness, string> = {
  close: "You said you know them well.",
  barely: "You said you barely know them.",
};

// The user's corrections, read by their profile URL (how the graph knows
// them). An empty list when the table is missing (migration not applied
// yet), so routes still load.
export async function loadTieCorrections(
  supabase: SupabaseClient,
  ownerUrl: string,
): Promise<TieCorrection[]> {
  const { data, error } = await supabase
    .from("tie_corrections")
    .select("person_url, closeness")
    .eq("owner_url", ownerUrl)
    .returns<{ person_url: string; closeness: Closeness }[]>();
  if (error) {
    console.error("loadTieCorrections failed", error.message);
    return [];
  }
  const out: TieCorrection[] = [];
  for (const row of data ?? []) {
    out.push({ personUrl: row.person_url, closeness: row.closeness });
  }
  return out;
}

// Saves what the user said about someone, or clears it (closeness null) so
// research decides again. Keyed by login, so each user has one answer per
// person.
export async function saveTieCorrection(input: {
  userId: string;
  ownerUrl: string;
  personUrl: string;
  closeness: Closeness | null;
}): Promise<Result<void, DBError | NotConnectedError>> {
  const client = createAdminClient();
  if (client.err) return Err(client.val);
  const table = client.val.from("tie_corrections");
  const { error } = input.closeness
    ? await table.upsert({
        user_id: input.userId,
        owner_url: input.ownerUrl.toLowerCase(),
        person_url: input.personUrl,
        closeness: input.closeness,
        updated_at: new Date().toISOString(),
      })
    : await table.delete().eq("user_id", input.userId).eq("person_url", input.personUrl);
  if (error) return Err(new DBError(error, "Could not save how well you know them."));
  return Ok(undefined);
}

// Rewrites the requester's ties in place to match what they said.
export function applyTieCorrections(graph: Graph, corrections: TieCorrection[]): void {
  const me = graph.requesterId;
  for (const correction of corrections) {
    // A merged-away profile URL means the person it merged into.
    const other = graph.aliases?.[correction.personUrl] ?? correction.personUrl;
    if (other === me) continue;
    if (!graph.people[other]) continue;

    let edge = findEdge(graph.edges, me, other);
    if (!edge) {
      edge = newEdge(me, other);
      graph.edges.push(edge);
    }
    edge.strength = STRENGTH[correction.closeness];
    edge.isLead = false;
    edge.correction = correction.closeness;
    edge.observations.unshift({
      pair: [edge.a, edge.b],
      projectId: null,
      kind: correction.closeness === "close" ? "documented_collaboration" : "shared_affiliation",
      relationshipType: null,
      summary: SUMMARY[correction.closeness],
      sourceUrl: null,
      unresolvedSourceIds: [],
      date: null,
    });
  }
}

function findEdge(edges: Edge[], a: PersonId, b: PersonId): Edge | null {
  for (const edge of edges) {
    if ((edge.a === a && edge.b === b) || (edge.a === b && edge.b === a)) return edge;
  }
  return null;
}

function newEdge(a: PersonId, b: PersonId): Edge {
  const [first, second] = a < b ? [a, b] : [b, a];
  return {
    a: first,
    b: second,
    strength: 0,
    independentCollaborations: 0,
    mostRecentDate: null,
    observations: [],
    isLead: false,
  };
}
