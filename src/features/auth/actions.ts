"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { readCredentials, signIn, signOut, signUp } from "./auth";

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

  redirect("/");
}

export async function signOutAction() {
  await signOut();
  redirect("/login");
}
