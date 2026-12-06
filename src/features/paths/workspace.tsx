"use client";

import { useEveAgent } from "eve/react";
import { RotateCcw } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Avatar, setAvatarLinks } from "./avatar";
import { useEffect, useRef, useState } from "react";
import { fetchPathResult } from "./actions";
import { BrandDeals, type BrandDealsOutput } from "./brand-deals";
import { BrandSide } from "./brand-side";
import { ChatPanel } from "./chat-panel";
import { ArrowUp, Bubbles, Info, Square, UserRound, Sparkles, Waypoints, X } from "lucide-react";
import { companyIdFor } from "./company";
import { ComposerShell } from "./composer-shell";
import { setActiveMockData, setMockData, useMockData } from "./data-mode";
import { findPaths, goals, networks, type PathResult, type Route, type Search } from "./graph";
import { Landing } from "./landing";
import { PathColumns } from "./path-columns";
import { PathAvatar } from "./path-avatar";
import { PathMark } from "./path-mark";
import { PersonPanel, ReplyBody, draftRecipient } from "./person-panel";
import { StrengthChart, TOP_TIES } from "./strength-chart";
import { practiceContextFor } from "@/features/practice/context";
import { unlockAudio } from "@/features/practice/use-voice";
import { Plaza } from "@/features/plaza/plaza";
import { PLAZA } from "@/lib/flags";
import type { PracticeContext } from "@/features/practice/types";
import type { SavedGoal } from "@/features/goals/goals";
import { SavedGoals, SaveGoalButton } from "@/features/goals/saved-goals";

const MOCK_EXAMPLES: Record<string, string[]> = {
  personal: [
    "Who can introduce me to Sam Rivera about an accessible search project?",
    "Who can introduce me to Avery Lin?",
    "Find a hackathon teammate with vector database experience",
  ],
  brand: ["Find a running creator for our campaign"],
};

const LIVE_EXAMPLE_FALLBACKS: Record<string, string[]> = {
  personal: [
    "Who do I know who's hiring?",
    "Find a teammate who's shipped something with vector databases",
    "Find brand deals for me",
  ],
  brand: ["Find a running creator for our campaign"],
};

// Build live examples from the signed-in user's actual graph so prompts
// don't read like one person's hardcodes. Picks the two strongest-tie
// contacts and templates generic questions around them.
function liveExamplesFor(result: PathResult, networkId: string): string[] {
  if (networkId !== "personal") return LIVE_EXAMPLE_FALLBACKS[networkId] ?? [];
  const names = result.contacts
    .map((c) => c.person.name)
    .filter((n): n is string => Boolean(n && n.trim()))
    .slice(0, 2);
  if (names.length === 0) return LIVE_EXAMPLE_FALLBACKS.personal;
  const examples: string[] = [`Who can introduce me to ${names[0]}?`];
  if (names[1]) examples.push(`Tell me about ${names[1]}`);
  else examples.push("Find a teammate who's shipped something with vector databases");
  return examples;
}

const RESEARCH_TOOLS = new Set(["research_my_network", "get_warm_lead"]);

// The signed-in user, from their profile (src/features/auth/profile.ts).
export type Me = {
  name: string | null;
  profileUrl: string;
  hasProfile: boolean;
  // All their links, so their avatar can use the LinkedIn photo first.
  links: string[];
};

// Same id graph-live gives a profile URL: its last path segment.
function ownerFor(me: Me): PathResult["owner"] {
  const tail = me.profileUrl.slice(me.profileUrl.lastIndexOf("/") + 1).toLowerCase();
  return { id: tail, name: me.name ?? "You", profileUrl: me.profileUrl };
}

function emptyResultFor(search: Search, owner: PathResult["owner"]): PathResult {
  return {
    search,
    owner,
    contacts: [],
    target: null,
    candidates: [],
    routes: [],
    leads: [],
    picks: { best: null, closest: null, context: null },
    notes: [],
    people: { [owner.id]: owner },
  };
}

// Shown while the routes to a new target load: You, the target, and everyone
// you know (greyed out, since none of them is on a route yet), so the stage
// never empties out.
function pendingResultFor(
  search: Search,
  owner: PathResult["owner"],
  previous: PathResult | null,
  knownName?: string,
): PathResult {
  const targetId = search.targetId ?? "";
  const target: PathResult["owner"] = targetId
    ? {
        id: targetId,
        name: knownName ?? "",
        profileUrl: "",
      }
    : owner;
  return {
    search,
    owner,
    contacts: previous?.contacts ?? [],
    target: targetId ? (previous?.people[targetId] ?? target) : null,
    candidates: [],
    routes: [],
    leads: [],
    picks: { best: null, closest: null, context: null },
    notes: [],
    people: targetId
      ? { ...previous?.people, [owner.id]: owner, [target.id]: previous?.people[target.id] ?? target }
      : { ...previous?.people, [owner.id]: owner },
    ties: previous?.ties,
    about: previous?.about,
    photos: previous?.photos,
  };
}

// Path's latest reply, or what went wrong, shown in the right-hand panel.
type Notice = { kind: "reply" | "error"; text: string };

