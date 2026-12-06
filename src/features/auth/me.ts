import { createClient } from "@/lib/supabase/server";
import { type Profile, profileFromMetadata, requesterFor } from "./profile";

export type Me = {
  userId: string;
  email: string | null;
  profile: Profile | null;
  // Who "you" is in the graph. Null until the user fills in /profile.
  requesterUrl: string | null;
};

export async function getMe(): Promise<Me | null> {
  // Only reads who's signed in; see createClient for why it never writes.
  const supabase = await createClient({ readOnly: true });
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user) return null;
  const profile = profileFromMetadata(user.user_metadata);
  return {
    userId: user.id,
    email: user.email ?? null,
    profile,
    requesterUrl: requesterFor(user.email, profile),
  };
}
