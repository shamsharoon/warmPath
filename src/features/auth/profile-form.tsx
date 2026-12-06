"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveProfileAction, type AuthFormState } from "./actions";
import type { Profile } from "./profile";

const initialState: AuthFormState = {};

export function ProfileForm({ profile }: { profile: Profile | null }) {
  const [state, action, saving] = useActionState(saveProfileAction, initialState);

  return (
    <form action={action} className="flex flex-col gap-4">
      <Field label="Your name" name="name" placeholder="Ada Lovelace" defaultValue={state.values?.name ?? profile?.name} required />
      <Field
        label="GitHub"
        name="githubUrl"
        placeholder="github.com/you"
        defaultValue={state.values?.githubUrl ?? profile?.githubUrl}
      />
      <Field
        label="LinkedIn"
        name="linkedinUrl"
        placeholder="linkedin.com/in/you"
        defaultValue={state.values?.linkedinUrl ?? profile?.linkedinUrl}
      />
      <Field
        label="Website (optional)"
        name="websiteUrl"
        placeholder="you.dev"
        defaultValue={state.values?.websiteUrl ?? profile?.websiteUrl}
      />

      {state.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}

      <Button type="submit" disabled={saving} className="mt-2">
        {saving ? "Saving…" : "Save and open my graph"}
      </Button>
    </form>
  );
}

function Field({
  label,
  name,
  placeholder,
  defaultValue,
  required,
}: {
  label: string;
  name: string;
  placeholder: string;
  defaultValue?: string | null;
  required?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={name}>{label}</Label>
      <Input
        id={name}
        name={name}
        placeholder={placeholder}
        defaultValue={defaultValue ?? ""}
        required={required}
        autoComplete="off"
      />
    </div>
  );
}
