import { loadGraphFromSupabase } from "@/features/graph/load-supabase";
import type { Graph } from "@/features/graph/types";
import { createAdminClient } from "@/lib/supabase/admin";

// Warm ways in to a brand, from people the user already knows (or one step
// further): someone who works or worked there, or a creator who has done a
// sponsored post for it. Reads only saved data: no research, no credits.

export type BrandInput = {
  brand: string | null;
  brandUrl: string | null;
  contact: { name: string | null; profileUrl: string | null; role: string | null };
};

export type WarmPerson = {
  name: string;
  profileUrl: string;
  // From people.info when known: their LinkedIn (where a click goes) and
  // the photo saved from it.
  linkedinUrl?: string | null;
  photoUrl?: string | null;
};

export type BrandRoute = {
  brand: string;
  brandUrl: string | null;
  // The person who knows the brand.
  via: WarmPerson;
  // Set when `via` is a friend of a friend: the contact between you.
  through: WarmPerson | null;
  kind: "works_there" | "worked_there" | "creator";
  // "Software Engineer since 2026-09", or the sponsored post's title.
  detail: string | null;
  postUrl: string | null;
  // The brand's partnerships contact, when the research found one.
  target: { name: string; profileUrl: string | null; role: string | null } | null;
};

type RoleRow = {
  profile_url: string;
  company: string;
  role: string | null;
  start_date: string | null;
  end_date: string | null;
};

type SponsoredPost = { brand?: string | null; title?: string | null; url?: string | null; date?: string | null };

type PersonRow = {
  profile_url: string;
  name: string | null;
  info: {
    sponsored_post?: SponsoredPost;
    linkedin_url?: string;
    linkedin_name?: string;
    stored_photo_url?: string;
  } | null;
};

function nameKey(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, "");
}

// "Notion" matches "Notion", "Notion Labs" and "notion.so".
function sameCompany(company: string, brand: string): boolean {
  const a = nameKey(company);
  const b = nameKey(brand);
  if (a === "" || b === "") return false;
  return a === b || a.startsWith(b) || b.startsWith(a);
}

function personOf(graph: Graph, url: string): WarmPerson {
  return { name: graph.people[url]?.name ?? url, profileUrl: url };
}

// People one and two steps from the requester, with who connects the second.
function networkOf(graph: Graph): Map<string, WarmPerson | null> {
  const requester = graph.requesterId;
  const neighbours = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (edge.strength <= 0 || edge.isLead) continue;
    if (!neighbours.has(edge.a)) neighbours.set(edge.a, []);
    if (!neighbours.has(edge.b)) neighbours.set(edge.b, []);
    neighbours.get(edge.a)!.push(edge.b);
    neighbours.get(edge.b)!.push(edge.a);
  }
  const network = new Map<string, WarmPerson | null>();
  const first = neighbours.get(requester) ?? [];
  for (const url of first) {
    network.set(url, null);
  }
  for (const contact of first) {
    for (const url of neighbours.get(contact) ?? []) {
      if (url === requester || network.has(url)) continue;
      network.set(url, personOf(graph, contact));
    }
  }
  return network;
}

// "2026-09-01" -> "2026-09". Other formats ("Sep 2023") stay as they are.
function shortDate(date: string): string {
  return /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 7) : date;
}

function roleDetail(role: RoleRow): string | null {
  const parts: string[] = [];
  if (role.role) parts.push(role.role);
  if (role.end_date === null && role.start_date) parts.push(`since ${shortDate(role.start_date)}`);
  if (role.end_date !== null && role.end_date) parts.push(`until ${shortDate(role.end_date)}`);
  return parts.length > 0 ? parts.join(", ") : null;
}

const KIND_ORDER: Record<BrandRoute["kind"], number> = { works_there: 0, creator: 1, worked_there: 2 };

