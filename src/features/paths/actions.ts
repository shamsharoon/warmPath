"use server";

import { z } from "zod";
import type { BrandDeal } from "@/features/autumn/brand-deals-brief";
import { saveTieCorrection } from "@/features/graph/corrections";
import { getMe } from "@/features/auth/me";
import { getUserBrandDeals } from "@/features/auth/user-brand-deals";
import { findPaths as findPathsLive } from "./graph-live";
import type { PathResult, Search } from "./graph";
import { postPreviews } from "./post-previews";
import { findBrandRoutes, type BrandInput, type BrandRoute } from "./brand-routes";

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

// Warm ways in to the brands on the brand deals stage, from saved data only.
export async function fetchBrandRoutes(brands: BrandInput[]): Promise<BrandRoute[]> {
  try {
    // Starts from whoever is signed in, like the route search.
    const me = await getMe();
    if (!me?.requesterUrl) return [];
    return await findBrandRoutes(brands, me.requesterUrl);
  } catch (error) {
    console.error("fetchBrandRoutes failed", error);
    return [];
  }
}

// Preview images for TikTok, Instagram and LinkedIn posts on the brand
// deals stage. Fetched fresh because the image links expire.
export async function fetchPostPreviews(urls: string[]): Promise<Record<string, string>> {
  try {
    return await postPreviews(urls);
  } catch (error) {
    console.error("fetchPostPreviews failed", error);
    return {};
  }
}

// The signed-in user's saved brands that have paid posts, for the brand side.
export async function fetchSavedBrands(): Promise<BrandDeal[]> {
  try {
    const me = await getMe();
    if (!me) return [];
    const found = await getUserBrandDeals(me.userId);
    if (found.err || !found.val) return [];
    return found.val.brands.filter((deal) => deal.posts.length > 0);
  } catch (error) {
    console.error("fetchSavedBrands failed", error);
    return [];
  }
}

const tieCorrectionInput = z.object({
  personUrl: z.string().url().max(500),
  closeness: z.enum(["close", "barely"]).nullable(),
});

// The user says how well they know someone ("close", "barely"), or clears
// it (null). Routes rerank from saved data on the next load.
export async function setTieCorrection(input: unknown): Promise<{ error: string } | { ok: true }> {
  const parsed = tieCorrectionInput.safeParse(input);
  if (!parsed.success) return { error: "That person's profile link looks wrong." };
  const me = await getMe();
  if (!me?.requesterUrl) return { error: "Add your GitHub or LinkedIn on your profile first." };
  if (parsed.data.personUrl.toLowerCase() === me.requesterUrl.toLowerCase()) {
    return { error: "That's you." };
  }
  const saved = await saveTieCorrection({
    userId: me.userId,
    ownerUrl: me.requesterUrl,
    personUrl: parsed.data.personUrl,
    closeness: parsed.data.closeness,
  });
  if (saved.err) {
    console.error("setTieCorrection failed", saved.val);
    return { error: saved.val.message };
  }
  return { ok: true };
}
