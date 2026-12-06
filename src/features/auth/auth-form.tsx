"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signInAction, signUpAction, type AuthFormState } from "./actions";

const initialState: AuthFormState = {};

export function AuthForm() {
  const [signInState, signInFormAction, isSigningIn] = useActionState(
    signInAction,
    initialState,
  );
  const [signUpState, signUpFormAction, isSigningUp] = useActionState(
    signUpAction,
    initialState,
  );

  const isPending = isSigningIn || isSigningUp;
  const error = signInState.error ?? signUpState.error;
  const message = signUpState.message;
  // Keep the typed email after a failed submit (React clears the form).
  const typedEmail = signInState.values?.email ?? signUpState.values?.email ?? "";

  return (
    <form className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={typedEmail}
          required
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          minLength={8}
          required
        />
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {message && <p className="text-sm text-muted-foreground">{message}</p>}

      <div className="flex gap-2">
        <Button type="submit" formAction={signInFormAction} disabled={isPending}>
          Sign in
        </Button>
        <Button
          type="submit"
          variant="outline"
          formAction={signUpFormAction}
          disabled={isPending}
        >
          Create account
        </Button>
      </div>
    </form>
  );
}
