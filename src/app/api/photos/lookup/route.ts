import { getMe } from "@/features/auth/me";
import { loadGraphFromSupabase } from "@/features/graph/load-supabase";
import { lookUpLinkedInPhotos } from "@/features/paths/linkedin-photos";

// Finds LinkedIn photos and names for the people in your graph who haven't
// been looked up yet (Autumn, a few minutes, credits once per person).
// Returns how many changed, so the page knows to reload the graph. A route,
// not a server action: the page runs server actions one at a time, and this
// one can take minutes, which would hold up loading routes.
export async function POST() {
  const me = await getMe();
  if (!me?.requesterUrl) return Response.json({ found: 0 });
  const requester = me.requesterUrl;
  const graph = await loadGraphFromSupabase(requester);
  // Your own contacts first, then everyone else on screen.
  const near = new Set<string>([requester]);
  for (const edge of graph.edges) {
    if (edge.a === requester) near.add(edge.b);
    if (edge.b === requester) near.add(edge.a);
  }
  const urls = [...near, ...Object.keys(graph.people).filter((url) => !near.has(url))];
  return Response.json({ found: await lookUpLinkedInPhotos(urls) });
}
