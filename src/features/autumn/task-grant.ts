import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const grantSchema = z.object({
  taskId: z.string().min(1),
  userId: z.string(),
  inputHash: z.string(),
  expires: z.number(),
});

const SEARCH_LIFETIME_MS = 30 * 60 * 1000;
type GrantInput = Omit<z.infer<typeof grantSchema>, "expires">;
type Purpose = "brand-search" | "skill-search" | "teammate-search";

function sign(payload: string, key: string, purpose: Purpose) {
  return createHmac("sha256", key).update(`warm-path:${purpose}:`).update(payload).digest();
}

export function createTaskGrant(grant: GrantInput, key: string, purpose: Purpose) {
  const payload = Buffer.from(JSON.stringify({ ...grant, expires: Date.now() + SEARCH_LIFETIME_MS })).toString("base64url");
  return `${payload}.${sign(payload, key, purpose).toString("hex")}`;
}

export function readTaskGrant(token: string, key: string, purpose: Purpose) {
  if (typeof token !== "string" || token.length > 2_000) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !/^[a-f0-9]{64}$/.test(parts[1])) return null;
  const [payload, signature] = parts;
  if (!timingSafeEqual(sign(payload, key, purpose), Buffer.from(signature, "hex"))) return null;
  try {
    const parsed = grantSchema.safeParse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
    return parsed.success && parsed.data.expires > Date.now() ? parsed.data : null;
  } catch {
    return null;
  }
}
