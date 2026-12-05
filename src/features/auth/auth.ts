import { Err, Ok, type Result } from "ts-results";
import { z } from "zod";
import { AuthError, InputError } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";

const credentialsSchema = z.object({
  email: z.email(),
  password: z.string().min(8),
});

export type Credentials = z.infer<typeof credentialsSchema>;

export function readCredentials(
  formData: FormData,
): Result<Credentials, InputError> {
  const credentials = credentialsSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!credentials.success) {
    return Err(
      new InputError(
        credentials.error,
        "Enter a valid email and a password of at least 8 characters.",
      ),
    );
  }

  return Ok(credentials.data);
}

export async function signIn(
  credentials: Credentials,
): Promise<Result<void, AuthError>> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(credentials);
  if (error) {
    return Err(new AuthError(error, "Wrong email or password."));
  }

  return Ok.EMPTY;
}

export async function signUp(
  credentials: Credentials,
  confirmUrl: string,
): Promise<Result<{ needsEmailConfirm: boolean }, AuthError>> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    ...credentials,
    options: { emailRedirectTo: confirmUrl },
  });
  if (error) {
    return Err(new AuthError(error, error.message));
  }

  // No session means the project requires email confirmation first.
  return Ok({ needsEmailConfirm: data.session === null });
}

export async function signOut(): Promise<Result<void, AuthError>> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut();
  if (error) {
    return Err(new AuthError(error, "Sign-out failed."));
  }

  return Ok.EMPTY;
}
