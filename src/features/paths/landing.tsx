"use client";

import { ArrowUp, Waypoints } from "lucide-react";
import { useEffect, useState } from "react";
import { Avatar } from "./avatar";
import { PathAvatar } from "./path-avatar";
import type { Person } from "./graph";

// Pre-interaction state: just the Path composer and a few people you can
// reach. Picking an avatar or sending a message opens the full stage.

const MAX_PICKS = 3;

export function Landing({
  owner,
  people,
  busy,
  onSend,
  onPickPerson,
  onViewGraph,
  onMapNetwork,
}: {
  owner: Person;
  people: Person[];
  busy: boolean;
  onSend: (text: string) => void;
  onPickPerson: (id: string) => void;
  onViewGraph: () => void;
  // Set while your network is still empty: researches it from your profile.
  onMapNetwork?: () => void;
}) {
  const [draft, setDraft] = useState("");

  useEffect(() => {
    const input = document.getElementById("landing-pill") as HTMLInputElement | null;
    input?.focus();
  }, []);

  function submit() {
    const text = draft.trim();
    if (!text || busy) return;
    onSend(text);
    setDraft("");
  }

  const picks = people.slice(0, MAX_PICKS);

  return (
    <div className="flex h-full flex-col items-center justify-start px-6 pt-[18vh] pb-16">
      <div className="flex w-full max-w-xl flex-col items-center gap-3">
        <PathAvatar className="mb-2 size-20" />
        <p className="text-[13px] font-medium text-muted-foreground">
          Ask Path who to introduce you to
        </p>

        <form
          className="w-full"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="path-composer" data-busy={busy || undefined}>
            <div className="flex items-center gap-2 rounded-[17px] bg-card h-14 pr-2 pl-5">
              <input
                id="landing-pill"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    submit();
                  }
                }}
                placeholder={`Who do you want to reach, ${owner.name.split(" ")[0]}?`}
                className="block flex-1 bg-transparent text-[15px] leading-none outline-none placeholder:text-muted-foreground"
                disabled={busy}
              />
              <button
                type="submit"
                disabled={!draft.trim() || busy}
                aria-label="Send"
                className="grid size-7 shrink-0 place-items-center rounded-full bg-brand text-brand-foreground transition-opacity hover:bg-brand/90 disabled:bg-foreground/10 disabled:text-foreground/40"
              >
                <ArrowUp className="size-4" />
              </button>
            </div>
          </div>
        </form>

        {picks.length > 0 ? (
          <>
            <p className="pt-10 text-[12px] font-medium tracking-wide text-muted-foreground uppercase">
              Or pick someone you already have a path to
            </p>
            <div className="flex flex-wrap items-start justify-center gap-6 pt-4">
              {picks.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => onPickPerson(person.id)}
                  className="group flex w-24 flex-col items-center gap-2 rounded-xl p-1 outline-none transition hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <Avatar
                    id={person.id}
                    name={person.name}
                    profileUrl={person.profileUrl}
                    size={64}
                  />
                  <span className="line-clamp-2 text-center text-[13px] leading-tight font-medium">
                    {person.name}
                  </span>
                </button>
              ))}
            </div>
          </>
        ) : null}

        {onMapNetwork ? (
          <div className="flex flex-col items-center gap-3 pt-10 text-center">
            <p className="max-w-sm text-[13px] text-muted-foreground">
              Your network is empty so far. Path can find the people you&apos;ve
              worked with from your GitHub and LinkedIn. It takes a few minutes.
            </p>
            <button
              type="button"
              onClick={onMapNetwork}
              disabled={busy}
              className="rounded-full bg-brand px-4 py-2 text-[13px] font-medium text-brand-foreground transition-colors hover:bg-brand/90 disabled:opacity-50"
            >
              Map my network
            </button>
          </div>
        ) : null}

        <button
          type="button"
          onClick={onViewGraph}
          className="mt-8 inline-flex items-center gap-1.5 rounded-full bg-foreground/[0.06] px-3.5 py-1.5 text-[13px] font-medium text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.1] hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand"
        >
          <Waypoints className="size-3.5" />
          View graph
        </button>
      </div>
    </div>
  );
}
