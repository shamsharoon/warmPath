"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEV_LOGIN_OFF_COOKIE } from "@/lib/supabase/dev-login";
import { createClient } from "@/lib/supabase/server";
import { readCredentials, signIn, signOut, signUp } from "./auth";
import { mainProfileUrl, profileFormSchema, profileToMetadata } from "./profile";

// `values` sends back what was typed, so a failed submit doesn't clear the
// form (React resets a form after its action runs).
export type AuthFormState = {
  error?: string;
  message?: string;
  values?: Record<string, string>;
};

function typedValues(formData: FormData, names: string[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const name of names) {
    const value = formData.get(name);
    values[name] = typeof value === "string" ? value : "";
  }
  return values;
}

export async function signInAction(
  _state: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const values = typedValues(formData, ["email"]);
  const credentials = readCredentials(formData);
  if (credentials.err) {
    return { error: credentials.val.message, values };
  }

  const result = await signIn(credentials.val);
  if (result.err) {
    return { error: result.val.message, values };
  }

  redirect("/");
}

export async function signUpAction(
  _state: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const values = typedValues(formData, ["email"]);
  const credentials = readCredentials(formData);
  if (credentials.err) {
    return { error: credentials.val.message, values };
  }

  const origin = (await headers()).get("origin") ?? "";
  const result = await signUp(credentials.val, `${origin}/auth/callback`);
  if (result.err) {
    return { error: result.val.message, values };
  }

  if (result.val.needsEmailConfirm) {
    return { message: "Check your email to confirm your account.", values };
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
  const values = typedValues(formData, ["name", "githubUrl", "linkedinUrl", "websiteUrl"]);
  // Which intro kinds the user has opted in to. Checkboxes return one entry
  // per ticked box; absent means empty array (no intros accepted).
  const introsOpenTo = formData.getAll("introsOpenTo").filter((v): v is string => typeof v === "string");
  const parsed = profileFormSchema.safeParse({ ...values, introsOpenTo });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check your links.", values };
  }
  const profile = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ data: profileToMetadata(profile) });
  if (error) {
    return { error: "Couldn't save your profile. Try again.", values };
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
