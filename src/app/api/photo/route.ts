import type { NextRequest } from "next/server";

// Passes a LinkedIn profile photo through only if it's a real photo. The
// sources sometimes answer with a login page (401) or a generic SVG
// placeholder, which an <img> would happily show. Anything that isn't a
// raster image is a 404, so the avatar falls back to the next source
// (src/features/paths/avatar.tsx).

const ALLOWED_HOSTS = ["unavatar.io", "media.licdn.com", "media.mixrank.com", "cdn.mixrank.com"];
const PHOTO_TYPES = /^image\/(jpeg|png|webp|gif)/;

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("url");
  let source: URL;
  try {
    source = new URL(raw ?? "");
  } catch {
    return new Response("Bad photo URL", { status: 400 });
  }
  if (source.protocol !== "https:" || !ALLOWED_HOSTS.includes(source.hostname)) {
    return new Response("Photo host not allowed", { status: 400 });
  }

  try {
    const response = await fetch(source, { signal: AbortSignal.timeout(8000), redirect: "follow" });
    const type = response.headers.get("content-type") ?? "";
    const body = response.ok ? await response.arrayBuffer() : null;
    // Some mirrors label photos as binary; sniff JPEG and PNG by their bytes.
    const bytes = body ? new Uint8Array(body.slice(0, 4)) : null;
    const sniffed =
      bytes && bytes[0] === 0xff && bytes[1] === 0xd8
        ? "image/jpeg"
        : bytes && bytes[0] === 0x89 && bytes[1] === 0x50
          ? "image/png"
          : null;
    const photoType = PHOTO_TYPES.test(type) ? type : sniffed;
    if (!body || !photoType) {
      // Rate limits and outages are worth retrying later; a real miss isn't.
      const temporary = response.status === 429 || response.status >= 500;
      return new Response("No photo", {
        status: 404,
        headers: { "Cache-Control": temporary ? "no-store" : "public, max-age=86400" },
      });
    }
    return new Response(body, {
      headers: { "Content-Type": photoType, "Cache-Control": "public, max-age=604800" },
    });
  } catch {
    return new Response("No photo", { status: 404 });
  }
}
