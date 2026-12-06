"use client";

import { ArrowUp, Handshake, Waypoints } from "lucide-react";

// Brand marks (lucide-react dropped these in newer versions). All 16x16.
const LinkedInIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
    <path d="M20.5 2h-17A1.5 1.5 0 002 3.5v17A1.5 1.5 0 003.5 22h17a1.5 1.5 0 001.5-1.5v-17A1.5 1.5 0 0020.5 2zM8 19H5V8h3v11zM6.5 6.75A1.75 1.75 0 118.25 5 1.75 1.75 0 016.5 6.75zM19 19h-3v-5.6c0-1.33-.47-2.24-1.67-2.24a1.81 1.81 0 00-1.69 1.21 2.25 2.25 0 00-.11.8V19h-3V8h3v1.3a3 3 0 012.7-1.5c2 0 3.46 1.3 3.46 4.1V19z" />
  </svg>
);
const GithubIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
    <path d="M12 2a10 10 0 00-3.16 19.49c.5.09.68-.22.68-.48 0-.24-.01-.87-.01-1.7-2.78.6-3.37-1.34-3.37-1.34-.46-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.89 1.53 2.34 1.09 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.56-1.11-4.56-4.94 0-1.09.39-1.98 1.03-2.68-.1-.26-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02A9.56 9.56 0 0112 6.84c.85 0 1.71.11 2.51.33 1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.39.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.86 0 1.34-.01 2.42-.01 2.75 0 .27.18.58.69.48A10 10 0 0012 2z" />
  </svg>
);
const XIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { Avatar, firstPhotoFor } from "./avatar";
import { PathAvatar } from "./path-avatar";
import type { Person } from "./graph";

// Pre-interaction state: just the Path composer and a few people you can
// reach. Picking an avatar or sending a message opens the full stage.

const MAX_PICKS = 3;
// Longest we hold the people back waiting for their photos.
const PHOTO_WAIT_MS = 900;
const EASE = [0.2, 0.7, 0.2, 1] as const;

// Loads each photo into the browser cache; settles either way.
function preload(url: string) {
  return new Promise<void>((resolve) => {
    const image = new Image();
    image.referrerPolicy = "no-referrer";
    image.onload = () => resolve();
    image.onerror = () => resolve();
    image.src = url;
  });
}

