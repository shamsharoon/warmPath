import { z } from "zod";

// Who a signed-in user is in the graph. Kept in their Supabase user_metadata
// (small, so the session cookie stays small), filled in on /profile.
// The graph keys people by profile URL, so the main one is how Path finds
// "you": GitHub first, then LinkedIn, then a personal site.

// The kinds of introductions a user says they welcome. Shown to anyone
// routing through them so Path never implies consent that was not given.
// Not enforced in ranking yet — the opt-in is a declaration, not a filter.
export const INTRO_KINDS = ["career", "technical", "founder", "sponsorship"] as const;
export type IntroKind = (typeof INTRO_KINDS)[number];

export const INTRO_KIND_LABELS: Record<IntroKind, string> = {
  career: "Career intros",
  technical: "Technical advice",
  founder: "Founder-to-founder",
  sponsorship: "Brand / sponsorship",
};

export type Profile = {
  name: string;
  githubUrl: string | null;
  linkedinUrl: string | null;
  websiteUrl: string | null;
  introsOpenTo: IntroKind[];
};

// Same shape the people table uses: https, lower case, no "www.", no
// trailing slash, no query.
export function normalizeProfileUrl(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const path = url.pathname.replace(/\/+$/, "");
    return `https://${host}${path}`.toLowerCase();
  } catch {
    return null;
  }
}

const optionalUrl = (host: RegExp, message: string) =>
  z
    .string()
    .transform((value) => normalizeProfileUrl(value))
    .refine((value) => value === null || host.test(new URL(value).hostname), message);

export const profileFormSchema = z
  .object({
    name: z.string().trim().min(1, "Enter your name."),
    githubUrl: optionalUrl(/(^|\.)github\.com$/, "That GitHub link doesn't look right."),
    linkedinUrl: optionalUrl(/(^|\.)linkedin\.com$/, "That LinkedIn link doesn't look right."),
    websiteUrl: optionalUrl(/./, "That website link doesn't look right."),
    introsOpenTo: z.array(z.enum(INTRO_KINDS)).default([]),
  })
  .refine((p) => p.githubUrl || p.linkedinUrl || p.websiteUrl, {
    message: "Add at least one link so Path can find your network.",
  });

function introsFromMetadata(raw: unknown): IntroKind[] {
  if (!Array.isArray(raw)) return [];
  const out: IntroKind[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    if ((INTRO_KINDS as readonly string[]).includes(entry)) {
      out.push(entry as IntroKind);
    }
  }
  return out;
}

export function profileFromMetadata(meta: unknown): Profile | null {
  if (!meta || typeof meta !== "object") return null;
  const m = meta as Record<string, unknown>;
  const str = (key: string) => (typeof m[key] === "string" && m[key] ? (m[key] as string) : null);
  const name = str("name");
  const profile: Profile = {
    name: name ?? "",
    githubUrl: str("github_url"),
    linkedinUrl: str("linkedin_url"),
    websiteUrl: str("website_url"),
    introsOpenTo: introsFromMetadata(m.intros_open_to),
  };
  return mainProfileUrl(profile) ? profile : null;
}

export function profileToMetadata(profile: Profile) {
  return {
    name: profile.name,
    github_url: profile.githubUrl,
    linkedin_url: profile.linkedinUrl,
    website_url: profile.websiteUrl,
    intros_open_to: profile.introsOpenTo,
  };
}

export function mainProfileUrl(profile: Profile): string | null {
  return profile.githubUrl ?? profile.linkedinUrl ?? profile.websiteUrl;
}

// Everyone on the team shares this account under `pnpm dev`.
export const DEV_EMAIL = "dev@warmpath.test";

// The shared dev account has no profile of its own; it keeps looking at
// Vincent's network, like before accounts had profiles.
export const DEV_REQUESTER_URL = "https://github.com/vinceklw";

export function displayNameFor(email: string | null | undefined, profile: Profile | null) {
  if (profile?.name) return profile.name;
  return email === DEV_EMAIL ? "Vincent Wong" : null;
}

// Who "you" is in the graph. Null until the user fills in /profile.
export function requesterFor(email: string | null | undefined, profile: Profile | null) {
  if (profile) return mainProfileUrl(profile);
  return email === DEV_EMAIL ? DEV_REQUESTER_URL : null;
}
