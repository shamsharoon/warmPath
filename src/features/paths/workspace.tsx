"use client";

import { useEveAgent } from "eve/react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { fetchPathResult } from "./actions";
import { ChatPanel } from "./chat-panel";
import { findPaths, GOALS, NETWORKS, type PathResult, type Search } from "./graph";
import { Landing } from "./landing";
import { PathColumns } from "./path-columns";
import { PathMark } from "./path-mark";
import { PersonPanel } from "./person-panel";

const EXAMPLES: Record<string, string[]> = {
  personal: [
    "Who can introduce me to Julian Cruzet?",
    "Who else works on pricing at Shopify?",
    "Tell me about Jonathan McKesey",
    "Find a teammate who's shipped something with vector databases",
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

  let latest: { callId: string; search: Search } | null = null;
  for (const message of agent.messages) {
    for (const part of message.parts) {
      if (
        part.type === "tool" &&
        part.name === "find_warm_path" &&
        part.state === "completed"
      ) {
        const output = part.output as { search: Search };
        latest = { callId: part.callId, search: output.search };
      }
    }
  }

  const fromAgent = latest !== null && local?.callId !== latest.callId;
  const search: Search = fromAgent
    ? latest!.search
    : (local?.search ?? { networkId, excluded: [] });

  // "personal" reads Supabase via a server action. "brand" stays on the
  // fixture (no brand data in Supabase yet).
  const useLive = search.networkId === "personal";
  const [liveResult, setLiveResult] = useState<PathResult | null>(null);
  const searchKey = JSON.stringify(search);
  useEffect(() => {
    if (!useLive) {
      setLiveResult(null);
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

  function update(next: Search) {
    setLocal({ callId: latest?.callId ?? "", search: next });
    setPicked(null);
    setTrail([]);
  }

  // Pre-interaction state: nothing has entered the stage yet. Flips on the
  // first chat message, the first agent tool result, or any local edit.
  const hasInteracted = fromAgent || local !== null || agent.messages.length > 0;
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
              aria-pressed={search.networkId === network.id}
              onClick={() => {
                setNetworkId(network.id);
                update({ networkId: network.id, excluded: [] });
              }}
              className="rounded-full px-3 py-1 text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm"
            >
              {network.id === "personal" ? "My network" : network.name}
            </button>
          ))}
        </div>

        <span className="ml-auto rounded-full bg-foreground/[0.06] px-2.5 py-1 text-[12px] font-medium text-muted-foreground">
          Mock data
        </span>
        {signOut}
      </header>

      {!hasInteracted ? (
        <Landing
          owner={result.owner}
          people={landingPeople}
          busy={agent.status !== "idle"}
          onSend={(text) => void agent.send(text)}
          onPickPerson={(id) => {
            update({ ...search, targetId: id });
            setInspected(id);
          }}
        />
      ) : (
      <div
        className="flex min-h-0 flex-col gap-2 px-2 pb-2 lg:flex-row lg:gap-0"
      >
        <main className="grid min-h-0 min-w-0 flex-1 grid-rows-[auto_minmax(0,1fr)] rounded-2xl bg-stage">
          <div className="flex items-baseline gap-3 px-6 pt-5">
            <motion.h1
              key={search.goal ?? result.target?.id ?? "start"}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="text-[20px] font-semibold tracking-tight"
            >
              {search.goal
                ? (GOALS[search.goal] ?? search.goal)
                : result.target
                  ? `Routes to ${result.target.name}`
                  : "Who do you want to reach?"}
            </motion.h1>
            {result.target ? (
              <p className="text-[14px] text-muted-foreground">
                <span className="font-medium text-foreground">
                  {result.routes.length}
                </span>{" "}
                {result.routes.length === 1 ? "route" : "routes"}
                {result.leads.length > 0 ? `, ${result.leads.length} to verify` : ""}
              </p>
            ) : null}
          </div>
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
              setTrail([]);
            }}
            onReach={(id) => {
              update({ ...search, targetId: id });
              setInspected(id);
            }}
            onSelect={setPicked}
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
          onSend={(message) => void agent.send(message)}
          onStop={() => void agent.cancel().catch(() => {})}
          onClear={() => {
            // Stop any reply still running, then start a fresh conversation
            // and put the stage back to the people you know.
            if (agent.status === "busy") {
              agent.cancel().catch(() => {});
            }
            agent.newSession();
            setLocal(null);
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
