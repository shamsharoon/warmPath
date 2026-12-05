"use client";

import { AnimatePresence, motion } from "motion/react";
import dynamic from "next/dynamic";
import { Mail, Mic, RotateCcw, Route as RouteIcon } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import type { PathResult, Route } from "@/features/paths/graph";
import { practiceContextFor } from "@/features/practice/context";
import { PracticeRoom } from "@/features/practice/practice-room";
import { preloadPractice } from "@/features/practice/preload";
import { unlockAudio } from "@/features/practice/use-voice";
import type { PracticeContext } from "@/features/practice/types";
import type { Presence } from "./character";
import { plazaLayout } from "./layout";

// three.js only runs in the browser.
const PlazaScene = dynamic(() => import("./plaza-scene"), {
  ssr: false,
  loading: () => (
    <div className="grid h-full place-items-center">
      <p className="path-shimmer text-[14px] font-medium">Everyone&apos;s gathering…</p>
    </div>
  ),
});

const STRENGTH_WORDS = ["Thin", "Weak", "Medium", "Strong"];

// Round grey buttons with a white rim, down the sides of the plaza.
function SideButton({
  label,
  disabled,
  accent,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  // The obvious next step: brand coloured with its label showing.
  accent?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  if (accent && !disabled) {
    return (
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={onClick}
        className="group flex h-12 items-center gap-2 rounded-full border-[3px] border-white bg-brand pr-4 pl-3 text-[13px] font-semibold text-brand-foreground shadow-[0_4px_14px_rgb(99_85_255/0.35)] transition hover:scale-105"
      >
        {children}
        <span>Practice</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-12 place-items-center rounded-full border-[3px] border-white bg-[#a3a7b0] text-white shadow-[0_2px_8px_rgb(0_0_0/0.15)] transition hover:scale-105 hover:bg-[#8f94a0] disabled:opacity-35 disabled:hover:scale-100"
    >
      {children}
    </button>
  );
}

export function Plaza({
  result,
  route,
  focusId,
  practice,
  busy,
  onFocus,
  onPractice,
  onStopPractice,
  onReach,
  onDraft,
}: {
  result: PathResult;
  route: Route | null;
  focusId: string | null;
  practice: PracticeContext | null;
  busy: boolean;
  onFocus: (id: string | null) => void;
  onPractice: (id: string) => void;
  onStopPractice: () => void;
  onReach: (id: string) => void;
  onDraft: (route: Route) => void;
}) {
  const presence = useRef<Presence>({ level: 0, mood: "neutral" });
  const { spots, radius } = useMemo(() => plazaLayout(result), [result]);
  const focused = focusId ? result.people[focusId] : null;
  const contact = focusId ? result.contacts.find((entry) => entry.person.id === focusId) : null;
  const isOwner = focusId === result.owner.id;
  const first = focused?.name.split(" ")[0] ?? "";
  const draftable =
    route && route.status === "route" && focusId && route.people[1] === focusId ? route : null;
  const reachable = Boolean(focusId && !isOwner && !contact && result.target?.id !== focusId);

  // Walking up to someone warms up their practice persona and the audio of
  // their hello, so pressing Practice starts the conversation right away.
  const warmUp =
    focusId && !isOwner && !practice ? JSON.stringify(practiceContextFor(result, focusId, route)) : null;
  useEffect(() => {
    if (!warmUp) return;
    const timer = setTimeout(() => preloadPractice(JSON.parse(warmUp)), 500);
    return () => clearTimeout(timer);
  }, [warmUp]);

  const practiceWith = (id: string) => {
    // Inside the click, so the browser lets their voice play.
    unlockAudio();
    onPractice(id);
  };

  return (
    <div className="relative min-h-0 overflow-hidden rounded-b-2xl">
      <PlazaScene
        spots={spots}
        radius={radius}
        ownerId={result.owner.id}
        routePeople={route?.people ?? []}
        targetId={result.target?.id ?? null}
        focusId={focusId}
        talking={practice !== null}
        presence={presence}
        dimOthers={false}
        onSelect={(id) => {
          if (!practice) onFocus(id);
        }}
      />

      {!practice ? (
        <>
          <div className="absolute top-1/2 left-4 flex -translate-y-1/2 flex-col gap-3">
            <SideButton label="Back to everyone" disabled={!focusId} onClick={() => onFocus(null)}>
              <RotateCcw className="size-5" strokeWidth={2.5} />
            </SideButton>
          </div>
          <div className="absolute top-1/2 right-4 flex -translate-y-1/2 flex-col items-end gap-3">
            <SideButton
              label={focused ? `Practice talking to ${first}` : "Pick someone to practice with"}
              disabled={!focusId || isOwner}
              accent={Boolean(focusId && !isOwner)}
              onClick={() => focusId && practiceWith(focusId)}
            >
              <Mic className="size-5" strokeWidth={2.5} />
            </SideButton>
            <SideButton
              label={focused ? `Find a way to ${first}` : "Pick someone to reach"}
              disabled={!reachable}
              onClick={() => focusId && onReach(focusId)}
            >
              <RouteIcon className="size-5" strokeWidth={2.5} />
            </SideButton>
            <SideButton
              label={draftable ? `Draft the ask to ${first}` : "Draft the ask (pick the first person on a route)"}
              disabled={!draftable || busy}
              onClick={() => draftable && onDraft(draftable)}
            >
              <Mail className="size-5" strokeWidth={2.5} />
            </SideButton>
          </div>

          <AnimatePresence>
            {focused && !isOwner ? (
              <motion.div
                key={focusId}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                transition={{ duration: 0.3, ease: [0.2, 0.7, 0.2, 1], delay: 0.35 }}
                className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-full bg-card py-2 pr-2 pl-5 shadow-float lg:hidden"
              >
                <div className="flex flex-col">
                  <p className="text-[14px] font-semibold leading-tight">{focused.name}</p>
                  <p className="text-[12px] text-muted-foreground">
                    {contact
                      ? `${contact.label} · ${STRENGTH_WORDS[contact.strength]} tie`
                      : result.target?.id === focusId
                        ? "Who you want to reach"
                        : "Someone you could reach"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => focusId && practiceWith(focusId)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-[13px] font-medium text-brand-foreground hover:bg-brand/90"
                >
                  <Mic className="size-3.5" />
                  {draftable ? `Practice the ask` : `Practice talking`}
                </button>
              </motion.div>
            ) : !focused ? (
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-card/80 px-3 py-1 text-[12px] text-muted-foreground"
              >
                Click someone to walk over, or drag them around
              </motion.p>
            ) : null}
          </AnimatePresence>
        </>
      ) : (
        <PracticeRoom
          key={practice.person.id}
          context={practice}
          presence={presence}
          onClose={onStopPractice}
        />
      )}
    </div>
  );
}
