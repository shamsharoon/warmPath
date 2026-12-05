// Fills in sponsored YouTube posts from YouTube itself: the real title,
// channel name, and channel link. Uses YouTube's public oEmbed endpoint,
// which needs no key. No imports, so the ingest script can load it with
// plain Node.

type Post = {
  url: string | null;
  title: string | null;
  platform: string | null;
  creator: { name: string | null; profileUrl: string | null };
};

type Deal = { posts: Post[] };

const VIDEO_ID = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/;

// The 11-character video id, or null when the link isn't a YouTube video.
export function youTubeVideoId(url: string | null): string | null {
  if (url === null) return null;
  const match = url.match(VIDEO_ID);
  return match ? match[1] : null;
}

type OEmbed = { title?: string; author_name?: string; author_url?: string };

async function lookUp(url: string): Promise<OEmbed | null> {
  try {
    const response = await fetch(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`,
      { signal: AbortSignal.timeout(5000) },
    );
    if (!response.ok) {
      return null;
    }
    return (await response.json()) as OEmbed;
  } catch {
    return null;
  }
}

// YouTube is the source of truth for its own videos, so its title and
// channel replace what the research guessed. A failed lookup leaves the
// post as it was.
export async function addYouTubeDetails<T extends Deal>(deals: T[]): Promise<T[]> {
  const lookups: Promise<void>[] = [];
  for (const deal of deals) {
    for (const post of deal.posts) {
      if (youTubeVideoId(post.url) === null) {
        continue;
      }
      lookups.push(
        lookUp(post.url!).then((found) => {
          if (found === null) return;
          post.platform = "YouTube";
          post.title = found.title ?? post.title;
          post.creator.name = found.author_name ?? post.creator.name;
          post.creator.profileUrl = found.author_url ?? post.creator.profileUrl;
        }),
      );
    }
  }
  await Promise.all(lookups);
  return deals;
}
