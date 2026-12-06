"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEV_LOGIN_OFF_COOKIE } from "@/lib/supabase/dev-login";
import { createClient } from "@/lib/supabase/server";
import { readCredentials, signIn, signOut, signUp } from "./auth";
import { mainProfileUrl, profileFormSchema, profileToMetadata } from "./profile";

export type AuthFormState = { error?: string; message?: string };

export async function signInAction(
  _state: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const credentials = readCredentials(formData);
  if (credentials.err) {
    return { error: credentials.val.message };
  }

  const result = await signIn(credentials.val);
  if (result.err) {
    return { error: result.val.message };
  }

  redirect("/");
}

export async function signUpAction(
  _state: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const credentials = readCredentials(formData);
  if (credentials.err) {
    return { error: credentials.val.message };
  }

  const origin = (await headers()).get("origin") ?? "";
  const result = await signUp(credentials.val, `${origin}/auth/callback`);
  if (result.err) {
    return { error: result.val.message };
  }

  if (result.val.needsEmailConfirm) {
    return { message: "Check your email to confirm your account." };
  }

  // New accounts start by telling Path who they are.
  redirect("/profile");
}

export async function signOutAction() {
  await signOut();
  // Under `pnpm dev`, keeps the proxy from signing you straight back in as
  // the shared dev account. Harmless in builds, where that never happens.
  (await cookies()).set(DEV_LOGIN_OFF_COOKIE, "off", {
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
    sameSite: "lax",
  });
  redirect("/login");
}

export async function saveProfileAction(
  _state: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const parsed = profileFormSchema.safeParse({
    name: formData.get("name") ?? "",
    githubUrl: formData.get("githubUrl") ?? "",
    linkedinUrl: formData.get("linkedinUrl") ?? "",
    websiteUrl: formData.get("websiteUrl") ?? "",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check your links." };
  }
  const profile = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ data: profileToMetadata(profile) });
  if (error) {
    return { error: "Couldn't save your profile. Try again." };
  }
  // A new token carries the new links, so anything reading the session
  // (like the agent) sees them right away.
  await supabase.auth.refreshSession();

  // Put you in the graph so routes start from you. Keeps any researched
  // details already saved for that profile.
  const profileUrl = mainProfileUrl(profile);
  const admin = createAdminClient();
  if (profileUrl && admin.ok) {
    const db = admin.val;
    await db.from("people").upsert({ profile_url: profileUrl, name: profile.name });
    // Your LinkedIn is known, so everyone sees your LinkedIn photo and
    // Autumn never pays to look you up (src/features/paths/linkedin-photos.ts).
    if (profile.linkedinUrl) {
      const { data } = await db.from("people").select("info").eq("profile_url", profileUrl).maybeSingle();
      const saved = (data?.info as Record<string, unknown> | null) ?? {};
      const info: Record<string, unknown> = {
        ...saved,
        linkedin_url: profile.linkedinUrl,
        linkedin_lookup_at: new Date().toISOString(),
        // Your own name is the one to show; Autumn needn't look it up.
        linkedin_name: profile.name,
        linkedin_name_checked_at: new Date().toISOString(),
      };
      // A different LinkedIn means a different photo: fetch it again.
      if (saved.linkedin_url !== profile.linkedinUrl) {
        delete info.photo_checked_at;
        delete info.stored_photo_url;
      }
      await db.from("people").update({ info }).eq("profile_url", profileUrl);
    }
  }

  redirect("/");
}
