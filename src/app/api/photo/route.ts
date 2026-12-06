import type { NextRequest } from "next/server";
import { fetchPhoto } from "@/features/paths/photo-check";

// Passes a LinkedIn profile photo through only if it's a real photo; anything
// else is a 404, so the avatar falls back to the next source
// (src/features/paths/avatar.tsx). Saved photos skip this and load straight
// from Supabase storage.

const ALLOWED_HOSTS = ["unavatar.io", "media.licdn.com", "media.mixrank.com", "cdn.mixrank.com"];

export async function GET(request: NextRequest) {
  let source: URL;
  try {
    source = new URL(request.nextUrl.searchParams.get("url") ?? "");
  } catch {
    return new Response("Bad photo URL", { status: 400 });
  }
  if (source.protocol !== "https:" || !ALLOWED_HOSTS.includes(source.hostname)) {
    return new Response("Photo host not allowed", { status: 400 });
  }

  const photo = await fetchPhoto(source.toString());
  if (photo === null || photo === "retry") {
    // Rate limits and outages are worth retrying later; a real miss isn't.
    return new Response("No photo", {
      status: 404,
      headers: { "Cache-Control": photo === "retry" ? "no-store" : "public, max-age=86400" },
    });
  }
  return new Response(photo.bytes, {
    headers: { "Content-Type": photo.type, "Cache-Control": "public, max-age=604800" },
  });
}
