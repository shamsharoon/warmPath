"use client";

import { useEveAgent } from "eve/react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { fetchPathResult } from "./actions";
import { BrandDeals, type BrandDealsOutput } from "./brand-deals";
import { BRAND_DEALS_ASK, MOCK_BRAND_DEALS, MOCK_BRAND_DEALS_ON } from "./brand-deals-mock";
import { ChatPanel } from "./chat-panel";
import { findPaths, GOALS, NETWORKS, type PathResult, type Search } from "./graph";
import { Landing } from "./landing";
import { PathColumns } from "./path-columns";
import { PathMark } from "./path-mark";
import { PersonPanel } from "./person-panel";
import { practiceContextFor } from "@/features/practice/context";
import { unlockAudio } from "@/features/practice/use-voice";
import { Plaza } from "@/features/plaza/plaza";
import { PLAZA } from "@/lib/flags";
import type { PracticeContext } from "@/features/practice/types";

const EXAMPLES: Record<string, string[]> = {
  personal: [
    "Who can introduce me to Julian Cruzet?",
    "Who else works on pricing at Shopify?",
    "Tell me about Jonathan McKesey",
    "Find a teammate who's shipped something with vector databases",
    "Find brand deals for me",
  ],
  brand: ["Find a running creator for our campaign"],
};

