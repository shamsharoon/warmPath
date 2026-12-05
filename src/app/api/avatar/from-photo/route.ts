import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { z } from "zod";
import { lookFromImage, NoFaceError } from "@/features/avatar/photo";
import { fail, readJson, signedIn } from "@/features/practice/http";
import { PLAZA } from "@/lib/flags";

// POST a headshot, get back a Look built from our parts.
// Body: multipart form-data with `file`, or JSON `{ url }`. A URL may point
// at an image, or at a page with an og:image (a LinkedIn profile, say).

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 4;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

const urlBody = z.object({ url: z.string().trim().url().max(2048) });

type Image = { bytes: Uint8Array; mediaType: string };
type Got = { image: Image } | { error: string; status: number };

export async function POST(request: Request) {
  if (!PLAZA) return fail(404, "Not found.");
  if (!(await signedIn())) return fail(401, "Sign in first.");

  const isForm = (request.headers.get("content-type") ?? "").includes("multipart/form-data");
  const got = isForm ? await fromForm(request) : await fromJson(request);
  if ("error" in got) return fail(got.status, got.error);

  const look = await lookFromImage(got.image.bytes, got.image.mediaType);
  if (look.err) {
    if (look.val instanceof NoFaceError) return fail(422, look.val.message);
    console.error("[avatar] from-photo failed:", look.val.message);
    return fail(502, "Couldn't read that photo right now. Try again.");
  }
  return Response.json({ look: look.val });
}

async function fromForm(request: Request): Promise<Got> {
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return { error: "Send an image as `file`.", status: 400 };
  if (file.size === 0) return { error: "That file is empty.", status: 400 };
  if (file.size > MAX_BYTES) return { error: "Images must be 5 MB or smaller.", status: 413 };
  return checkImage(new Uint8Array(await file.arrayBuffer()));
}

async function fromJson(request: Request): Promise<Got> {
  const body = await readJson(request, urlBody);
  if (!body) return { error: "Send `{ url }` or a `file`.", status: 400 };
  try {
    return await fromUrl(new URL(body.url));
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Couldn't fetch that URL.";
    return { error: message, status: 400 };
  }
}

async function fromUrl(url: URL): Promise<Got> {
  const linkedIn = isLinkedInProfile(url);
  const { response, finalUrl } = await safeFetch(url, linkedIn ? "text/html" : "image/*,text/html;q=0.5");

  if (linkedIn && (response.status === 999 || finalUrl.pathname.includes("authwall"))) {
    await response.body?.cancel();
    return {
      error: "LinkedIn won't share this profile's photo without signing in. Save their headshot and upload it instead.",
      status: 422,
    };
  }
  if (!response.ok) {
    await response.body?.cancel();
    return { error: `That URL answered ${response.status}.`, status: 422 };
  }

  const type = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type === "text/html") {
    // A page: use its preview image (og:image), which is the profile photo
    // on LinkedIn and most profile pages.
    const html = new TextDecoder().decode(await readCapped(response, MAX_PAGE_BYTES));
    const found = previewImage(html, finalUrl);
    if (!found || (linkedIn && !isLinkedInPhoto(found))) {
      return {
        error: linkedIn
          ? "That LinkedIn profile has no public photo. Save their headshot and upload it instead."
          : "That page has no preview image. Link the image itself or upload it.",
        status: 422,
      };
    }
    const { response: imageResponse } = await safeFetch(found, "image/*");
    if (!imageResponse.ok) {
      await imageResponse.body?.cancel();
      return { error: `The page's image answered ${imageResponse.status}.`, status: 422 };
    }
    return readImage(imageResponse);
  }
  return readImage(response);
}

async function readImage(response: Response): Promise<Got> {
  const type = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type && !IMAGE_TYPES.includes(type) && type !== "application/octet-stream") {
    await response.body?.cancel();
    return { error: "That URL isn't a JPEG, PNG, WebP or GIF image.", status: 415 };
  }
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > MAX_BYTES) {
    await response.body?.cancel();
    return { error: "Images must be 5 MB or smaller.", status: 413 };
  }
  return checkImage(await readCapped(response, MAX_BYTES));
}

