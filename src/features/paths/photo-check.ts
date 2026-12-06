// Fetches a profile photo and returns it only if it's a real photo. LinkedIn
// sources sometimes answer with a login page (401) or a generic SVG
// placeholder. Used by /api/photo and when saving LinkedIn photos.

const PHOTO_TYPES = /^image\/(jpeg|png|webp|gif)/;

export type Photo = { bytes: ArrayBuffer; type: string };

// "retry" means the source was rate-limited or down: try again later.
export async function fetchPhoto(url: string): Promise<Photo | "retry" | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: "follow" });
    if (response.status === 429 || response.status >= 500) return "retry";
    if (!response.ok) return null;
    const bytes = await response.arrayBuffer();
    const type = response.headers.get("content-type") ?? "";
    if (PHOTO_TYPES.test(type)) return { bytes, type: type.split(";")[0] };
    // Some mirrors label photos as binary; sniff JPEG and PNG by their bytes.
    const head = new Uint8Array(bytes.slice(0, 4));
    if (head[0] === 0xff && head[1] === 0xd8) return { bytes, type: "image/jpeg" };
    if (head[0] === 0x89 && head[1] === 0x50) return { bytes, type: "image/png" };
    return null;
  } catch {
    return "retry";
  }
}

export function linkedInHandle(url: string): string | null {
  return /linkedin\.com\/in\/([^/?#]+)/i.exec(url)?.[1] ?? null;
}

export function unavatarFor(linkedinUrl: string): string | null {
  const handle = linkedInHandle(linkedinUrl);
  return handle ? `https://unavatar.io/linkedin/${handle}?fallback=false` : null;
}
