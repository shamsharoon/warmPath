import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAutumnClient } from "@/features/autumn/client";
import type { AutumnRow } from "@/features/autumn/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchPhoto, unavatarFor } from "./photo-check";

// Avatars show someone's LinkedIn photo first. The graph usually knows people
// by their GitHub, so:
//   1. Autumn finds each person's LinkedIn profile (and a photo link) once.
//      Marked with linkedin_lookup_at, found or not, so nobody costs credits
//      twice.
//   2. We fetch their LinkedIn photo once and copy it into Supabase storage
//      (bucket "avatars"), so pages load it from us: no rate limits, no
//      expiring links. Marked with photo_checked_at.
//   3. Names come from LinkedIn too: Autumn returns the name on their
//      LinkedIn, saved as linkedin_name and as people.name. A GitHub
//      username is only the fallback.
// Everything lives in people.info: linkedin_url, linkedin_name,
// autumn_photo_url, stored_photo_url. No LinkedIn photo means the avatar
// shows GitHub.

const MAX_LOOKUPS = 25;
// unavatar.io's free tier allows about 25 photos a day per server.
const MAX_PHOTO_FETCHES = 20;
const WAIT_SECONDS = 25;
const MAX_RUN_MS = 15 * 60 * 1000;
const BUCKET = "avatars";

type Info = Record<string, unknown>;
type PersonRow = { profile_url: string; name: string | null; info: Info | null };

export type PhotoLinks = Record<
  string,
  { linkedinUrl: string | null; photoUrl: string | null; linkedinName: string | null }
>;

// One run at a time per server: the page asks on every graph load.
let running: Promise<number> | null = null;

function text(info: Info | null, key: string): string | null {
  const value = info?.[key];
  return typeof value === "string" && value ? value : null;
}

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

function linkedInOf(person: PersonRow): string | null {
  return text(person.info, "linkedin_url") ?? (isLinkedInProfile(person.profile_url) ? person.profile_url : null);
}

// What avatars should use for these people, keyed by profile URL: the saved
// photo, or their LinkedIn while we haven't tried saving one yet.
export async function savedPhotoLinks(profileUrls: string[]): Promise<PhotoLinks> {
  const admin = createAdminClient();
  if (admin.err || profileUrls.length === 0) return {};
  const { data } = await admin.val
    .from("people")
    .select("profile_url, name, info")
    .in("profile_url", profileUrls)
    .returns<PersonRow[]>();
  return photoLinksFromRows(data ?? []);
}

// Same as savedPhotoLinks, from people rows already read.
export function photoLinksFromRows(rows: PersonRow[]): PhotoLinks {
  const out: PhotoLinks = {};
  for (const person of rows) {
    const photoUrl = text(person.info, "stored_photo_url");
    // Once we know there's no LinkedIn photo, don't ask unavatar again.
    const linkedinUrl = person.info?.photo_checked_at ? null : linkedInOf(person);
    const linkedinName = text(person.info, "linkedin_name");
    if (photoUrl || linkedinUrl || linkedinName) {
      out[person.profile_url] = { linkedinUrl, photoUrl, linkedinName };
    }
  }
  return out;
}

// Looks up and saves LinkedIn photos for everyone in `profileUrls` not done
// before. Returns how many people got something new, so the page knows to
// reload. Takes a few minutes when Autumn runs; costs credits once per person.
export function lookUpLinkedInPhotos(profileUrls: string[]): Promise<number> {
  running ??= run(profileUrls).finally(() => {
    running = null;
  });
  return running;
}

async function run(profileUrls: string[]): Promise<number> {
  const admin = createAdminClient();
  if (admin.err || profileUrls.length === 0) return 0;
  const db = admin.val;
  const order = new Map(profileUrls.map((url, index) => [url, index]));
  const load = async () => {
    const { data } = await db
      .from("people")
      .select("profile_url, name, info")
      .in("profile_url", profileUrls)
      .returns<PersonRow[]>();
    // Keep the caller's order: your own contacts first.
    return (data ?? []).sort((a, b) => (order.get(a.profile_url) ?? 0) - (order.get(b.profile_url) ?? 0));
  };

  const found = await findLinkedIns(db, await load());
  const stored = await storePhotos(db, await load());
  return found + stored;
}

