import { getAutumnClient } from "@/features/autumn/client";
import type { AutumnRow } from "@/features/autumn/types";
import { createAdminClient } from "@/lib/supabase/admin";

// Avatars show someone's LinkedIn photo first. The graph usually knows people
// by their GitHub, so Autumn finds each person's LinkedIn profile and photo
// once, and we save both in people.info (linkedin_url, photo_url). Everyone
// looked up gets linkedin_lookup_at, found or not, so nobody costs credits
// twice.

const MAX_PEOPLE = 25;
const WAIT_SECONDS = 25;
const MAX_RUN_MS = 15 * 60 * 1000;

type PersonRow = {
  profile_url: string;
  name: string | null;
  info: Record<string, unknown> | null;
};

export type PhotoLinks = Record<string, { linkedinUrl: string | null; photoUrl: string | null }>;

// One task at a time per server: the page asks on every graph load.
let running: Promise<number> | null = null;

function cell(row: AutumnRow, column: string): string | null {
  const value = row.cells[column];
  if (typeof value !== "string" || !value.trim()) return null;
  return value.trim();
}

function sameProfile(a: string, b: string) {
  const clean = (url: string) =>
    url.toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "");
  return clean(a) === clean(b);
}

function isLinkedInProfile(url: string | null): url is string {
  return Boolean(url && /linkedin\.com\/in\//i.test(url));
}

// Saved LinkedIn links and photos for these people, keyed by profile URL.
export async function savedPhotoLinks(profileUrls: string[]): Promise<PhotoLinks> {
  const admin = createAdminClient();
  if (admin.err || profileUrls.length === 0) return {};
  const { data } = await admin.val
    .from("people")
    .select("profile_url, info")
    .in("profile_url", profileUrls)
    .returns<{ profile_url: string; info: Record<string, unknown> | null }[]>();
  const out: PhotoLinks = {};
  for (const row of data ?? []) {
    const linkedinUrl = typeof row.info?.linkedin_url === "string" ? row.info.linkedin_url : null;
    const photoUrl = typeof row.info?.photo_url === "string" ? row.info.photo_url : null;
    if (linkedinUrl || photoUrl) out[row.profile_url] = { linkedinUrl, photoUrl };
  }
  return out;
}

// Looks up everyone in `profileUrls` not looked up before. Returns how many
// people got a LinkedIn link or photo. Takes a few minutes; costs credits.
export function lookUpLinkedInPhotos(profileUrls: string[]): Promise<number> {
  running ??= run(profileUrls).finally(() => {
    running = null;
  });
  return running;
}

async function run(profileUrls: string[]): Promise<number> {
  const admin = createAdminClient();
  const client = getAutumnClient();
  if (admin.err || client.err || profileUrls.length === 0) return 0;
  const db = admin.val;
  const autumn = client.val;

  const { data } = await db
    .from("people")
    .select("profile_url, name, info")
    .in("profile_url", profileUrls)
    .returns<PersonRow[]>();
  const todo = (data ?? [])
    .filter((person) => !person.info?.linkedin_lookup_at)
    .slice(0, MAX_PEOPLE);
  if (todo.length === 0) return 0;

  const lines = [
    "For each person below, find their LinkedIn profile and the URL of their LinkedIn profile photo.",
    "Return one row per person, with person_profile_url copied exactly as given.",
    "Only use a LinkedIn profile you are confident belongs to that same person; leave the columns empty otherwise.",
    "",
    ...todo.map((person) => `- ${person.name ?? "Unknown name"}: ${person.profile_url}`),
  ];
  const started = await autumn.startTask({
    prompt: lines.join("\n"),
    schema: {
      person_profile_url: { type: "url", description: "The profile URL from the list, exactly as given." },
      linkedin_url: { type: "url", description: "Their LinkedIn profile URL (linkedin.com/in/...)." },
      photo_url: {
        type: "url",
        description: "Direct image URL of their LinkedIn profile photo (media.licdn.com), if visible.",
      },
    },
    schemaOrder: ["person_profile_url", "linkedin_url", "photo_url"],
    targetCount: todo.length,
  });
  if (started.err) {
    console.error("LinkedIn photos: couldn't start Autumn.", started.val.message);
    return 0;
  }
  const taskId = started.val.taskId;

  const startedAt = Date.now();
  for (;;) {
    const state = await autumn.getState(taskId, WAIT_SECONDS);
    if (state.err) {
      console.error("LinkedIn photos: Autumn check failed.", state.val.message);
      return 0;
    }
    if (state.val.done) {
      if (state.val.state !== "completed") {
        console.error("LinkedIn photos: Autumn", state.val.state, state.val.error);
        return 0;
      }
      break;
    }
    if (Date.now() - startedAt > MAX_RUN_MS) {
      await autumn.stopTask(taskId);
      return 0;
    }
  }

  const rows: AutumnRow[] = [];
  let cursor: string | null = null;
  for (;;) {
    const page = await autumn.getRows(taskId, cursor);
    if (page.err) break;
    rows.push(...page.val.rows);
    if (!page.val.nextCursor || page.val.rows.length === 0) break;
    cursor = page.val.nextCursor;
  }

  const now = new Date().toISOString();
  let found = 0;
  for (const person of todo) {
    const row = rows.find((candidate) => {
      const url = cell(candidate, "person_profile_url");
      return url !== null && sameProfile(url, person.profile_url);
    });
    const linkedinUrl = row ? cell(row, "linkedin_url") : null;
    const photoUrl = row ? cell(row, "photo_url") : null;
    const info: Record<string, unknown> = { ...(person.info ?? {}), linkedin_lookup_at: now };
    if (isLinkedInProfile(linkedinUrl)) info.linkedin_url = linkedinUrl.toLowerCase();
    if (photoUrl && /^https:\/\//.test(photoUrl)) info.photo_url = photoUrl;
    if (info.linkedin_url || info.photo_url) found += 1;
    await db.from("people").update({ info }).eq("profile_url", person.profile_url);
  }
  console.log(`LinkedIn photos: looked up ${todo.length}, found ${found}.`);
  return found;
}