// The right-hand panel when no one's panel is open: Path's latest reply,
// or what went wrong, in the same place as a person's "Path says".
function PathPanel({
  notice,
  names,
  recipient,
  busy,
  onClose,
  onSend,
  composerPlaceholder,
}: {
  notice: Notice | null;
  names: string[];
  // The reply is a drafted message to this person.
  recipient: string | null;
  // Path is still working (research runs for minutes).
  busy: boolean;
  onClose: () => void;
  // When provided, a composer sits at the bottom of the panel. Used on /brand
  // so the input stays docked to the sidebar instead of floating over the
  // deals table.
  onSend?: (text: string) => void;
  composerPlaceholder?: string;
}) {
  const error = notice?.kind === "error";
  return (
    <aside className="ml-2 flex h-full w-[19rem] flex-col rounded-2xl bg-card">
      <header className="flex items-center justify-between gap-3 px-5 pt-5 pb-4">
        <div className="flex items-center gap-2.5">
          <PathAvatar className="size-7" />
          <h2 className="text-[17px] font-semibold tracking-tight">Path</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-5 pb-5" role={error ? "alert" : undefined}>
        {!notice ? (
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            Ask Path to find brands, draft an ask, or dig into a creator.
          </p>
        ) : error ? (
          <>
            <p className="text-[11px] font-medium uppercase tracking-wide text-destructive">Something went wrong</p>
            <p className="text-[13px] leading-relaxed whitespace-pre-wrap text-destructive">{notice.text}</p>
          </>
        ) : (
          <ReplyBody text={notice.text} names={names} recipient={recipient} />
        )}
        {busy ? <p className="path-shimmer mt-2 text-[13px] font-medium">Still working…</p> : null}
      </div>
      {onSend ? (
        <SidebarComposer busy={busy} onSend={onSend} placeholder={composerPlaceholder} />
      ) : null}
    </aside>
  );
}

// Composer docked to the bottom of the right sidebar on /brand.
function SidebarComposer({
  busy,
  onSend,
  placeholder = "Ask Path…",
}: {
  busy: boolean;
  onSend: (text: string) => void;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState("");
  function submit() {
    const trimmed = draft.trim();
    if (!trimmed || busy) return;
    onSend(trimmed);
    setDraft("");
  }
  return (
    <form
      className="border-t p-3"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <ComposerShell busy={busy} radius={18}>
        <div className="flex items-center gap-2 rounded-[17px] bg-card h-11 pr-1.5 pl-3.5">
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={placeholder}
            disabled={busy}
            className="relative block w-full bg-transparent text-[13px] leading-none outline-none placeholder:text-muted-foreground"
            autoComplete="off"
          />
          <button
            type="submit"
            aria-label="Send"
            disabled={!draft.trim() || busy}
            className="grid size-7 shrink-0 place-items-center rounded-full bg-brand text-brand-foreground transition hover:bg-brand/90 disabled:bg-foreground/10 disabled:text-foreground/40"
          >
            <ArrowUp className="size-4" />
          </button>
        </div>
      </ComposerShell>
    </form>
  );
}

// Placeholder for the /brand stage while Autumn is still gathering deals.
// Shows a few shimmering rows so the layout reads as "brand deals loading"
// instead of flashing the network graph in-between.
function BrandSkeleton({ busy }: { busy: boolean }) {
  return (
    <div className="flex min-h-0 flex-col gap-3 px-6 pb-6">
      {busy ? (
        <p className="path-shimmer text-[13px] font-medium">Finding brand deals…</p>
      ) : (
        <p className="text-[13px] text-muted-foreground">No brand deals yet. Ask Path to find some.</p>
      )}
      <div className="flex flex-col gap-2">
        {[0, 1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-16 w-full animate-pulse rounded-xl bg-foreground/[0.05]"
            style={{ animationDelay: `${i * 90}ms` }}
          />
        ))}
      </div>
    </div>
  );
}