async function findLinkedIns(db: SupabaseClient, people: PersonRow[]): Promise<number> {
  const client = getAutumnClient();
  if (client.err) return 0;
  const autumn = client.val;
  // Never looked up, or found on LinkedIn before we asked for names.
  const todo = people
    .filter(
      (person) =>
        !person.info?.linkedin_lookup_at ||
        (linkedInOf(person) && !person.info?.linkedin_name_checked_at) ||
        // Found on LinkedIn but Autumn gave no name: ask once more.
        (linkedInOf(person) && !text(person.info, "linkedin_name") && !person.info?.linkedin_name_retried_at),
    )
    .slice(0, MAX_LOOKUPS);
  if (todo.length === 0) return 0;

  const lines = [
    "For each person below, find their LinkedIn profile, their full name exactly as it appears on LinkedIn, and the URL of their LinkedIn profile photo.",
    "Return one row per person, with person_profile_url copied exactly as given.",
    "Only use a LinkedIn profile you are confident belongs to that same person; leave the columns empty otherwise.",
    "",
    ...todo.map((person) => {
      const linkedin = linkedInOf(person);
      const known = linkedin && linkedin !== person.profile_url ? ` (LinkedIn: ${linkedin})` : "";
      return `- ${person.name ?? "Unknown name"}: ${person.profile_url}${known}`;
    }),
  ];
  const started = await autumn.startTask({
    prompt: lines.join("\n"),
    schema: {
      person_profile_url: { type: "url", description: "The profile URL from the list, exactly as given." },
      linkedin_url: { type: "url", description: "Their LinkedIn profile URL (linkedin.com/in/...)." },
      linkedin_name: { type: "str", description: "Their full name as shown on their LinkedIn profile." },
      photo_url: { type: "url", description: "Direct image URL of their LinkedIn profile photo, if visible." },
    },
    schemaOrder: ["person_profile_url", "linkedin_url", "linkedin_name", "photo_url"],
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
    const linkedinName = row ? cell(row, "linkedin_name") : null;
    const photoUrl = row ? cell(row, "photo_url") : null;
    const info: Info = {
      ...(person.info ?? {}),
      linkedin_lookup_at: person.info?.linkedin_lookup_at ?? now,
      linkedin_name_checked_at: now,
    };
    if (person.info?.linkedin_name_checked_at) info.linkedin_name_retried_at = now;
    if (isLinkedInProfile(linkedinUrl) && !info.linkedin_url) info.linkedin_url = linkedinUrl.toLowerCase();
    if (photoUrl && /^https:\/\//.test(photoUrl) && !info.autumn_photo_url) info.autumn_photo_url = photoUrl;
    const update: Record<string, unknown> = { info };
    // The LinkedIn name wins over a GitHub username wherever names show.
    if (linkedinName && info.linkedin_url) {
      info.linkedin_name = linkedinName;
      update.name = linkedinName;
    }
    if (info.linkedin_url) found += 1;
    await db.from("people").update(update).eq("profile_url", person.profile_url);
  }
  console.log(`LinkedIn photos: Autumn looked up ${todo.length}, found ${found}.`);
  return found;
}

async function ensureBucket(db: SupabaseClient) {
  const existing = await db.storage.getBucket(BUCKET);
  if (existing.error) {
    await db.storage.createBucket(BUCKET, { public: true });
  }
}

async function storePhotos(db: SupabaseClient, people: PersonRow[]): Promise<number> {
  const todo = people.filter((person) => !person.info?.photo_checked_at && person.info?.linkedin_lookup_at);
  if (todo.length === 0) return 0;
  await ensureBucket(db);

  let fetches = 0;
  let stored = 0;
  for (const person of todo) {
    if (fetches >= MAX_PHOTO_FETCHES) break;
    const linkedin = linkedInOf(person);
    // The first run saved Autumn's photo link as photo_url.
    const autumnPhoto = text(person.info, "autumn_photo_url") ?? text(person.info, "photo_url");
    const sources = [autumnPhoto, linkedin ? unavatarFor(linkedin) : null].filter(
      (source): source is string => Boolean(source),
    );

    let photo = null;
    let retry = false;
    for (const source of sources) {
      if (source.includes("unavatar.io")) fetches += 1;
      const result = await fetchPhoto(source);
      if (result === "retry") {
        retry = true;
        continue;
      }
      if (result) {
        photo = result;
        break;
      }
    }

    const info: Info = { ...(person.info ?? {}) };
    if (photo) {
      const extension = photo.type === "image/png" ? "png" : photo.type === "image/webp" ? "webp" : "jpg";
      const path = `people/${createHash("sha1").update(person.profile_url).digest("hex")}.${extension}`;
      const upload = await db.storage
        .from(BUCKET)
        .upload(path, photo.bytes, { contentType: photo.type, upsert: true });
      if (upload.error) {
        console.error("LinkedIn photos: couldn't save a photo.", upload.error.message);
        continue;
      }
      const publicUrl = db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
      info.stored_photo_url = `${publicUrl}?v=${Date.now()}`;
      info.photo_checked_at = new Date().toISOString();
      stored += 1;
    } else if (!retry) {
      // No LinkedIn photo anywhere: the avatar shows GitHub from now on.
      info.photo_checked_at = new Date().toISOString();
    } else {
      continue;
    }
    await db.from("people").update({ info }).eq("profile_url", person.profile_url);
  }
  console.log(`LinkedIn photos: saved ${stored} of ${todo.length}.`);
  return stored;
}
