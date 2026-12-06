"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveProfileAction, type AuthFormState } from "./actions";
import { INTRO_KIND_LABELS, INTRO_KINDS, type IntroKind, type Profile } from "./profile";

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

      <IntroPreferences selected={profile?.introsOpenTo ?? []} />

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

// Lightweight consent surface. Lets the user say which kinds of intros they
// welcome through them; Path shows this to anyone routing through them so
// it never implies consent that was not given. Ranking does not yet enforce
// these — this is a declaration, not a filter.
function IntroPreferences({ selected }: { selected: IntroKind[] }) {
  return (
    <div className="flex flex-col gap-2">
      <Label>Open to intros for</Label>
      <p className="text-[12px] text-muted-foreground">
        Tell Path which kinds of asks you welcome. Anyone routing through you sees this.
      </p>
      <div className="flex flex-col gap-1.5">
        {INTRO_KINDS.map((kind) => (
          <label
            key={kind}
            className="flex items-center gap-2.5 rounded-md border border-foreground/10 px-3 py-2 text-[13px] hover:border-foreground/25"
          >
            <input
              type="checkbox"
              name="introsOpenTo"
              value={kind}
              defaultChecked={selected.includes(kind)}
              className="size-4 accent-brand"
            />
            {INTRO_KIND_LABELS[kind]}
          </label>
        ))}
      </div>
    </div>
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
