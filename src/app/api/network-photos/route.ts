import { getMe } from "@/features/auth/me";
import { loadGraphFromSupabase } from "@/features/graph/load-supabase";
import { lookUpLinkedInPhotos, savedPhotoLinks } from "@/features/paths/linkedin-photos";

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") !== "same-origin") {
    return Response.json({ error: "Cross-origin request." }, { status: 403 });
  }
  const me = await getMe();
  if (!me?.requesterUrl) {
    return Response.json({ error: "Sign in and add a public profile." }, { status: 401 });
  }

  try {
    const graph = await loadGraphFromSupabase(me.requesterUrl);
    const nearby = new Set([graph.requesterId]);
    for (const edge of graph.edges) {
      if (edge.a === graph.requesterId) nearby.add(edge.b);
      if (edge.b === graph.requesterId) nearby.add(edge.a);
    }
    const urls = [...nearby];
    if (!await lookUpLinkedInPhotos(urls)) return Response.json({ photos: null });
    const photos = Object.fromEntries(Object.entries(await savedPhotoLinks(urls)).map(([url, links]) => [
      url,
      [links.photoUrl, links.linkedinUrl].filter(Boolean),
    ]));
    return Response.json({ photos });
  } catch (error) {
    console.error("Could not look up network photos", error);
    return Response.json({ error: "Photo lookup unavailable." }, { status: 503 });
  }
}
