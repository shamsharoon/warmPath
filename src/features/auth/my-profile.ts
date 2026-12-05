import { Err, Ok, type Result } from "ts-results";
import { z } from "zod";
import { DBError, type NotConnectedError } from "@/lib/errors";
import { createAdminClient } from "@/lib/supabase/admin";

// Who the signed-in user is in public: their name and main profile URL.
// Kept on the Supabase auth user (app_metadata, which only the server can
// write), so tools like find_brand_deals know "me" without asking again.

export type MyProfile = { name: string | null; profileUrl: string };

const myProfileSchema = z.object({
  name: z.string().nullable(),
  profileUrl: z.string(),
});

type Failure = DBError | NotConnectedError;

export async function getMyProfile(userId: string): Promise<Result<MyProfile | null, Failure>> {
  const client = createAdminClient();
  if (client.err) {
    return Err(client.val);
  }
  const found = await client.val.auth.admin.getUserById(userId);
  if (found.error) {
    return Err(new DBError(found.error, "Could not read the signed-in user."));
  }
  const parsed = myProfileSchema.safeParse(found.data.user.app_metadata?.public_profile);
  if (!parsed.success) {
    return Ok(null);
  }
  return Ok(parsed.data);
}

export async function saveMyProfile(
  userId: string,
  profile: MyProfile,
): Promise<Result<MyProfile, Failure>> {
  const client = createAdminClient();
  if (client.err) {
    return Err(client.val);
  }
  const saved = await client.val.auth.admin.updateUserById(userId, {
    app_metadata: { public_profile: profile },
  });
  if (saved.error) {
    return Err(new DBError(saved.error, "Could not save who you are."));
  }
  return Ok(profile);
}