// `requesterUrl` is the signed-in user's main profile URL (getMe).
export async function findBrandRoutes(
  brands: BrandInput[],
  requesterUrl: string,
): Promise<BrandRoute[]> {
  const graph = await loadGraphFromSupabase(requesterUrl);
  const network = networkOf(graph);
  const urls = [...network.keys()];
  if (urls.length === 0) return [];

  const client = createAdminClient();
  if (client.err) throw client.val;
  const [rolesRes, peopleRes] = await Promise.all([
    client.val
      .from("person_roles")
      .select("profile_url, company, role, start_date, end_date")
      .in("profile_url", urls)
      .returns<RoleRow[]>(),
    client.val
      .from("people")
      .select("profile_url, name, info")
      .in("profile_url", urls)
      .returns<PersonRow[]>(),
  ]);
  if (rolesRes.error) throw rolesRes.error;
  if (peopleRes.error) throw peopleRes.error;

  function targetFor(brand: BrandInput | undefined): BrandRoute["target"] {
    if (!brand || !brand.contact.name) return null;
    return { name: brand.contact.name, profileUrl: brand.contact.profileUrl, role: brand.contact.role };
  }

  const routes: BrandRoute[] = [];
  const seen = new Set<string>();
  function add(route: BrandRoute) {
    const key = `${nameKey(route.brand)}|${route.via.profileUrl}|${route.kind}`;
    if (seen.has(key)) return;
    seen.add(key);
    routes.push(route);
  }

  for (const role of rolesRes.data ?? []) {
    const brand = brands.find((entry) => entry.brand && sameCompany(role.company, entry.brand));
    if (!brand) continue;
    add({
      brand: brand.brand!,
      brandUrl: brand.brandUrl,
      via: personOf(graph, role.profile_url),
      through: network.get(role.profile_url) ?? null,
      kind: role.end_date === null ? "works_there" : "worked_there",
      detail: roleDetail(role),
      postUrl: null,
      target: targetFor(brand),
    });
  }

  // Creators you know who already did a sponsored post, for any brand.
  for (const person of peopleRes.data ?? []) {
    const post = person.info?.sponsored_post;
    if (!post?.brand) continue;
    const brand = brands.find((entry) => entry.brand && sameCompany(post.brand!, entry.brand));
    add({
      brand: brand?.brand ?? post.brand,
      brandUrl: brand?.brandUrl ?? null,
      via: personOf(graph, person.profile_url),
      through: network.get(person.profile_url) ?? null,
      kind: "creator",
      detail: post.title ?? null,
      postUrl: post.url ?? null,
      target: targetFor(brand),
    });
  }

  // LinkedIn link, photo and name for everyone on a route.
  const people = new Map<string, PersonRow>();
  for (const person of peopleRes.data ?? []) people.set(person.profile_url, person);
  function withLinkedIn(person: WarmPerson): WarmPerson {
    const info = people.get(person.profileUrl)?.info;
    return {
      ...person,
      name: info?.linkedin_name || person.name,
      linkedinUrl: info?.linkedin_url || null,
      photoUrl: info?.stored_photo_url || null,
    };
  }
  for (const route of routes) {
    route.via = withLinkedIn(route.via);
    if (route.through) route.through = withLinkedIn(route.through);
  }

  routes.sort((a, b) => {
    const degree = Number(a.through !== null) - Number(b.through !== null);
    return degree || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.brand.localeCompare(b.brand);
  });
  return routes;
}

// Employers that don't sponsor creators. Skipped before research so no
// credits go on them.
const NOT_A_BRAND =
  /universit|college|school|gouvernement|government|election|club|corporation of the|city of|town of|institute|racing|rocketry|superintendent|health|wonderland/i;

export type NetworkCompany = {
  company: string;
  // Who you know there, current staff first.
  people: { name: string; current: boolean; friendOfFriend: boolean }[];
};

// The companies people you know (or their contacts) work or worked at:
// the brands worth checking for creator deals. Saved data only.
export async function networkCompanies(requesterUrl: string): Promise<NetworkCompany[]> {
  const graph = await loadGraphFromSupabase(requesterUrl);
  const network = networkOf(graph);
  const urls = [...network.keys()];
  if (urls.length === 0) return [];

  const client = createAdminClient();
  if (client.err) throw client.val;
  const roles = await client.val
    .from("person_roles")
    .select("profile_url, company, role, start_date, end_date")
    .in("profile_url", urls)
    .returns<RoleRow[]>();
  if (roles.error) throw roles.error;

  const byCompany = new Map<string, NetworkCompany>();
  for (const role of roles.data ?? []) {
    if (NOT_A_BRAND.test(role.company)) continue;
    const key = nameKey(role.company);
    let entry = byCompany.get(key);
    if (!entry) {
      entry = { company: role.company, people: [] };
      byCompany.set(key, entry);
    }
    const name = personOf(graph, role.profile_url).name;
    const current = role.end_date === null;
    const seen = entry.people.find((person) => person.name === name);
    if (seen) {
      seen.current = seen.current || current;
      continue;
    }
    entry.people.push({ name, current, friendOfFriend: network.get(role.profile_url) !== null });
  }

  // Companies where someone you know directly still works come first.
  function score(entry: NetworkCompany): number {
    let best = 0;
    for (const person of entry.people) {
      const value = (person.current ? 2 : 0) + (person.friendOfFriend ? 0 : 1);
      if (value > best) best = value;
    }
    return best;
  }
  const companies = [...byCompany.values()];
  companies.sort((a, b) => score(b) - score(a) || a.company.localeCompare(b.company));
  return companies;
}