function BottomComposer({
  busy,
  examples,
  names,
  align = "center",
  onSend,
  onStop,
  goals,
  onGoalsChange,
}: {
  busy: boolean;
  examples: string[];
  // Names from the current graph for in-composer autocomplete.
  names: string[];
  // "right" tucks the composer into the right-side column so it doesn't sit
  // over long scroll content (brand deals table, etc.).
  align?: "center" | "right";
  onSend: (message: string) => void;
  onStop: () => void;
  // Goals the signed-in user has saved. Shown as chips above the composer.
  goals: SavedGoal[];
  onGoalsChange: (next: SavedGoal[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(false);
  function submit(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    onSend(trimmed);
    setDraft("");
  }

  // Suggestion matcher: case-insensitive substring on the last typed word.
  // Anchors the search on "token" (last whitespace-separated chunk) so
  // "introduce me to jul" still matches Julian.
  const lastToken = draft.split(/\s+/).pop() ?? "";
  const q = lastToken.trim().toLowerCase();
  const suggestions = q.length >= 2
    ? [...new Set(names)]
        .filter((n) => n && n.toLowerCase().includes(q) && n.toLowerCase() !== draft.trim().toLowerCase())
        .slice(0, 5)
    : [];
  const showSuggestions = focused && suggestions.length > 0 && !busy;
  return (
    // Centered: pinned to the graph stage (the <main> it renders in), so it
    // stays in the middle of the card, not the window, when the side panel
    // opens. Right: tucked against the window's right edge.
    <div className={`pointer-events-none inset-x-0 bottom-5 z-40 flex px-4 ${
      align === "right" ? "fixed justify-end" : "absolute justify-center"
    }`}>
      <div className="pointer-events-auto flex w-full max-w-xl flex-col items-center gap-2.5">
        {showSuggestions ? (
          <ul
            role="listbox"
            className="flex w-full max-w-md flex-col overflow-hidden rounded-xl border bg-card shadow-lg"
          >
            {suggestions.map((name) => (
              <li key={name}>
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => submit(`Who can introduce me to ${name}?`)}
                  className="flex w-full items-center gap-2 px-4 py-2 text-left text-[13px] transition hover:bg-foreground/[0.05]"
                >
                  <UserRound className="size-3.5 shrink-0 text-brand" />
                  <span className="truncate">
                    Introduce me to <span className="font-semibold text-foreground">{name}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {examples.length > 0 && !showSuggestions ? (
          <div className="flex max-w-full flex-wrap justify-center gap-1.5 px-2 pb-1">
            {examples.slice(0, 2).map((example) => {
              const Icon = /teammate|shipped|goal|hackathon|vector/i.test(example) ? Sparkles : UserRound;
              return (
                <button
                  key={example}
                  type="button"
                  onClick={() => submit(example)}
                  disabled={busy}
                  className="pointer-events-auto relative z-10 inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-[12px] font-medium shadow-sm transition hover:border-foreground/40 hover:bg-card disabled:opacity-50"
                >
                  <Icon className="size-3.5 text-brand" />
                  <span className="max-w-[18rem] truncate text-foreground/85">{example}</span>
                </button>
              );
            })}
          </div>
        ) : null}
        {!showSuggestions ? (
          <SavedGoals
            goals={goals}
            onGoalsChange={onGoalsChange}
            busy={busy}
            onPick={(text) => submit(text)}
          />
        ) : null}
        <form
          className="w-full"
          onSubmit={(event) => {
            event.preventDefault();
            submit(draft);
          }}
        >
          <ComposerShell busy={busy} radius={9999}>
            <div className="flex items-center gap-2 rounded-full bg-card py-2 pr-2 pl-5 shadow-lg">
              <input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onFocus={() => setFocused(true)}
                onBlur={() => setTimeout(() => setFocused(false), 120)}
                onKeyDown={(event) => {
                  if (event.key === "Tab" && suggestions[0]) {
                    event.preventDefault();
                    submit(`Who can introduce me to ${suggestions[0]}?`);
                    return;
                  }
                  if (event.key === "Enter") {
                    event.preventDefault();
                    submit(draft);
                  }
                }}
                placeholder="Ask Path who to reach…"
                className="block h-9 flex-1 bg-transparent text-[14px] leading-none outline-none placeholder:text-muted-foreground"
                aria-label="Ask Path"
                autoComplete="off"
              />
              {!busy && draft.trim() ? (
                <SaveGoalButton text={draft} onSaved={onGoalsChange} />
              ) : null}
              {busy ? (
                <button
                  type="button"
                  onClick={onStop}
                  aria-label="Stop"
                  className="grid size-9 shrink-0 place-items-center rounded-full bg-foreground text-background hover:bg-foreground/85"
                >
                  <Square className="size-3 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  aria-label="Send"
                  disabled={!draft.trim()}
                  className="grid size-9 shrink-0 place-items-center rounded-full bg-brand text-brand-foreground transition hover:bg-brand/90 disabled:bg-foreground/10 disabled:text-foreground/40"
                >
                  <ArrowUp className="size-4" />
                </button>
              )}
            </div>
          </ComposerShell>
        </form>
      </div>
    </div>
  );
}

// The tab the URL ("/network", "/brand", "/plaza", "/creators") names. One
// Workspace serves all of them from src/app/(workspace)/layout.tsx and
// stays mounted across tab switches, so state carries over and the
// composer can fly between its spots.
export type WorkspaceMode = "network" | "brand" | "plaza" | "creators";

// A click that navigates this tab (not Cmd/Ctrl/Shift-click to a new one).
function plainClick(event: React.MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

function modeFor(pathname: string): WorkspaceMode {
  if (pathname.startsWith("/brand")) return "brand";
  if (pathname.startsWith("/creators")) return "creators";
  if (pathname.startsWith("/plaza")) return "plaza";
  return "network";
}

export function Workspace({
  me,
  initialGoals = [],
}: {
  me: Me;
  // Goals the server loaded for the signed-in user. Workspace owns the state
  // from here; server actions return the updated list on each change.
  initialGoals?: SavedGoal[];
}) {
  // The tab you clicked counts at once, before the URL catches up, so the
  // switch (and the composer's flight) starts on the click.
  const urlMode = modeFor(usePathname());
  const [clickedMode, setClickedMode] = useState<WorkspaceMode | null>(null);
  const [seenUrlMode, setSeenUrlMode] = useState(urlMode);
  if (urlMode !== seenUrlMode) {
    setSeenUrlMode(urlMode);
    setClickedMode(null);
  }
  const mode = clickedMode ?? urlMode;
  // True for the one render where the tab changed: the panel opens or
  // shuts at once instead of sliding, so the composer's flight lands on
  // where it will really be.
  const lastMode = useRef(mode);
  const switching = lastMode.current !== mode;
  useEffect(() => {
    lastMode.current = mode;
  }, [mode]);
  const agent = useEveAgent();
  const owner = ownerFor(me);
  const [savedGoals, setSavedGoals] = useState<SavedGoal[]>(initialGoals);
  // The header's "Mock data" toggle: mock fixture only, or live data.
  const mockData = useMockData();
  setActiveMockData(mockData);
  // Derive live examples after `result` is in scope below.
  const [networkId, setNetworkId] = useState("personal");
  // What the stage shows. The agent's latest graph search sets it; clicks
  // on the stage (corrections, candidates) adjust it without a round trip.
  const [local, setLocal] = useState<{ callId: string; search: Search } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  // When the user clicks an alt connector pill that has no ranked route,
  // we synthesize a route (You → them → target) and treat it as picked.
  const [pickedConnector, setPickedConnector] = useState<string | null>(null);
  const [inspected, setInspected] = useState<string | null>(null);
  // People opened up while browsing with no search running.
  const [trail, setTrail] = useState<string[]>([]);
  // The person you walked up to, to rehearse the ask on.
  const [practice, setPractice] = useState<PracticeContext | null>(null);
  // "plaza" shows the same network as 3D people you can walk up to.
  const [view, setView] = useState<"map" | "plaza" | "creators">("map");
  // How the map draws your network: the route columns, or your strongest
  // ties as circles sized by how close you are.
  const [layout, setLayout] = useState<"graph" | "strength">("graph");
  const [focus, setFocus] = useState<string | null>(null);
  // Flag flipped on the exact instant the user clicks send, so the stage
  // jumps straight to the pulse without a frame of stale contacts first.
  // Cleared when the agent goes idle again.
  const [justSent, setJustSent] = useState(false);
  useEffect(() => {
    if (justSent && agent.status === "idle") setJustSent(false);
  }, [agent.status, justSent]);

  function send(text: string) {
    setJustSent(true);
    void agent.send(text);
  }

  // Route-level mode: /plaza opens the 3D stage; /brand kicks off brand-deals
  // research if the agent has nothing to show yet. Runs once on mount per
  // route, so navigating sets the view the URL promises.
  const bootedFor = useRef<WorkspaceMode | null>(null);
  useEffect(() => {
    if (bootedFor.current === mode) return;
    bootedFor.current = mode;
    if (mode === "plaza") {
      setView("plaza");
      setInspected(null);
    } else if (mode === "creators") {
      setView("creators");
      setInspected(null);
    } else if (mode === "brand") {
      setView("map");
      setInspected(null);
      // Only the first visit searches; coming back shows the deals found.
      if (agent.status === "idle" && !deals) void agent.send("Find brand deals for me");
    } else {
      setView("map");
    }
    // agent is stable; only re-run when the route mode changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  let latest: { callId: string; search: Search } | null = null;
  // Brand deals take over the stage until a newer route search arrives.
  let deals: { callId: string; output: BrandDealsOutput } | null = null;
  // Research saves new people and links; reload the graph after each one.
  let researchDone = 0;
  // Whether a connection/research tool is actively running right now — used
  // to swap the stage for a pulsing "You" while we wait.
  let searching = false;
  for (const message of agent.messages) {
    for (const part of message.parts) {
      if (part.type !== "tool") continue;
      const running = part.state === "running" || part.state === "requested";
      if (running && (part.name === "find_warm_path" || RESEARCH_TOOLS.has(part.name))) {
        searching = true;
      }
      if (part.state === "completed" && RESEARCH_TOOLS.has(part.name)) {
        researchDone += 1;
      }
      if (part.name === "find_warm_path" && part.state === "completed") {
        const output = part.output as { search: Search };
        latest = { callId: part.callId, search: output.search };
        deals = null;
      }
      if (part.name === "find_brand_deals" && part.state === "completed") {
        deals = { callId: part.callId, output: part.output as BrandDealsOutput };
      }
    }
  }
  // The agent's newest stage result. A click on the stage records it as
  // seen, so the click wins until the agent sends something newer.
  const newestCallId = deals?.callId ?? latest?.callId ?? "";
  // Leaving /brand leaves its deals behind; deals asked for from another
  // tab still show there.
  const leftDeals = useRef<string | null>(null);
  if (switching && mode !== "brand") leftDeals.current = deals?.callId ?? null;
  const showDeals =
    deals !== null &&
    local?.callId !== newestCallId &&
    (mode === "brand" || deals.callId !== leftDeals.current);
  // Last assistant text reply, so the person panel can show it (drafted asks,
  // explanations) in its empty vertical space instead of the removed chat log.
  let lastReply: { text: string; busy: boolean } | null = null;
  for (let i = agent.messages.length - 1; i >= 0; i -= 1) {
    const message = agent.messages[i];
    if (message.role !== "assistant") continue;
    const text = message.parts
      .map((part) => (part.type === "text" ? part.text : ""))
      .filter(Boolean)
      .join("\n\n")
      .trim();
    if (!text) continue;
    lastReply = { text, busy: false };
    break;
  }
  // Who the newest request asked Path to draft a message to, if anyone.
  let lastRequest: string | null = null;
  for (let i = agent.messages.length - 1; i >= 0; i -= 1) {
    const message = agent.messages[i];
    if (message.role !== "user") continue;
    lastRequest = message.parts.map((part) => (part.type === "text" ? part.text : "")).join(" ");
    break;
  }
  const replyTo = draftRecipient(lastRequest);
  // If the agent is busy but hasn't produced a tool part yet (still thinking
  // about which tool to call), also show the pulse. That kills the flash of
  // "People you know" between sending a chat and the tool starting.
  const lastMessage = agent.messages.at(-1);
  if (
    !searching &&
    agent.status !== "idle" &&
    lastMessage?.role === "user"
  ) {
    searching = true;
  }

  // What the latest turn ended with: an error, a failed step, or Path's
  // reply. It shows in the right-hand panel: in the person's panel when one
  // is open, else in a panel of its own.
  let notice: Notice | null = null;
  let noticeKey = "";
  if (agent.error) {
    notice = { kind: "error", text: agent.error.message };
    noticeKey = `error:${agent.messages.length}:${agent.error.message}`;
  } else if (lastMessage?.role === "assistant") {
    // Shown as soon as Path says it, even mid-turn: a research turn runs for
    // minutes, and "I started research" should not wait for the result.
    const texts = lastMessage.parts
      .map((part) => (part.type === "text" ? part.text.trim() : ""))
      .filter(Boolean);
    const text = texts.join("\n\n");
    const failed = lastMessage.parts.find(
      (part) => part.type === "tool" && part.state === "failed",
    );
    const idle = agent.status === "idle";
    if (text) {
      notice = { kind: "reply", text };
    } else if (idle && failed && failed.type === "tool") {
      notice = {
        kind: "error",
        text: failed.error?.message ?? `${failed.label} failed. Try again.`,
      };
    } else if (idle) {
      notice = { kind: "error", text: "Path stopped without an answer. Try asking again." };
    }
    // Keyed by message and paragraph count, not the text: closing the panel
    // mid-stream keeps it closed, and a new paragraph (the research result)
    // opens it again.
    if (notice) noticeKey = `${notice.kind}:${agent.messages.length}:${texts.length}`;
  }
  const [dismissedNotice, setDismissedNotice] = useState<string | null>(null);
  if (notice && dismissedNotice === noticeKey) notice = null;

  const fromAgent = latest !== null && deals === null && local?.callId !== latest.callId;
  const search: Search = fromAgent
    ? latest!.search
    : (local?.search ?? { networkId, excluded: [] });

  // "personal" reads Supabase via a server action. "brand" stays on the
  // fixture (no brand data in Supabase yet).
  const useLive = !mockData && search.networkId === "personal";
  const [liveResult, setLiveResult] = useState<PathResult | null>(null);
  // LinkedIn photos Autumn found this visit; reloads the graph to show them.
  const [photosFound, setPhotosFound] = useState(0);
  // The researchDone count photos were last asked for: research that adds
  // people (e.g. a new user's "Map my network") asks again for them.
  const [askedPhotos, setAskedPhotos] = useState(-1);
  const searchKey = JSON.stringify(search);
  useEffect(() => {
    // The fixture network never reads liveResult, so there's nothing to reset.
    if (!useLive) {
      return;
    }
    let cancelled = false;
    // A topic makes the server ask the AI which route fits it best, which
    // takes seconds. Load the plain routes first (well under a second), then
    // the full answer with the topic-fit route added.
    if (search.targetId && search.topic) {
      fetchPathResult({ ...search, topic: undefined }).then((r) => {
        if (!cancelled) setLiveResult((current) => (current?.search.topic === search.topic && current?.target?.id === r.target?.id ? current : r));
      });
    }
    fetchPathResult(search).then((r) => {
      if (!cancelled) setLiveResult(r);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchKey, useLive, researchDone, photosFound]);
  // When the user picks a new person, the search changes instantly but the
  // server action takes a tick to return. The *previous* liveResult has the
  // old target (or no target) and all the old contacts — showing it would
  // flash a full network view before the new route lands. Treat the result
  // as pending whenever the search target no longer matches liveResult's
  // target, and render a minimal placeholder with just You and the target.
  const pendingTarget =
    useLive &&
    !!search.targetId &&
    (!liveResult || liveResult.target?.id !== search.targetId);

  const result = useLive
    ? pendingTarget
      ? pendingResultFor(
          search,
          owner,
          liveResult,
          liveResult?.people[search.targetId!]?.name ??
            (search.company && search.targetId === companyIdFor(search.company.name) ? search.company.name : undefined),
        )
      : (liveResult ?? emptyResultFor(search, owner))
    : findPaths(search);
  // Saved LinkedIn photos first, and your own links for your avatar.
  for (const [id, links] of Object.entries(result.photos ?? {})) setAvatarLinks(id, links);
  setAvatarLinks(owner.id, me.links);

  // Once per visit, and again after research adds people, have Autumn find
  // LinkedIn photos for anyone in the graph not looked up yet (GitHub stays
  // the fallback), then reload the graph to show them.
  useEffect(() => {
    if (!useLive || !liveResult || askedPhotos === researchDone) return;
    setAskedPhotos(researchDone);
    // A plain request, not a server action, so it never holds up routes.
    fetch("/api/photos/lookup", { method: "POST" })
      .then((response) => response.json() as Promise<{ found: number }>)
      .then(({ found }) => {
        if (found > 0) setPhotosFound((count) => count + found);
      })
      .catch(() => {});
  }, [useLive, liveResult, askedPhotos, researchDone]);

  const everyRoute = [...result.routes, ...result.leads];
  // When the user explicitly clicked an alt connector, synthesize a route
  // (You → them → target) from the ties graph and treat it as the picked
  // route. Overrides anything else so the drawn line moves to them.
  const synthetic = (() => {
    if (!pickedConnector || !result.target) return null;
    const ownerToConnector = (result.ties?.[result.owner.id] ?? []).find((hop) => hop.to === pickedConnector);
    const connectorToTarget = (result.ties?.[pickedConnector] ?? []).find((hop) => hop.to === result.target!.id);
    if (!ownerToConnector || !connectorToTarget) return null;
    const weakest = Math.min(ownerToConnector.strength, connectorToTarget.strength);
    const route: Route = {
      id: `alt-${pickedConnector}`,
      people: [result.owner.id, pickedConnector, result.target.id],
      hops: [ownerToConnector, connectorToTarget],
      status: "route",
      weakest,
    };
    return route;
  })();
  const route =
    synthetic ??
    everyRoute.find((entry) => entry.id === picked) ??
    result.routes[0] ??
    result.leads[0] ??
    null;

  // When Path finds routes to someone, open their card once the routes are
  // on screen, once per answer.
  const [cardShownFor, setCardShownFor] = useState<string | null>(null);
  if (fromAgent && latest && cardShownFor !== latest.callId && result.target && !pendingTarget) {
    setCardShownFor(latest.callId);
    setInspected(result.target.id);
  }

  // Panel is always up when there's someone to show. Priority: explicit
  // inspection > current target > nothing. Closing with X falls back to the
  // target so the panel never collapses while a search is active.
  const defaultPanelId = result.target?.id ?? null;
  const panelId =
    (inspected && result.people[inspected] ? inspected : defaultPanelId) ?? null;
  // Keep the last person's info in the panel while it slides shut.
  const [shownId, setShownId] = useState<string | null>(null);
  if (panelId && panelId !== shownId) {
    setShownId(panelId);
  }
  const contentId = panelId ?? (shownId && result.people[shownId] ? shownId : null);
  // With no one's panel open, Path's reply or error gets the panel instead.
  const pathNotice = !panelId ? notice : null;
  // On /brand the right-side panel stays open with its own composer so the
  // bottom composer doesn't float over the scrolling deals table.
  const panelOpen = !!panelId || !!pathNotice || showDeals;

  // Walk up to someone in the plaza and start rehearsing with them. Their
  // info panel stays open beside the conversation.
  function startPractice(id: string) {
    unlockAudio();
    setView("plaza");
    setFocus(id);
    setInspected(id);
    if (practice?.person.id !== id) setPractice(practiceContextFor(result, id, route));
  }

  function update(next: Search) {
    setLocal({ callId: newestCallId, search: next });
    // Routes to someone draw on the graph, not the strength chart.
    if (next.targetId) setLayout("graph");
    setPicked(null);
    setPickedConnector(null);
    setTrail([]);
  }

  // Back to just you and the people you know: no target, no picked route,
  // nobody opened up. The chat stays as it is.
  const viewChanged =
    !!search.targetId || !!search.goal || search.excluded.length > 0 || trail.length > 0 || !!inspected;
  function clearView() {
    update({ networkId: search.networkId, excluded: [] });
    setInspected(null);
    setFocus(null);
    // Path's last reply goes too, so its panel closes with the rest.
    setDismissedNotice(noticeKey);
  }

  // Pre-interaction state: nothing has entered the stage yet. Flips on the
  // first chat message, the first agent tool result, or any local edit, and
  // stays flipped for the session so clearing the chat doesn't throw the
  // user back to the landing after they've picked someone.
  const [sawStage, setSawStage] = useState(false);
  const hasInteracted =
    sawStage || fromAgent || local !== null || agent.messages.length > 0;
  useEffect(() => {
    if (hasInteracted && !sawStage) setSawStage(true);
  }, [hasInteracted, sawStage]);
  const landingPeople = result.contacts.map((entry) => entry.person);
  // The strength toggle shows on the plain network map, not over brand deals
  // or the plaza.
  const canChart = !showDeals && view === "map" && result.contacts.length > 0;
  const strengthView = canChart && layout === "strength" && !result.target;

  // minmax(0,1fr), not 1fr: the stage stays inside the window, so the graph
  // scrolls in it instead of running off the bottom. overflow-hidden: the
  // page itself never scrolls; only the graph and the panels do.
  return (
    <div className="grid h-dvh grid-rows-[auto_minmax(0,1fr)] overflow-hidden">
      <header className="flex items-center gap-4 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <PathMark className="size-6" />
          <span className="text-[16px] font-semibold tracking-tight">Kwok&apos;s Path</span>
        </div>

        <div className="flex rounded-full bg-foreground/[0.06] p-0.5 text-[13px] font-medium">
          <Link
            href="/network"
            onClick={(event) => plainClick(event) && setClickedMode("network")}
            aria-current={mode === "network" ? "page" : undefined}
            className="rounded-full px-3 py-1 text-muted-foreground aria-[current=page]:bg-card aria-[current=page]:text-foreground aria-[current=page]:shadow-sm"
          >
            Network
          </Link>
          <Link
            href="/brand"
            onClick={(event) => plainClick(event) && setClickedMode("brand")}
            aria-current={mode === "brand" ? "page" : undefined}
            className="rounded-full px-3 py-1 text-muted-foreground aria-[current=page]:bg-card aria-[current=page]:text-foreground aria-[current=page]:shadow-sm"
          >
            Brand
          </Link>
          {!mockData ? (
            <Link
              href="/creators"
              onClick={(event) => plainClick(event) && setClickedMode("creators")}
              aria-current={mode === "creators" ? "page" : undefined}
              className="rounded-full px-3 py-1 text-muted-foreground aria-[current=page]:bg-card aria-[current=page]:text-foreground aria-[current=page]:shadow-sm"
            >
              Find creators
            </Link>
          ) : null}
          {PLAZA ? (
            <Link
              href="/plaza"
              onClick={(event) => plainClick(event) && setClickedMode("plaza")}
              aria-current={mode === "plaza" ? "page" : undefined}
              className="rounded-full px-3 py-1 text-muted-foreground aria-[current=page]:bg-card aria-[current=page]:text-foreground aria-[current=page]:shadow-sm"
            >
              Plaza
            </Link>
          ) : null}
        </div>

        <button
          type="button"
          aria-pressed={mockData}
          title={mockData ? "Using mock data only. Click for live data." : "Using live data. Click for mock data only."}
          onClick={() => {
            // Switching sources starts over: a fresh chat and an empty stage,
            // since people and routes from one source mean nothing in the other.
            if (agent.status === "busy") agent.cancel().catch(() => {});
            agent.newSession();
            setMockData(!mockData);
            setNetworkId("personal");
            setLocal(null);
            setPicked(null);
            setInspected(null);
            setTrail([]);
            setPractice(null);
            setFocus(null);
            setView("map");
          }}
          className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-foreground/[0.06] px-2.5 py-1 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.1] hover:text-foreground aria-pressed:bg-brand aria-pressed:text-brand-foreground"
        >
          <span
            aria-hidden
            className={`size-1.5 rounded-full ${mockData ? "bg-brand-foreground" : "bg-muted-foreground/50"}`}
          />
          Mock data
        </button>
        <Link
          href="/profile"
          title="Your profile: the links Path builds your network from"
          className="inline-flex items-center gap-2 rounded-full py-0.5 pr-2.5 pl-0.5 text-[13px] font-medium transition-colors hover:bg-foreground/[0.06]"
        >
          <Avatar id={owner.id} name={owner.name} profileUrl={owner.profileUrl} size={24} />
          {me.name?.split(" ")[0] ?? "Profile"}
        </Link>
      </header>

      {!hasInteracted && !(PLAZA && view === "plaza") && mode !== "brand" && mode !== "creators" ? (
        <Landing
          owner={me.name ? { ...result.owner, name: me.name } : result.owner}
          people={landingPeople}
          loading={useLive && !liveResult}
          busy={agent.status !== "idle"}
          onSend={send}
          onViewGraph={() => setSawStage(true)}
          onMapNetwork={
            useLive && liveResult && liveResult.contacts.length === 0
              ? () => void agent.send("Map who I know from my GitHub and LinkedIn.")
              : undefined
          }
          onPickPerson={(id) => {
            // Someone you already know: open your graph with them lit and
            // their network beside them, same as clicking them there.
            if (result.contacts.some((contact) => contact.person.id === id)) {
              setSawStage(true);
              setTrail([id]);
              setInspected(id);
              return;
            }
            update({ ...search, targetId: id });
            setInspected(id);
          }}
        />
      ) : (
      <div
        className="flex min-h-0 flex-col gap-2 px-2 pb-2 lg:flex-row lg:gap-0"
      >
        <main className="relative grid min-h-0 min-w-0 flex-1 grid-rows-[auto_minmax(0,1fr)] rounded-2xl bg-stage">
          <div className="flex items-baseline gap-3 px-6 pt-5">
            <motion.h1
              key={view === "creators" ? "creators" : showDeals ? `deals-${deals!.callId}` : (search.goal ?? result.target?.id ?? "start")}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="text-[20px] font-semibold tracking-tight"
            >
              {view === "creators"
                ? "Find creators"
                : showDeals
                ? "Your brand deals"
                : strengthView
                ? "Your strongest ties"
                : search.goal
                ? (goals()[search.goal] ?? search.goal)
                : result.target
                  ? `Routes to ${result.target.name}`
                  : "Who do you want to reach?"}
            </motion.h1>
            {showDeals ? (
              <span className="group relative inline-flex self-center">
                <Info className="size-4 text-muted-foreground" aria-hidden />
                <span className="pointer-events-none absolute top-full left-1/2 z-50 mt-2 w-64 -translate-x-1/2 rounded-lg border bg-card p-3 text-[12px] leading-relaxed text-foreground/80 opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
                  These brands are picked from your closest connections — people in your network who already work with them, or creators you know who did a sponsored post.
                </span>
                <span className="sr-only">Why these brands</span>
              </span>
            ) : null}
            {showDeals || view === "creators" ? null : strengthView ? (
              <p className="text-[14px] text-muted-foreground">
                Top {Math.min(TOP_TIES, result.contacts.length)}, sized by how close you are
              </p>
            ) : pendingTarget ? (
              <p className="text-[14px] text-muted-foreground">Finding routes…</p>
            ) : result.target ? (
              <p className="text-[14px] text-muted-foreground">
                <span className="font-medium text-foreground">
                  {result.routes.length}
                </span>{" "}
                {result.routes.length === 1 ? "route" : "routes"}
                {result.leads.length > 0 ? `, ${result.leads.length} to verify` : ""}
              </p>
            ) : null}
            {canChart ? (
              <div className={`ml-auto flex self-center rounded-full bg-foreground/[0.06] p-0.5 text-[13px] font-medium`}>
                {(
                  [
                    { id: "graph", label: "Graph", Icon: Waypoints },
                    { id: "strength", label: "Strength", Icon: Bubbles },
                  ] as const
                ).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={layout === id}
                    onClick={() => setLayout(id)}
                    title={id === "strength" ? "Your strongest ties, sized by how close you are" : "Your network and routes"}
                    className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm"
                  >
                    <Icon className="size-3.5" aria-hidden />
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
            {viewChanged && view === "map" ? (
              <button
                type="button"
                onClick={clearView}
                title="Back to the people you know"
                className={`${canChart ? "" : "ml-auto "}inline-flex items-center gap-1.5 self-center rounded-full bg-foreground/[0.06] px-3 py-1 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.1] hover:text-foreground`}
              >
                <RotateCcw className="size-3.5" aria-hidden />
                Clear view
              </button>
            ) : null}
          </div>
          {view === "creators" ? (
            <BrandSide busy={agent.status !== "idle"} onSend={send} />
          ) : showDeals ? (
            <BrandDeals
              output={deals!.output}
              busy={agent.status !== "idle"}
              onSend={send}
            />
          ) : mode === "brand" ? (
            <BrandSkeleton busy={agent.status !== "idle"} />
          ) : PLAZA && view === "plaza" ? (
            <Plaza
              result={result}
              route={route}
              focusId={focus && result.people[focus] ? focus : null}
              practice={practice}
              busy={agent.status !== "idle"}
              onFocus={(id) => {
                // Same info panel as the map; the camera walks over too.
                setFocus(id);
                setInspected(id && id !== result.owner.id ? id : null);
              }}
              onPractice={startPractice}
              onStopPractice={() => setPractice(null)}
              onReach={(id) => {
                update({ ...search, targetId: id });
                setFocus(null);
              }}
              onDraft={(chosen) =>
                void agent.send(
                  `Draft the ask to ${result.people[chosen.people[1]].name} for an intro to ${result.people[chosen.people.at(-1)!].name}.`,
                )
              }
            />
          ) : justSent || searching || (search.targetId && (pendingTarget || (result.routes.length === 0 && agent.status !== "idle"))) ? (
            // Target search in flight: show just You with the same orbiting
            // halo the chat composer uses. Shared layoutId with the "You"
            // node in PathColumns so it morphs seamlessly when results land.
            <div className="stage-canvas flex h-full items-center justify-center">
              <div className="flex flex-col items-center gap-4">
                <motion.div
                  layoutId="requester-node"
                  transition={{ type: "spring", stiffness: 280, damping: 32 }}
                  className="flex flex-col items-center gap-1.5"
                >
                  <div className="path-composer rounded-full" data-busy style={{ borderRadius: 9999 }}>
                    <Avatar
                      id={owner.id}
                      name={owner.name ?? "You"}
                      profileUrl={owner.profileUrl}
                      size={80}
                    />
                  </div>
                  <span className="text-[13px] font-medium text-foreground/80">You</span>
                </motion.div>
                <p className="path-shimmer text-[13px] font-medium">
                  {pendingTarget
                    ? `Finding a path to ${result.target?.name ?? "them"}`
                    : `Researching the best route…`}
                </p>
              </div>
            </div>
          ) : strengthView ? (
            <StrengthChart
              result={result}
              selected={panelId}
              onSelect={(id) => setInspected(id)}
            />
          ) : (
          <PathColumns
            result={result}
            route={route}
            pending={pendingTarget}
            inspected={panelId}
            trail={result.target ? [] : trail}
            onFollow={(id, depth) => {
              setTrail([...trail.slice(0, depth), id]);
              setInspected(id);
            }}
            onInspect={(id, routeId) => {
              setInspected(id);
              if (routeId) {
                setPicked(routeId);
              }
            }}
            onPickTarget={(id) => {
              update({ ...search, targetId: id });
              setInspected(id);
            }}
            onPickConnector={(id) => {
              setPickedConnector(id);
              setPicked(null);
            }}
          />
          )}
          {(hasInteracted || mode === "creators") && mode !== "brand" ? (
            <BottomComposer
              busy={agent.status !== "idle"}
              align={showDeals || view === "plaza" ? "right" : "center"}
              examples={
                mockData
                  ? MOCK_EXAMPLES[search.networkId] ?? []
                  : liveExamplesFor(result, search.networkId)
              }
              names={Object.values(result.people)
                .map((p) => p.name)
                .filter((n): n is string => Boolean(n && n.trim()))}
              onSend={send}
              onStop={() => void agent.cancel().catch(() => {})}
              goals={savedGoals}
              onGoalsChange={setSavedGoals}
            />
          ) : null}
        </main>

        {/* Slides open and shut by animating its width; the stage reflows with it. */}
        <div
          aria-hidden={!panelOpen}
          inert={!panelOpen}
          className={`hidden shrink-0 overflow-hidden transition-[width,opacity] duration-[350ms] ease-sweep motion-reduce:transition-none lg:block ${
            switching ? "transition-none " : ""
          }${
            panelOpen ? "w-[19.5rem] opacity-100" : "w-0 opacity-0"
          }`}
        >
        <AnimatePresence mode="wait" initial={false}>
        {!panelId && (pathNotice || mode === "brand") ? (
          <motion.div
            key="path"
            className="h-full"
            // On a tab switch the composer inside is flying in: no fade.
            initial={switching ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.22, ease: [0.2, 0.7, 0.2, 1] }}
          >
            <PathPanel
              notice={pathNotice}
              names={Object.values(result.people).map((person) => person.name)}
              recipient={replyTo}
              busy={agent.status !== "idle"}
              onClose={() => setDismissedNotice(noticeKey)}
              onSend={mode === "brand" ? send : undefined}
              composerPlaceholder={mode === "brand" ? "Ask about a brand…" : undefined}
            />
          </motion.div>
        ) : contentId ? (
          <motion.div
            key={contentId}
            className="h-full"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.22, ease: [0.2, 0.7, 0.2, 1] }}
          >
          <PersonPanel
            personId={contentId}
            result={result}
            route={route}
            // Routes still loading count as busy: no "No route yet" flash.
            busy={agent.status !== "idle" || pendingTarget}
            onAsk={(message) => {
              setJustSent(true);
              void agent.send(message);
            }}
            reply={notice?.kind === "error" ? notice.text : (lastReply?.text ?? null)}
            replyError={notice?.kind === "error"}
            replyTo={replyTo}
            onClose={() => {
              // The target's card can't just close (the panel falls back to
              // it), so closing it clears the view, same as "Clear view".
              if (contentId === defaultPanelId && !practice) {
                clearView();
                return;
              }
              setInspected(null);
              // Mid-conversation, closing the panel keeps you with them.
              if (!practice) setFocus(null);
              setTrail([]);
            }}
            onReach={(id) => {
              update({ ...search, targetId: id });
              setInspected(id);
            }}
            onSelect={setPicked}
            // Practice happens in the plaza: walk up to them there.
            onPractice={PLAZA ? startPractice : undefined}
            talking={practice?.person.id === contentId}
            onExclude={(id) => update({ ...search, excluded: [...search.excluded, id] })}
            onRestore={(id) =>
              update({
                ...search,
                excluded: search.excluded.filter((entry) => entry !== id),
              })
            }
            onDraft={(chosen) =>
              void agent.send(
                `Draft the ask to ${result.people[chosen.people[1]].name} for an intro to ${result.people[chosen.people.at(-1)!].name}.`,
              )
            }
          />
          </motion.div>
        ) : null}
        </AnimatePresence>
        </div>

      </div>
      )}
    </div>
  );
}