function emptyResultFor(search: Search): PathResult {
  const owner: PathResult["owner"] = {
    id: "vinceklw",
    name: "Vincent Wong",
    profileUrl: "https://github.com/vinceklw",
  };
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

export function Workspace({ signOut }: { signOut: React.ReactNode }) {
  const agent = useEveAgent();
  const [networkId, setNetworkId] = useState("personal");
  // What the stage shows. The agent's latest graph search sets it; clicks
  // on the stage (corrections, candidates) adjust it without a round trip.
  const [local, setLocal] = useState<{ callId: string; search: Search } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [inspected, setInspected] = useState<string | null>(null);
  // People opened up while browsing with no search running.
  const [trail, setTrail] = useState<string[]>([]);
  // The person you walked up to, to rehearse the ask on.
  const [practice, setPractice] = useState<PracticeContext | null>(null);
  // "plaza" shows the same network as 3D people you can walk up to.
  const [view, setView] = useState<"map" | "plaza">("map");
  const [focus, setFocus] = useState<string | null>(null);
  // Times the mock brand deals were asked for (design work, no agent).
  const [mockAsks, setMockAsks] = useState(0);

  function send(text: string) {
    if (MOCK_BRAND_DEALS_ON && text === BRAND_DEALS_ASK) {
      setMockAsks((count) => count + 1);
      return;
    }
    void agent.send(text);
  }

  let latest: { callId: string; search: Search } | null = null;
  // Brand deals take over the stage until a newer route search arrives.
  let deals: { callId: string; output: BrandDealsOutput } | null =
    mockAsks > 0 ? { callId: `mock-${mockAsks}`, output: MOCK_BRAND_DEALS } : null;
  for (const message of agent.messages) {
    for (const part of message.parts) {
      if (part.type !== "tool" || part.state !== "completed") {
        continue;
      }
      if (part.name === "find_warm_path") {
        const output = part.output as { search: Search };
        latest = { callId: part.callId, search: output.search };
        deals = null;
      }
      if (part.name === "find_brand_deals") {
        deals = { callId: part.callId, output: part.output as BrandDealsOutput };
      }
    }
  }
  // The agent's newest stage result. A click on the stage records it as
  // seen, so the click wins until the agent sends something newer.
  const newestCallId = deals?.callId ?? latest?.callId ?? "";
  const showDeals = deals !== null && local?.callId !== newestCallId;

  const fromAgent = latest !== null && deals === null && local?.callId !== latest.callId;
  const search: Search = fromAgent
    ? latest!.search
    : (local?.search ?? { networkId, excluded: [] });

  // "personal" reads Supabase via a server action. "brand" stays on the
  // fixture (no brand data in Supabase yet).
  const useLive = search.networkId === "personal";
  const [liveResult, setLiveResult] = useState<PathResult | null>(null);
  const searchKey = JSON.stringify(search);
  useEffect(() => {
    // The fixture network never reads liveResult, so there's nothing to reset.
    if (!useLive) {
      return;
    }
    let cancelled = false;
    fetchPathResult(search).then((r) => {
      if (!cancelled) setLiveResult(r);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchKey, useLive]);
  // Keep the last live result visible while a new fetch is in flight so we
  // never fall back to the fixture under the personal network.
  const result = useLive
    ? (liveResult ?? emptyResultFor(search))
    : findPaths(search);

  const everyRoute = [...result.routes, ...result.leads];
  const route =
    everyRoute.find((entry) => entry.id === picked) ??
    result.routes[0] ??
    result.leads[0] ??
    null;

  // Only show the panel for someone who is still on screen.
  const panelId = inspected && result.people[inspected] ? inspected : null;
  // Keep the last person's info in the panel while it slides shut.
  const [shownId, setShownId] = useState<string | null>(null);
  if (panelId && panelId !== shownId) {
    setShownId(panelId);
  }
  const contentId = panelId ?? (shownId && result.people[shownId] ? shownId : null);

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
    setPicked(null);
    setTrail([]);
  }

  // Pre-interaction state: nothing has entered the stage yet. Flips on the
  // first chat message, the first agent tool result, or any local edit.
  const hasInteracted =
    fromAgent || local !== null || agent.messages.length > 0 || mockAsks > 0;
  const landingPeople = result.contacts.map((entry) => entry.person);

  return (
    <div className="grid h-dvh grid-rows-[auto_1fr]">
      <header className="flex items-center gap-4 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <PathMark className="size-6" />
          <span className="text-[16px] font-semibold tracking-tight">Kwok&apos;s Path</span>
        </div>

        <div className="flex rounded-full bg-foreground/[0.06] p-0.5 text-[13px] font-medium">
          {NETWORKS.map((network) => (
            <button
              key={network.id}
              type="button"
              aria-pressed={view === "map" && search.networkId === network.id}
              onClick={() => {
                setView("map");
                setPractice(null);
                setFocus(null);
                setNetworkId(network.id);
                update({ networkId: network.id, excluded: [] });
              }}
              className="rounded-full px-3 py-1 text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm"
            >
              {network.id === "personal" ? "My network" : network.name}
            </button>
          ))}
          {PLAZA ? (
            <button
              type="button"
              aria-pressed={view === "plaza"}
              onClick={() => {
                setView("plaza");
                setInspected(null);
              }}
              className="rounded-full px-3 py-1 text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm"
            >
              Plaza
            </button>
          ) : null}
        </div>

        <span className="ml-auto rounded-full bg-foreground/[0.06] px-2.5 py-1 text-[12px] font-medium text-muted-foreground">
          Mock data
        </span>
        {signOut}
      </header>

      {!hasInteracted && !(PLAZA && view === "plaza") ? (
        <Landing
          owner={result.owner}
          people={landingPeople}
          busy={agent.status !== "idle"}
          onSend={send}
          onPickPerson={(id) => {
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
              key={showDeals ? `deals-${deals!.callId}` : (search.goal ?? result.target?.id ?? "start")}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="text-[20px] font-semibold tracking-tight"
            >
              {showDeals
                ? "Your brand deals"
                : search.goal
                ? (GOALS[search.goal] ?? search.goal)
                : result.target
                  ? `Routes to ${result.target.name}`
                  : "Who do you want to reach?"}
            </motion.h1>
            {showDeals ? (
              <p className="text-[14px] text-muted-foreground">
                <span className="font-medium text-foreground">{deals!.output.brands.length}</span>{" "}
                {deals!.output.brands.length === 1 ? "brand" : "brands"}
                {deals!.output.fromSaved ? ", from saved research" : ""}
              </p>
            ) : result.target ? (
              <p className="text-[14px] text-muted-foreground">
                <span className="font-medium text-foreground">
                  {result.routes.length}
                </span>{" "}
                {result.routes.length === 1 ? "route" : "routes"}
                {result.leads.length > 0 ? `, ${result.leads.length} to verify` : ""}
              </p>
            ) : null}
          </div>
          {showDeals ? (
            <BrandDeals
              output={deals!.output}
              busy={agent.status !== "idle"}
              onSend={(message) => void agent.send(message)}
            />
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
          ) : (
          <PathColumns
            result={result}
            route={route}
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
          />
          )}
        </main>

        {/* Slides open and shut by animating its width; the stage reflows with it. */}
        <div
          aria-hidden={!panelId}
          inert={!panelId}
          className={`hidden shrink-0 overflow-hidden transition-[width,opacity] duration-[350ms] ease-sweep motion-reduce:transition-none lg:block ${
            panelId ? "w-[19.5rem] opacity-100" : "w-0 opacity-0"
          }`}
        >
        <AnimatePresence mode="wait" initial={false}>
        {contentId ? (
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
            busy={agent.status !== "idle"}
            onClose={() => {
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

        <div className="h-[22rem] shrink-0 lg:ml-2 lg:h-auto lg:w-[18.5rem]">
        <ChatPanel
          messages={agent.messages}
          busy={agent.status !== "idle"}
          error={agent.error ? agent.error.message : null}
          examples={EXAMPLES[search.networkId] ?? []}
          onSend={send}
          onStop={() => void agent.cancel().catch(() => {})}
          onClear={() => {
            // Stop any reply still running, then start a fresh conversation
            // and put the stage back to the people you know.
            if (agent.status === "busy") {
              agent.cancel().catch(() => {});
            }
            agent.newSession();
            setLocal(null);
            setPractice(null);
            setPicked(null);
            setInspected(null);
            setTrail([]);
          }}
        />
        </div>
      </div>
      )}
    </div>
  );
}
