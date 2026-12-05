"use server";

import { findPaths as findPathsLive } from "./graph-live";
import type { PathResult, Search } from "./graph";

// Exposed to client components so they can read the Supabase-backed graph.
// Falls back to an empty result on error so the UI never crashes when the
// DB is unreachable or the schema shifts.
export async function fetchPathResult(search: Search): Promise<PathResult> {
  try {
    const result = await findPathsLive(search);
    console.log("[fetchPathResult] contacts=", result.contacts.length,
      "people=", Object.keys(result.people).length,
      "ties keys=", result.ties ? Object.keys(result.ties).length : "undefined",
      "jmckesey ties=", result.ties?.["jmckesey"]?.length ?? "n/a");
    return result;
  } catch (error) {
    console.error("fetchPathResult failed", error);
    const owner = { id: "you", name: "You", profileUrl: "" };
    return {
      search,
      owner,
      contacts: [],
      target: null,
      candidates: [],
      routes: [],
      leads: [],
      picks: { best: null, closest: null, context: null },
      notes: [`Could not load the live graph: ${error instanceof Error ? error.message : "unknown error"}`],
      people: { [owner.id]: owner },
    };
  }
}
