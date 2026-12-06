import { type CompanyQuery, cleanDomain, logoUrlFor } from "./company";

// A company's logo, best first: the one in its Wikipedia infobox (usually a
// transparent SVG), then its Wikidata logo if that's an SVG or PNG, then
// Simple Icons, then the site's favicon. The Wikidata entry has to list the
// company's own website, so "RBC" finds Royal Bank of Canada and not a
// football club. A real logo is remembered per domain for as long as the
// server runs; a favicon-only answer is asked again next time, in case
// Wikipedia was just slow.

const HEADERS = { "User-Agent": "WarmPath/0.1 (prototype)" };
const cache = new Map<string, Promise<string[]>>();

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(5000) });
    return response.ok ? ((await response.json()) as T) : null;
  } catch {
    return null;
  }
}

function sameSite(url: string, domain: string): boolean {
  const host = cleanDomain(url);
  return !!host && (host === domain || host.endsWith(`.${domain}`) || domain.endsWith(`.${host}`));
}

type Claims = Record<string, { mainsnak: { datavalue?: { value: unknown } } }[]>;
type Entity = { claims?: Claims; sitelinks?: { enwiki?: { title: string } } };

function claimValues(entity: Entity, property: string): string[] {
  return (entity.claims?.[property] ?? [])
    .map((claim) => claim.mainsnak.datavalue?.value)
    .filter((value): value is string => typeof value === "string");
}

// The Wikidata entry for the company: a search hit that lists its website.
// Tries the name first and the aliases only if that misses, to stay well
// inside Wikimedia's rate limits.
async function findEntity(company: CompanyQuery, domain: string): Promise<Entity | null> {
  for (const name of [company.name, ...(company.aliases ?? [])].slice(0, 3)) {
    const found = await getJson<{ search: { id: string }[] }>(
      `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(name)}&language=en&type=item&limit=10&format=json`,
    );
    const ids = (found?.search ?? []).map((hit) => hit.id);
    if (ids.length === 0) continue;
    const got = await getJson<{ entities: Record<string, Entity> }>(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.join("|")}&props=claims|sitelinks&format=json`,
    );
    // In search order, so the best-known match wins.
    for (const id of ids) {
      const entity = got?.entities[id];
      if (entity && claimValues(entity, "P856").some((site) => sameSite(site, domain))) return entity;
    }
  }
  return null;
}

// The `logo` file named in the article's infobox.
async function infoboxLogo(title: string): Promise<string | null> {
  const page = await getJson<{ parse?: { wikitext?: { "*": string } } }>(
    `https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(title)}&prop=wikitext&section=0&redirects=1&format=json`,
  );
  const text = page?.parse?.wikitext?.["*"] ?? "";
  const match = text.match(/\|\s*logo\s*=\s*(?:\[\[)?(?:File:|Image:)?([^|\]\n}<]+)/i);
  return match?.[1].trim() || null;
}

// Where a Wikipedia or Commons file lives, if it's an SVG or PNG.
async function fileUrl(file: string): Promise<string | null> {
  const info = await getJson<{
    query?: { pages?: Record<string, { imageinfo?: { url: string; mime: string }[] }> };
  }>(
    `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(`File:${file}`)}&prop=imageinfo&iiprop=url|mime&format=json`,
  );
  const image = Object.values(info?.query?.pages ?? {})[0]?.imageinfo?.[0];
  if (!image || !["image/svg+xml", "image/png"].includes(image.mime)) return null;
  return image.url.split("?")[0];
}

async function simpleIcon(company: CompanyQuery): Promise<string | null> {
  const slug = company.name.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!slug) return null;
  const url = `https://cdn.simpleicons.org/${slug}`;
  try {
    const response = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(2000) });
    return response.ok ? url : null;
  } catch {
    return null;
  }
}

async function lookUp(company: CompanyQuery, domain: string): Promise<string[]> {
  const logos: string[] = [];
  const entity = await findEntity(company, domain);
  if (entity) {
    const title = entity.sitelinks?.enwiki?.title;
    const files = [title ? await infoboxLogo(title) : null, ...claimValues(entity, "P154")];
    for (const file of files) {
      const url = file ? await fileUrl(file) : null;
      if (url && !logos.includes(url)) logos.push(url);
      if (logos.length > 0) break;
    }
  }
  if (logos.length === 0) {
    const icon = await simpleIcon(company);
    if (icon) logos.push(icon);
  }
  const favicon = logoUrlFor(domain);
  if (favicon) logos.push(favicon);
  return logos;
}

export function companyLogos(company: CompanyQuery): Promise<string[]> {
  const domain = cleanDomain(company.domain);
  if (!domain) return Promise.resolve([]);
  let found = cache.get(domain);
  if (!found) {
    found = lookUp(company, domain);
    cache.set(domain, found);
    found.then((logos) => {
      if (logos.length < 2) cache.delete(domain);
    });
  }
  return found;
}
