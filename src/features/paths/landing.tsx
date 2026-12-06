"use client";

import { ArrowUp, ChevronDown, Handshake, Sparkles, Waypoints } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Avatar, firstPhotoFor } from "./avatar";
import { ComposerShell } from "./composer-shell";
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
  // What the user is looking for. Shapes the placeholder and the message Path
  // sends to the agent.
  const [mode, setMode] = useState<"connection" | "brand" | "skills">("connection");
  const [modeOpen, setModeOpen] = useState(false);
  const modeRef = useRef<HTMLDivElement | null>(null);
  const modeBtnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  // Dropdown is portaled to document.body so it escapes path-composer's
  // stacking context. We track the chip button's position to anchor it.
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    if (!modeOpen) return;
    function place() {
      const rect = modeBtnRef.current?.getBoundingClientRect();
      if (!rect) return;
      setMenuPos({ top: rect.bottom + 8, left: rect.left });
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [modeOpen]);
  useEffect(() => {
    if (!modeOpen) return;
    function onDown(event: MouseEvent) {
      const target = event.target as Node;
      if (modeRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setModeOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setModeOpen(false);
    }
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [modeOpen]);
  const MODES = [
    { key: "connection" as const, label: "Connection", Icon: Waypoints },
    { key: "brand" as const, label: "Brand", Icon: Handshake },
    { key: "skills" as const, label: "Skills", Icon: Sparkles },
  ];
  const currentMode = MODES.find((m) => m.key === mode)!;
  const placeholder =
    mode === "brand"
      ? "What brand do you want to work with?"
      : mode === "skills"
        ? "What skills are you looking for?"
        : `Who do you want to reach, ${owner.name.split(" ")[0]}?`;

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
    // Mode reshapes the message so the agent picks the right tool:
    // connection (default), brand (find a sponsor/brand), skills (find someone
    // with specific skills).
    const message =
      mode === "brand"
        ? `Find a brand deal: ${text}`
        : mode === "skills"
          ? `Find someone with these skills: ${text}`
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

  const modeMenu =
    modeOpen && menuPos && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ position: "fixed", top: menuPos.top, left: menuPos.left, zIndex: 100 }}
            className="w-44 overflow-hidden rounded-xl border bg-card shadow-lg"
          >
            {MODES.map(({ key, label, Icon }) => (
              <button
                key={key}
                type="button"
                role="menuitemradio"
                aria-checked={mode === key}
                onClick={() => {
                  setMode(key);
                  setModeOpen(false);
                }}
                className={`flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] transition ${
                  mode === key
                    ? "bg-brand/10 text-foreground"
                    : "text-foreground/80 hover:bg-foreground/[0.05]"
                }`}
              >
                <Icon className="size-4 text-brand" />
                <span>Find {label.toLowerCase()}</span>
              </button>
            ))}
          </div>,
          document.body,
        )
      : null;

  return (
    <div className="flex h-full flex-col items-center justify-start overflow-hidden px-6 pt-[14vh] pb-6">
      {modeMenu}
      <div className="flex w-full max-w-xl flex-col items-center gap-3">
        <PathAvatar className="mb-2 size-20" />
        <p className="text-[13px] font-medium text-muted-foreground">
          Ask Path who to introduce you to
        </p>

        <form
          className="relative z-30 w-full"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <ComposerShell busy={busy} radius={18}>
            <div className="flex items-center gap-2 rounded-[17px] bg-card h-14 pr-2 pl-2">
              <div ref={modeRef} className="relative">
                <button
                  ref={modeBtnRef}
                  type="button"
                  onClick={() => setModeOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={modeOpen}
                  aria-label={`Find ${currentMode.label.toLowerCase()}`}
                  title={`Find ${currentMode.label.toLowerCase()}`}
                  className="flex h-10 items-center gap-0.5 rounded-xl bg-foreground/[0.05] pl-2.5 pr-1.5 text-foreground/80 transition hover:bg-foreground/[0.08]"
                >
                  <currentMode.Icon className="size-[18px] text-brand" />
                  <ChevronDown className="size-3.5 text-foreground/40" />
                </button>
              </div>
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
                  placeholder={placeholder}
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
          </ComposerShell>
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
