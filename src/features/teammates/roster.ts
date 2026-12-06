import { z } from "zod";
import { normalizeProfileUrl } from "@/features/auth/profile";
import { profileKey } from "@/features/graph/merge-people";

export const ROSTER_LIMIT = 12;

const availabilitySchema = z.enum(["available", "unavailable", "unknown"]);

export function publicUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const url = URL.parse(value.trim());
  if (!url || !["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;
  const host = url.hostname;
  if (!/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/i.test(host) || /\.(?:local|localhost|test|invalid|internal)$/i.test(host)) return null;
  return url.href;
}

export function rosterProfileKey(url: string): string {
  const normalized = normalizeProfileUrl(url);
  if (!normalized) return url;
  const host = new URL(normalized).hostname;
  return /^(?:[a-z]{2}\.)?linkedin\.com$/i.test(host)
    ? profileKey(normalized)
    : normalized;
}

const attendeeSchema = z.object({
  name: z.string().trim().min(1).max(100),
  profileUrl: z.string().trim().max(500).transform((value) => {
    const url = publicUrl(value);
    return url ? normalizeProfileUrl(url) : null;
  }).pipe(z.string()),
  availability: availabilitySchema,
});

export const searchSchema = z.object({
  skill: z.string().trim().min(1, "Enter the skill or experience you need.").max(240, "Use 240 characters or fewer for the skill."),
  roster: z.string().max(10_000, "The roster is too long."),
  optedIn: z.boolean().refine((value) => value, "Confirm that the people on this roster opted in."),
});

export type SearchInput = z.input<typeof searchSchema>;
export type Attendee = z.output<typeof attendeeSchema>;

export function parseRoster(input: string): { attendees: Attendee[] } | { error: string } {
  const attendees: Attendee[] = [];
  const profiles = new Set<string>();
  for (const [index, raw] of input.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line) continue;
    const separator = line.includes("\t") ? "\t" : line.includes("|") ? "|" : ",";
    const fields = line.split(separator).map((field) => field.trim());
    const [name, profileUrl, status = ""] = fields;
    if (!attendees.length && /^name$/i.test(name) && /^(?:profile(?:[ _-]?url)?|url)$/i.test(profileUrl ?? "")) continue;
    const parsed = attendeeSchema.safeParse({ name, profileUrl, availability: status.toLowerCase() || "unknown" });
    if (fields.length > 3 || !parsed.success) {
      return { error: `Row ${index + 1} needs a name, a public profile URL, and an optional available, unavailable, or unknown status.` };
    }
    const key = rosterProfileKey(parsed.data.profileUrl);
    if (profiles.has(key)) return { error: `Row ${index + 1} repeats a profile already on the roster.` };
    profiles.add(key);
    attendees.push(parsed.data);
    if (attendees.length > ROSTER_LIMIT) return { error: `Use at most ${ROSTER_LIMIT} attendees per search.` };
  }
  return attendees.length ? { attendees } : { error: "Paste at least one attendee to search." };
}

export type Introduction = {
  names: string[];
  hops: { from: string; to: string; evidence: string | null; sourceUrl: string | null }[];
};

export type Teammate = Attendee & {
  evidence: string;
  sourceUrl: string;
  introduction: Introduction | null;
};
