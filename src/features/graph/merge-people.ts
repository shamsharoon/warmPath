import type { PersonId } from "./types";

// The people table has one row per profile link, so one person can show up
// several times: their GitHub, their LinkedIn, their personal site, and the
// same LinkedIn saved as "ca.linkedin.com/in/x" and "linkedin.com/in/x/".
// Rows that share a LinkedIn profile (their own URL, or the linkedin_url
// research saved in info) are the same person and get merged into one.

export type PersonRow = {
  profile_url: string;
  name: string | null;
  info?: Record<string, unknown> | null;
};

// "linkedin.com/in/x" for any LinkedIn profile URL, else the URL without
// protocol, "www." or a trailing slash.
export function profileKey(url: string): string {
  const lower = url.trim().toLowerCase();
  const linkedin = lower.match(/linkedin\.com\/in\/([^/?#]+)/);
  if (linkedin) {
    let handle = linkedin[1];
    try {
      handle = decodeURIComponent(handle);
    } catch {}
    return `linkedin.com/in/${handle}`;
  }
  return lower.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#]+$/, "");
}

function keysOf(row: PersonRow): string[] {
  const keys = [profileKey(row.profile_url)];
  const linkedin = row.info?.linkedin_url;
  if (typeof linkedin === "string" && /linkedin\.com\/in\//i.test(linkedin)) {
    keys.push(profileKey(linkedin));
  }
  return keys;
}

// Every profile URL mapped to the one that stands for its person. The kept
// URL is the requester's own, else the one with the most relationships,
// else a GitHub link.
export function mergePeople(
  rows: PersonRow[],
  relationshipCount: Map<PersonId, number>,
  requesterId: PersonId,
): Map<PersonId, PersonId> {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let root = x;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(x, root);
    return root;
  };
  const union = (a: string, b: string) => {
    parent.set(find(a), find(b));
  };

  const ownerOfKey = new Map<string, PersonId>();
  for (const row of rows) {
    parent.set(row.profile_url, row.profile_url);
  }
  for (const row of rows) {
    for (const key of keysOf(row)) {
      const seen = ownerOfKey.get(key);
      if (seen) union(row.profile_url, seen);
      else ownerOfKey.set(key, row.profile_url);
    }
  }

  const groups = new Map<string, PersonId[]>();
  for (const row of rows) {
    const root = find(row.profile_url);
    const list = groups.get(root) ?? [];
    list.push(row.profile_url);
    groups.set(root, list);
  }

  const score = (url: PersonId) =>
    (url === requesterId ? 1_000_000 : 0) +
    (relationshipCount.get(url) ?? 0) * 10 +
    (url.includes("github.com/") ? 1 : 0);

  const canonical = new Map<PersonId, PersonId>();
  for (const members of groups.values()) {
    const kept = [...members].sort((a, b) => score(b) - score(a) || a.localeCompare(b))[0];
    for (const url of members) canonical.set(url, kept);
  }
  return canonical;
}
