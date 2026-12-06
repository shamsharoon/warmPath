"use server";

import { getMe } from "@/features/auth/me";
import { findPaths as findPathsLive } from "./graph-live";
import type { PathResult, Search } from "./graph";

// Exposed to client components so they can read the Supabase-backed graph.
// Falls back to an empty result on error so the UI never crashes when the
// DB is unreachable or the schema shifts.
export async function fetchPathResult(search: Search): Promise<PathResult> {
  try {
    // Routes start from whoever is signed in, never from the client's say-so.
    const me = await getMe();
    if (!me?.requesterUrl) {
      throw new Error("Add your GitHub or LinkedIn on your profile first.");
    }
    return await findPathsLive(search, me.requesterUrl);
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
