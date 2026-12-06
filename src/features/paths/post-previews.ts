// Preview images for sponsored posts that aren't on YouTube. TikTok,
// Instagram and LinkedIn put one in the page's og:image tag for link
// previews (served to crawlers like Facebook's). Those image links are
// signed and expire, so they're fetched when the page shows, not saved.

// Only these hosts are fetched, so a saved link can't point the server
// anywhere else.
const PREVIEW_HOSTS = ["tiktok.com", "instagram.com", "linkedin.com", "facebook.com", "x.com", "twitter.com"];

const CACHE_MS = 60 * 60 * 1000;
const cache = new Map<string, { image: string | null; at: number }>();

function allowed(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.replace(/^www\./, "");
    return PREVIEW_HOSTS.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
  } catch {
    return false;
  }
}

function decodeEntities(text: string): string {
  return text.replace(/&amp;/g, "&").replace(/&#x2F;/g, "/").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
}

const OG_IMAGE = [
  /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i,
  /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i,
];

async function previewFor(url: string): Promise<string | null> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.image;
  let image: string | null = null;
  try {
    const response = await fetch(url, {
      headers: { "user-agent": "facebookexternalhit/1.1" },
      signal: AbortSignal.timeout(6000),
    });
    if (response.ok) {
      const html = await response.text();
      for (const pattern of OG_IMAGE) {
        const match = html.match(pattern);
        if (match) {
          image = decodeEntities(match[1]);
          break;
        }
      }
    }
  } catch {
    image = null;
  }
  cache.set(url, { image, at: Date.now() });
  return image;
}

// Post URL -> preview image URL, for the ones that have one.
export async function postPreviews(urls: string[]): Promise<Record<string, string>> {
  const wanted = [...new Set(urls.filter(allowed))].slice(0, 40);
  const found = await Promise.all(wanted.map(async (url) => [url, await previewFor(url)] as const));
  const out: Record<string, string> = {};
  for (const [url, image] of found) {
    if (image) out[url] = image;
  }
  return out;
}
