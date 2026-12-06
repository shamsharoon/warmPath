import { loadGraphFromSupabase } from "@/features/graph/load-supabase";
import type { Graph } from "@/features/graph/types";
import { createAdminClient } from "@/lib/supabase/admin";

// Warm ways in to a brand, from people the user already knows (or one step
// further): someone who works or worked there, or a creator who has done a
// sponsored post for it. Reads only saved data: no research, no credits.

// Same owner as the stage's "personal" network (see graph-live.ts).
const REQUESTER = "https://github.com/vinceklw";

export type BrandInput = {
  brand: string | null;
  brandUrl: string | null;
  contact: { name: string | null; profileUrl: string | null; role: string | null };
};

export type WarmPerson = { name: string; profileUrl: string };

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

type PersonRow = { profile_url: string; name: string | null; info: { sponsored_post?: SponsoredPost } | null };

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

function roleDetail(role: RoleRow): string | null {
  const parts: string[] = [];
  if (role.role) parts.push(role.role);
  if (role.end_date === null && role.start_date) parts.push(`since ${role.start_date.slice(0, 7)}`);
  if (role.end_date !== null && role.end_date) parts.push(`until ${role.end_date.slice(0, 7)}`);
  return parts.length > 0 ? parts.join(", ") : null;
}

const KIND_ORDER: Record<BrandRoute["kind"], number> = { works_there: 0, creator: 1, worked_there: 2 };

export async function findBrandRoutes(brands: BrandInput[]): Promise<BrandRoute[]> {
  const graph = await loadGraphFromSupabase(REQUESTER);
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

  routes.sort((a, b) => {
    const degree = Number(a.through !== null) - Number(b.through !== null);
    return degree || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.brand.localeCompare(b.brand);
  });
  return routes;
}