// Trust the bytes, not the label.
function checkImage(bytes: Uint8Array): Got {
  if (bytes.byteLength > MAX_BYTES) return { error: "Images must be 5 MB or smaller.", status: 413 };
  const mediaType = sniff(bytes);
  if (!mediaType) return { error: "Use a JPEG, PNG, WebP or GIF image.", status: 415 };
  return { image: { bytes, mediaType } };
}

function sniff(b: Uint8Array): string | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  const ascii = (start: number, end: number) => String.fromCharCode(...b.subarray(start, end));
  if (b.length >= 6 && ascii(0, 4) === "GIF8") return "image/gif";
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

// Reads at most `max` bytes; one byte more and it throws.
async function readCapped(response: Response, max: number): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      throw new Error(max === MAX_BYTES ? "Images must be 5 MB or smaller." : "That page is too large.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

// --- Fetching untrusted URLs -------------------------------------------------
// https only, no private hosts, redirects followed by hand and re-checked at
// every hop, one timeout for the whole chain. (DNS is checked before connect,
// so a rebinding host could still slip through; fine for this hackathon.)

async function safeFetch(start: URL, accept: string): Promise<{ response: Response; finalUrl: URL }> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublic(url);
    const response = await fetch(url, {
      redirect: "manual",
      signal,
      headers: { accept, "user-agent": "WarmPath/1.0 (avatar from photo)" },
    }).catch((cause: unknown) => {
      const timedOut = cause instanceof Error && (cause.name === "TimeoutError" || cause.name === "AbortError");
      throw new Error(timedOut ? "That URL took too long to answer." : "Couldn't reach that URL.");
    });
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel();
      url = new URL(location, url);
      continue;
    }
    return { response, finalUrl: url };
  }
  throw new Error("That URL redirects too many times.");
}

async function assertPublic(url: URL) {
  if (url.protocol !== "https:") throw new Error("Only https URLs are allowed.");
  if (url.username || url.password) throw new Error("URLs with credentials aren't allowed.");
  if (url.port && url.port !== "443") throw new Error("Only the standard https port is allowed.");
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    host === "localhost" ||
    /\.(localhost|local|internal|lan|home|test)$/.test(host) ||
    (!host.includes(".") && !isIP(host))
  ) {
    throw new Error("That host isn't allowed.");
  }
  const addresses = isIP(host)
    ? [host]
    : await lookup(host, { all: true, verbatim: true })
        .then((list) => list.map((entry) => entry.address))
        .catch(() => {
          throw new Error("Couldn't find that host.");
        });
  if (addresses.length === 0 || addresses.some(isPrivate)) throw new Error("That host isn't allowed.");
}

function isPrivate(address: string): boolean {
  const ip = address.toLowerCase();
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) || // CGNAT
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (ip === "::" || ip === "::1") return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (mapped) return isPrivate(mapped[1]);
  if (ip.startsWith("::ffff:") || ip.startsWith("64:ff9b:")) return true; // hex-mapped / NAT64: refuse
  return /^(fc|fd|fe[89ab]|ff)/.test(ip); // unique local, link-local, multicast
}

// --- Pages with a preview image ---------------------------------------------

function isLinkedInProfile(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return (host === "linkedin.com" || host.endsWith(".linkedin.com")) && /^\/in\/[^/]+/.test(url.pathname);
}

// Real profile photos live on media.licdn.com; static.licdn.com serves the
// generic placeholder and logo.
function isLinkedInPhoto(url: URL): boolean {
  return url.hostname === "media.licdn.com" || url.hostname.endsWith(".media.licdn.com");
}

function previewImage(html: string, base: URL): URL | null {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = attr(tag, "property") ?? attr(tag, "name");
    if (!key || !/^(og:image(:secure_url|:url)?|twitter:image(:src)?)$/i.test(key)) continue;
    const content = attr(tag, "content");
    if (!content) continue;
    try {
      return new URL(decodeEntities(content), base);
    } catch {
      // Try the next tag.
    }
  }
  return null;
}

function attr(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag);
  return match ? (match[2] ?? match[3]) : null;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}