export function Landing({
  owner,
  people,
  loading = false,
  busy,
  onSend,
  onPickPerson,
  onViewGraph,
  onMapNetwork,
}: {
  owner: Person;
  people: Person[];
  // Your network is still on its way from the server.
  loading?: boolean;
  busy: boolean;
  onSend: (text: string) => void;
  onPickPerson: (id: string) => void;
  onViewGraph: () => void;
  // Set while your network is still empty: researches it from your profile.
  onMapNetwork?: () => void;
}) {
  const [draft, setDraft] = useState("");
  // All three sources lit by default — Path spreads out across everything
  // unless the user narrows the search by toggling one off.
  const [sources, setSources] = useState<Record<"linkedin" | "x" | "github", boolean>>({
    linkedin: true,
    x: true,
    github: true,
  });

  // Inline ghost completion. Matches the last typed word against any word
  // in a network person's name. Shows the rest of the name as ghost text
  // right inside the pill. Tab or Right-arrow accepts.
  const lastSpace = draft.lastIndexOf(" ");
  const lastToken = draft.slice(lastSpace + 1);
  const q = lastToken.trim().toLowerCase();
  let ghost = ""; // suffix to append after the current input.
  let matchedName = ""; // full name that owns the suggestion.
  if (q.length >= 1 && !busy) {
    for (const person of people) {
      const name = person.name?.trim();
      if (!name) continue;
      const words = name.split(/\s+/);
      const idx = words.findIndex((w) => w.toLowerCase().startsWith(q));
      if (idx < 0) continue;
      const rest = words.slice(idx).join(" ").slice(q.length);
      if (rest.length === 0) continue;
      ghost = rest;
      matchedName = name;
      break;
    }
  }
  const acceptGhost = () => {
    if (!matchedName || busy) return;
    setDraft(draft + ghost);
  };

  useEffect(() => {
    const input = document.getElementById("landing-pill") as HTMLInputElement | null;
    input?.focus();
  }, []);

  function submit() {
    const text = draft.trim();
    if (!text || busy) return;
    // If the user narrowed the search by turning any source off, append a
    // hint the agent can pick up (its instructions pass it through to
    // Autumn's probe brief).
    const enabled = (["linkedin", "x", "github"] as const)
      .filter((key) => sources[key])
      .map((key) => (key === "x" ? "X" : key === "github" ? "GitHub" : "LinkedIn"));
    const narrowed = enabled.length > 0 && enabled.length < 3;
    const message = narrowed
      ? `${text} (search: ${enabled.join(", ")} only)`
      : text;
    onSend(message);
    setDraft("");
  }

  const picks = people.slice(0, MAX_PICKS);

  // The people show up together, once their photos are in (or after a
  // short wait), instead of popping in one by one.
  const picksKey = picks.map((person) => person.id).join("|");
  const [readyKey, setReadyKey] = useState<string | null>(null);
  useEffect(() => {
    if (loading || !picksKey) return;
    let cancelled = false;
    const urls = picks
      .map((person) => firstPhotoFor(person.id, person.profileUrl))
      .filter((url): url is string => Boolean(url));
    Promise.race([
      Promise.all(urls.map(preload)),
      new Promise((resolve) => setTimeout(resolve, PHOTO_WAIT_MS)),
    ]).then(() => {
      if (!cancelled) setReadyKey(picksKey);
    });
    return () => {
      cancelled = true;
    };
    // picks is derived from picksKey's people.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, picksKey]);
  const showPeople = !loading && picks.length > 0 && readyKey === picksKey;
  const waiting = loading || (picks.length > 0 && !showPeople);

  return (
    <div className="flex h-full flex-col items-center justify-start overflow-hidden px-6 pt-[14vh] pb-6">
      <div className="flex w-full max-w-xl flex-col items-center gap-3">
        <PathAvatar className="mb-2 size-20" />
        <p className="text-[13px] font-medium text-muted-foreground">
          Ask Path who to introduce you to
        </p>

        <div className="relative z-20 mb-3 flex items-center gap-3">
          {[
            { key: "linkedin" as const, Icon: LinkedInIcon, label: "Search LinkedIn" },
            { key: "x" as const, Icon: XIcon, label: "Search X" },
            { key: "github" as const, Icon: GithubIcon, label: "Search GitHub" },
          ].map(({ key, Icon, label }) => {
            const on = sources[key];
            // The last-lit source can't be turned off — otherwise Path has
            // nowhere to search. Cursor + title hint at why.
            const lastLit = on && Object.values(sources).filter(Boolean).length === 1;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  if (lastLit) return;
                  setSources((prev) => ({ ...prev, [key]: !prev[key] }));
                }}
                aria-pressed={on}
                aria-label={label}
                title={lastLit ? `${label} (keep at least one source on)` : label}
                className={`relative z-20 grid size-12 place-items-center rounded-full transition-all active:scale-[0.95] ${
                  on
                    ? `liquid-purple text-white shadow-[0_2px_10px_-2px_rgb(99_85_255_/_0.6)] ${
                        lastLit ? "cursor-not-allowed" : "cursor-pointer"
                      }`
                    : "cursor-pointer bg-foreground/[0.06] text-foreground/40 hover:bg-foreground/[0.12] hover:text-foreground/70"
                }`}
              >
                <Icon className="size-[18px]" />
              </button>
            );
          })}
        </div>

        <form
          className="w-full"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="path-composer" data-busy={busy || undefined}>
            <div className="flex items-center gap-2 rounded-[17px] bg-card h-14 pr-2 pl-5">
              <div className="relative flex-1">
                {/* Ghost text layer behind the input. Same font metrics so
                    letters line up; typed portion is transparent so it
                    doesn't double up on the real input. */}
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 flex items-center text-[15px] leading-none"
                >
                  <span className="text-transparent">{draft}</span>
                  {ghost ? (
                    <span className="text-muted-foreground/70">{ghost}</span>
                  ) : null}
                </div>
                <input
                  id="landing-pill"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if ((event.key === "Tab" || event.key === "ArrowRight") && ghost) {
                      // Right-arrow should only accept when the caret is at the
                      // end — otherwise the user is just navigating within text.
                      if (event.key === "ArrowRight") {
                        const el = event.currentTarget;
                        if (el.selectionStart !== draft.length) return;
                      }
                      event.preventDefault();
                      acceptGhost();
                      return;
                    }
                    if (event.key === "Enter") {
                      event.preventDefault();
                      submit();
                    }
                  }}
                  placeholder={`Who do you want to reach, ${owner.name.split(" ")[0]}?`}
                  className="relative block w-full bg-transparent text-[15px] leading-none outline-none placeholder:text-muted-foreground"
                  disabled={busy}
                  autoComplete="off"
                />
              </div>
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

        <div className="relative z-10 mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => onSend("Find brand deals for me")}
          className="inline-flex items-center gap-2 rounded-full bg-foreground/[0.06] px-5 py-2.5 text-[13px] font-medium transition-colors duration-150 hover:bg-foreground/[0.1] focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Handshake className="size-4 text-brand" />
          Find brand deals for me
        </button>
        <button
          type="button"
          onClick={onViewGraph}
          className="inline-flex items-center gap-2 rounded-full bg-foreground/[0.06] px-5 py-2.5 text-[13px] font-medium transition-colors duration-150 hover:bg-foreground/[0.1] focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none"
        >
          <Waypoints className="size-4 text-brand" />
          View graph
        </button>
        </div>

        {waiting || showPeople ? (
          <>
            <p className="pt-7 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              Or pick someone you already have a path to
            </p>
            {/* Holds its height while loading so nothing below jumps. */}
            <div className="grid min-h-[4.75rem] pt-2.5">
            <AnimatePresence mode="wait" initial={false}>
            {showPeople ? (
            <motion.div
              key="people"
              className="flex flex-wrap items-start justify-center gap-3"
              initial="hidden"
              animate="shown"
              variants={{ shown: { transition: { staggerChildren: 0.07 } } }}
            >
              {picks.map((person) => (
                <motion.button
                  key={person.id}
                  type="button"
                  onClick={() => onPickPerson(person.id)}
                  variants={{
                    hidden: { opacity: 0, y: 10, scale: 0.94, filter: "blur(4px)" },
                    shown: {
                      opacity: 1,
                      y: 0,
                      scale: 1,
                      filter: "blur(0px)",
                      transition: { duration: 0.5, ease: EASE },
                    },
                  }}
                  className="group flex w-20 flex-col items-center gap-1.5 rounded-xl p-1 outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <Avatar
                    id={person.id}
                    name={person.name}
                    profileUrl={person.profileUrl}
                    size={44}
                  />
                  <span className="line-clamp-1 text-center text-[12px] leading-tight font-medium">
                    {person.name}
                  </span>
                </motion.button>
              ))}
            </motion.div>
            ) : (
            <motion.div
              key="waiting"
              aria-hidden
              className="flex items-start justify-center gap-3"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.15 } }}
              transition={{ duration: 0.3, delay: 0.15 }}
            >
              {Array.from({ length: MAX_PICKS }, (_, index) => (
                <div key={index} className="flex w-20 flex-col items-center gap-1.5 p-1">
                  <div className="size-11 animate-pulse rounded-full bg-foreground/[0.06]" />
                  <div className="h-3 w-14 animate-pulse rounded-full bg-foreground/[0.06]" />
                </div>
              ))}
            </motion.div>
            )}
            </AnimatePresence>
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

      </div>
    </div>
  );
}
