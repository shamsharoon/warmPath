import { type Look, lookSchema } from "@/features/plaza/look";

// Client helper: send a headshot (a file, or a URL to an image or a LinkedIn
// profile) to /api/avatar/from-photo and get back a Look.

export async function lookFromPhoto(
  input: { file: File } | { url: string },
): Promise<{ look: Look } | { error: string }> {
  let response: Response;
  try {
    if ("file" in input) {
      const form = new FormData();
      form.append("file", input.file);
      response = await fetch("/api/avatar/from-photo", { method: "POST", body: form });
    } else {
      response = await fetch("/api/avatar/from-photo", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: input.url }),
      });
    }
  } catch {
    return { error: "Couldn't reach the server. Check your connection and try again." };
  }

  const body = (await response.json().catch(() => null)) as { look?: unknown; error?: unknown } | null;
  if (!response.ok || !body || body.look === undefined) {
    const error = typeof body?.error === "string" ? body.error : `Making a look failed (${response.status}).`;
    return { error };
  }
  const look = lookSchema.safeParse(body.look);
  if (!look.success) return { error: "The server sent back a look we can't draw." };
  return { look: look.data };
}
