"use client";

import { AnimatePresence, motion } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import { type PathResult, type Route, tiesOf } from "./graph";
import { Avatar, initials } from "./avatar";
import { HOP_S, Signal } from "./signal";

type Box = { left: number; right: number; y: number };

const EASE = [0.2, 0.7, 0.2, 1] as const;
// Once routes land: people off every route fade out, then the ones left
// slide into place.
const LEAVE_S = 0.3;
const SETTLE_S = 0.7;
const SETTLE_DELAY_S = 0.15;

function curve(from: Box, to: Box) {
  const mid = (from.right + to.left) / 2;
  return `M${from.right},${from.y} C${mid},${from.y} ${mid},${to.y} ${to.left},${to.y}`;
}

function ColumnTitle({ children }: { children: React.ReactNode }) {

  return (
    <p className="pb-0.5 text-[12px] font-medium text-muted-foreground">
      {children}
    </p>
  );
}

// One look for every person row: Stan purple when they're on the path
// you're looking at, a dull muted purple when they're on one of the other
// routes, a quiet hover otherwise.
function rowClass(lit: boolean, alt = false) {
  return `flex w-full items-center gap-2.5 rounded-full py-1 pr-3 pl-1 text-left transition-colors duration-200 ${
    lit
      ? "bg-brand text-brand-foreground"
      : alt
        ? // Name and photo faded like the greyed-out rows; only the tint stays.
          "bg-brand/15 hover:bg-brand/25 [&>*]:opacity-45"
        : "hover:bg-foreground/[0.05]"
  }`;
}

export function PathColumns({
  result,
  route,
  pending = false,
  inspected,
  trail,
  onInspect,
  onFollow,
  onPickTarget,
  onPickConnector,
}: {
  result: PathResult;
  route: Route | null;
  // Routes to a new target are still loading: keep everyone on screen.
  pending?: boolean;
  inspected: string | null;
  // With no search running: the people you've opened up, one per column.
  trail: string[];
  // Opens someone's own network as the column after `depth`.
  onFollow: (personId: string, depth: number) => void;
  // Opens the info panel for a person, and follows their route if they have one.
  onInspect: (personId: string, routeId?: string) => void;
  onPickTarget: (personId: string) => void;
  // Click an alt connector pill with no routed path to route through them.
  // Used so the drawn route line redraws through the clicked person.
  onPickConnector?: (connectorId: string | null) => void;
}) {
  const canvas = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState<Record<string, Box>>({});

  const everyRoute = [...result.routes, ...result.leads];

  // The route each contact starts, and why it stands out.
  const routeFor: Record<string, Route> = {};
  for (const entry of everyRoute) {
    routeFor[entry.people[1]] ??= entry;
  }
  // Middle-hoppers from every route, so the other routes have somewhere to
  // draw through. The column disappears when every route is direct.
  const middles: string[] = [];
  const routeForMiddle: Record<string, Route> = {};
  for (const entry of route ? [route, ...everyRoute] : everyRoute) {
    if (entry.people.length !== 4) continue;
    const id = entry.people[2];
    if (!middles.includes(id)) middles.push(id);
    routeForMiddle[id] ??= entry;
  }

  // The routes you aren't looking at, as grey dashed lines: every hop from
  // you to the target, minus the hops the picked route already draws.
  const pairsOf = (entry: Route) =>
    entry.people.slice(1).map((to, i) => ({ from: entry.people[i], to }));
  const picked = new Set(route ? pairsOf(route).map((p) => `${p.from}>${p.to}`) : []);
  const others = new Map<string, { from: string; to: string }>();
  for (const entry of everyRoute) {
    if (entry.id === route?.id) continue;
    for (const pair of pairsOf(entry)) {
      const key = `${pair.from}>${pair.to}`;
      if (!picked.has(key)) others.set(key, pair);
    }
  }

  const targets = result.candidates.length
    ? result.candidates.map((candidate) => candidate.person)
    : result.target
      ? [result.target]
      : [];

  // Everyone you know shows while browsing. With a target selected, only the
  // people who start a route to them stay (plus anyone you've ruled out, so
  // you can bring them back). The target sits in its own column, so it's
  // left out here.
  // Only show the first-hop connector of the currently picked route.
  // Direct routes (You → Target, 2 people) leave the column empty — no
  // irrelevant contacts cluttering the line.
  // One pill for the picked route's connector (if any), plus up to 2
  // alternate connectors from other routes — so the stage always offers a
  // few ways in even when the best route is direct.
  const MAX_ALT_CONNECTORS = 2;
  const targetIds = new Set(targets.map((t) => t.id));
  const pickedConnectorId =
    route && route.people.length >= 3 ? route.people[1] : null;
  const allowedConnectors = new Set<string>();
  if (pickedConnectorId) allowedConnectors.add(pickedConnectorId);
  if (targets.length > 0 && !pending) {
    // Alt connectors from any 3+ hop route the ranker still returned.
    const altRoutes = [...everyRoute]
      .filter((r) => r.people.length >= 3)
      .sort((a, b) => (b.weakest ?? 0) - (a.weakest ?? 0));
    for (const r of altRoutes) {
      const first = r.people[1];
      if (!first || targetIds.has(first) || allowedConnectors.has(first)) continue;
      allowedConnectors.add(first);
      if (allowedConnectors.size >= MAX_ALT_CONNECTORS + (pickedConnectorId ? 1 : 0)) break;
    }
    // Backfill from the raw tie graph for direct routes where the ranker
    // dropped detours. Lets us surface alt intros without the ranker's say.
    if (allowedConnectors.size < MAX_ALT_CONNECTORS + (pickedConnectorId ? 1 : 0)) {
      const ownerTies = new Set(
        (result.ties?.[result.owner.id] ?? [])
          .filter((hop) => hop.strength >= 2)
          .map((hop) => hop.to),
      );
      for (const target of targets) {
        const theirTies = result.ties?.[target.id] ?? [];
        const ranked = [...theirTies]
          .filter((hop) => ownerTies.has(hop.to) && !targetIds.has(hop.to) && hop.to !== result.owner.id)
          .sort((a, b) => b.strength - a.strength);
        for (const hop of ranked) {
          if (allowedConnectors.has(hop.to)) continue;
          allowedConnectors.add(hop.to);
          if (allowedConnectors.size >= MAX_ALT_CONNECTORS + (pickedConnectorId ? 1 : 0)) break;
        }
        if (allowedConnectors.size >= MAX_ALT_CONNECTORS + (pickedConnectorId ? 1 : 0)) break;
      }
    }
  }
  // Browsing (no target): the best 8 people you know (graph-live ranks
  // them: closeness, reach, companies), with a button for the rest. With a
  // target we're already filtering down to connectors.
  const BROWSE_CAP = 8;
  const [showAll, setShowAll] = useState(false);
  const browseContacts = result.contacts.filter((c) => !targetIds.has(c.person.id));
  const capped = !(targets.length > 0 && !pending) && !showAll && browseContacts.length > BROWSE_CAP;
  const visibleContacts =
    targets.length > 0 && !pending
      ? result.contacts.filter(
          (c) => !targetIds.has(c.person.id) && allowedConnectors.has(c.person.id),
        )
      : capped
        ? browseContacts.slice(0, BROWSE_CAP)
        : browseContacts;
  const canToggle = !(targets.length > 0 && !pending) && browseContacts.length > BROWSE_CAP;

  // Browsing: each person you open gets a column of who they know.
  const browsing = targets.length === 0;
  const shown = new Set([result.owner.id, ...result.contacts.map((c) => c.person.id)]);
  const networks = (browsing ? trail : []).map((id) => {
    const base = result.ties?.[id] ?? tiesOf(id);
    const ties = base.filter((hop) => !shown.has(hop.to));
    for (const hop of ties) {
      shown.add(hop.to);
    }
    return { id, ties };
  }).filter((column) => column.ties.length > 0);

  // Lines connect the cards, so measure where the cards landed.
  const layoutKey = JSON.stringify([
    result.search,
    pending,
    route?.id,
    everyRoute.map((entry) => entry.id),
    targets.length,
    trail,
    // Show all / Show top 8 adds and removes rows: re-measure the lines.
    visibleContacts.map((contact) => contact.person.id),
  ]);
  useLayoutEffect(() => {
    const root = canvas.current;
    if (!root) {
      return;
    }
    const measure = () => {
      const base = root.getBoundingClientRect();
      const next: Record<string, Box> = {};
      for (const node of root.querySelectorAll<HTMLElement>("[data-node]")) {
        const rect = node.getBoundingClientRect();
        const avatar = node.querySelector("[data-avatar]")?.getBoundingClientRect() ?? rect;
        next[node.dataset.node!] = {
          left: avatar.left - base.left,
          right: rect.right - base.left,
          y: rect.top - base.top + rect.height / 2,
        };
      }
      setBoxes(next);
    };
    measure();
    // Cards slide into place after a change; keep measuring every frame
    // until they settle so the lines move with them.
    let frame = 0;
    const until = performance.now() + (SETTLE_DELAY_S + SETTLE_S + 0.2) * 1000;
    const follow = () => {
      measure();
      if (performance.now() < until) frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    // New columns appear on the right; bring them into view.
    root.parentElement?.scrollTo({ left: root.scrollWidth, behavior: "smooth" });
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    for (const node of root.querySelectorAll("[data-node]")) {
      observer.observe(node);
    }
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [layoutKey]);

  // Keep the canvas quiet: owner→contact spokes always, network ties while
  // browsing, but drop the extra route hops that duplicate the bold route
  // line and visually crisscross the middle nodes.
  const faint: { key: string; d: string; dashed: boolean }[] = [];
  for (const contact of visibleContacts) {
    const from = boxes[result.owner.id];
    const to = boxes[contact.person.id];
    // Drawn dashed below instead, as the start of another route.
    if (others.has(`${result.owner.id}>${contact.person.id}`)) continue;
    if (from && to) {
      faint.push({ key: contact.person.id, d: curve(from, to), dashed: false });
    }
  }

  for (const column of networks) {
    for (const hop of column.ties) {
      if (boxes[hop.from] && boxes[hop.to]) {
        faint.push({ key: `${hop.from}>${hop.to}`, d: curve(boxes[hop.from], boxes[hop.to]), dashed: false });
      }
    }
  }

  const otherLines: { key: string; d: string }[] = [];
  for (const [key, pair] of others) {
    if (boxes[pair.from] && boxes[pair.to]) {
      otherLines.push({ key, d: curve(boxes[pair.from], boxes[pair.to]) });
    }
  }

  const isPerson = result.search.networkId === "personal";

  // When a column `hops` hops away from you should fade in: just as the line
  // drawn one hop at a time reaches it.
  const arriveAt = (hops: number) => Math.max(0, hops * HOP_S - 0.1);

  // The signal from you to whoever is open in the info panel.
  const focus: { from: string; to: string }[] = [];
  if (networks.length > 0) {
    let from = result.owner.id;
    for (const id of trail) {
      focus.push({ from, to: id });
      from = id;
    }
  } else if (inspected && inspected !== result.owner.id) {
    const along = route?.people.includes(inspected)
      ? route
      : everyRoute.find((entry) => entry.people.includes(inspected));
    if (along) {
      for (const hop of along.hops) {
        focus.push({ from: hop.from, to: hop.to });
        if (hop.to === inspected) break;
      }
    } else if (result.contacts.some((contact) => contact.person.id === inspected)) {
      focus.push({ from: result.owner.id, to: inspected });
    }
  }


  let signal: {
    segments: { key: string; d: string }[];
    to: { key: string; x: number; y: number };
  } | null = null;
  const lastHop = focus.at(-1);
  if (boxes[result.owner.id] && lastHop && focus.every((hop) => boxes[hop.from] && boxes[hop.to])) {
    signal = {
      segments: focus.map((hop) => ({
        key: `${hop.from}>${hop.to}`,
        d: curve(boxes[hop.from], boxes[hop.to]),
      })),
      // Person avatars are 36px circles at the left of their row.
      to: { key: lastHop.to, x: boxes[lastHop.to].left + 18, y: boxes[lastHop.to].y },
    };
  }

  // Everyone on the selected route, plus everyone along the path to
  // whoever is open in the info panel, lights up.
  const lit = new Set(route?.people ?? []);
  for (const hop of focus) {
    lit.add(hop.from);
    lit.add(hop.to);
  }
  if (inspected) {
    lit.add(inspected);
  }
  lit.delete(result.owner.id);

  // People on the routes you aren't looking at.
  const alt = new Set<string>();
  for (const pair of others.values()) {
    alt.add(pair.from);
    alt.add(pair.to);
  }
  alt.delete(result.owner.id);
  for (const id of lit) alt.delete(id);

  return (
    <motion.div layoutScroll className="h-full overflow-auto">
      <div
        ref={canvas}
        className="stage-canvas relative flex min-h-full w-full items-center justify-center gap-32 px-12 pt-8 pb-40"
      >
        <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
          <AnimatePresence>
            {faint.map((edge) => (
              <motion.path
                key={edge.key}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: LEAVE_S } }}
                transition={{ duration: 0.6, delay: 0.2 }}
                d={edge.d}
                fill="none"
                stroke="var(--line-strong)"
                strokeWidth={1.25}
                strokeDasharray={edge.dashed ? "4 5" : undefined}
              />
            ))}
          </AnimatePresence>
          <AnimatePresence>
            {otherLines.map((edge) => (
              <motion.path
                key={`other-${edge.key}`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: LEAVE_S } }}
                transition={{ duration: 0.6, delay: 0.2 }}
                d={edge.d}
                fill="none"
                stroke="var(--muted-foreground)"
                strokeOpacity={0.45}
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeDasharray="5 6"
              />
            ))}
          </AnimatePresence>
          {route ? (
            <g key={route.id}>
              {route.hops.map((hop, index) =>
                boxes[hop.from] && boxes[hop.to] ? (
                  <path
                    key={hop.to}
                    d={curve(boxes[hop.from], boxes[hop.to])}
                    pathLength={1}
                    fill="none"
                    stroke="var(--brand)"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeDasharray={route.status === "lead" ? "0.03 0.04" : 1}
                    className={route.status === "lead" ? undefined : "route-draw"}
                    // One hop after another, from you to the target.
                    style={{ animationDelay: `${index * HOP_S}s`, animationDuration: `${HOP_S}s` }}
                  />
                ) : null,
              )}
            </g>
          ) : null}
          {signal ? (
            <Signal segments={signal.segments} to={signal.to} />
          ) : null}
        </svg>

        <motion.div
          layoutId="requester-node"
          transition={{ type: "spring", stiffness: 280, damping: 32 }}
          className="relative z-10 flex shrink-0 flex-col items-center gap-1.5"
        >
          <div
            data-node={result.owner.id}
            data-avatar
            className="path-composer rounded-full"
            data-busy
            style={{ borderRadius: 9999 }}
          >
            <Avatar
              id={result.owner.id}
              name={result.owner.name ?? "You"}
              profileUrl={result.owner.profileUrl}
              size={56}
            />
          </div>
          <span className="text-[12px] font-medium text-foreground/80">
            {isPerson ? "You" : result.owner.name}
          </span>
        </motion.div>

        {visibleContacts.length > 0 ? (
        <div className="relative z-10 flex shrink-0 flex-col gap-3">
          {/* Rides along as the column shrinks around the people left. */}
          <motion.div
            layout="position"
            transition={{ layout: { duration: SETTLE_S, delay: SETTLE_DELAY_S, ease: EASE } }}
          >
            <ColumnTitle>
              {targets.length > 0 && !pending ? "Who can get you there" : `People ${isPerson ? "you" : "they"} know`} ·{" "}
              {capped ? `top ${visibleContacts.length} of ${browseContacts.length}` : visibleContacts.length}
            </ColumnTitle>
          </motion.div>
          <AnimatePresence mode="popLayout">
          {visibleContacts.map((contact, index) => {
            const id = contact.person.id;
            const excluded = result.search.excluded.includes(id);
            const entry = routeFor[id];
            const on = lit.has(id);
            const onOther = !excluded && alt.has(id);
            // Off every route: greyed out, still clickable.
            const faded = !on && !onOther && (excluded || targets.length > 0);
            return (
              <motion.button
                key={id}
                layout="position"
                type="button"
                data-node={id}
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: faded ? 0.45 : 1, x: 0 }}
                exit={{ opacity: 0, x: -10, scale: 0.97, transition: { duration: LEAVE_S, ease: EASE } }}
                transition={{
                  duration: 0.45,
                  delay: index * 0.05,
                  ease: EASE,
                  layout: { duration: SETTLE_S, delay: SETTLE_DELAY_S, ease: EASE },
                }}
                onClick={() => {
                  if (browsing) {
                    onFollow(id, 0);
                    return;
                  }
                  if (entry?.id) {
                    onInspect(id, entry.id);
                  } else {
                    // No ranked route through this alt — ask the workspace
                    // to synthesize one so the drawn line routes through them.
                    onPickConnector?.(id);
                    onInspect(id);
                  }
                }}
                aria-pressed={inspected === id}
                data-lit={on}
                className={`${rowClass(on, onOther)} transition-all hover:-translate-y-[1px] hover:shadow-sm`}
              >
                <div
                  className={`rounded-full ring-2 ring-offset-1 ring-offset-background ${
                    contact.strength >= 3
                      ? "ring-brand/70"
                      : contact.strength === 2
                        ? "ring-brand/40"
                        : "ring-foreground/15"
                  }`}
                >
                  <Avatar id={id} name={contact.person.name} profileUrl={contact.person.profileUrl} />
                </div>
                <span className={`truncate text-[14px] font-medium ${excluded ? "line-through" : ""}`}>
                  {contact.person.name}
                </span>
              </motion.button>
            );
          })}
          </AnimatePresence>
          {canToggle ? (
            <button
              type="button"
              onClick={() => setShowAll(!showAll)}
              className="w-fit rounded-full px-3 py-1 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
            >
              {showAll ? `Show top ${BROWSE_CAP}` : `Show all ${browseContacts.length}`}
            </button>
          ) : null}
        </div>
        ) : null}

        {middles.length > 0 ? (
          <motion.div
            key={`through-${result.search.goal ?? result.target?.id}`}
            className="relative z-10 flex shrink-0 flex-col gap-3"
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            // Appears as the line reaches them, after you and your contact.
            transition={{ duration: 0.35, delay: arriveAt(2) }}
          >
            <ColumnTitle>Through them</ColumnTitle>
            {middles.map((id) => (
              <button
                key={id}
                type="button"
                data-node={id}
                onClick={() => onInspect(id, routeForMiddle[id]?.id)}
                aria-pressed={inspected === id}
                data-lit={lit.has(id)}
                // On another route: muted purple, like the contacts.
                className={rowClass(lit.has(id), alt.has(id))}
              >
                <Avatar id={id} name={result.people[id].name} profileUrl={result.people[id].profileUrl} />
                <span className="text-[14px] font-medium">{result.people[id].name}</span>
              </button>
            ))}
          </motion.div>
        ) : null}

        {networks.map((column, depth) => (
          <motion.div
            key={column.id}
            className="relative z-10 flex shrink-0 flex-col gap-3"
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.45, delay: 0.15 }}
          >
            <ColumnTitle>Who {result.people[column.id].name.split(" ")[0]} knows</ColumnTitle>
            {column.ties.map((hop) => (
              <button
                key={hop.to}
                type="button"
                data-node={hop.to}
                onClick={() => onFollow(hop.to, depth + 1)}
                aria-pressed={inspected === hop.to}
                data-lit={lit.has(hop.to)}
                className={rowClass(lit.has(hop.to))}
              >
                <Avatar id={hop.to} name={result.people[hop.to].name} profileUrl={result.people[hop.to].profileUrl} />
                <span className="truncate text-[14px] font-medium">{result.people[hop.to].name}</span>
              </button>
            ))}
          </motion.div>
        ))}

        {targets.length > 0 ? (
          <motion.div
            key={result.search.goal ?? result.target?.id}
            className="relative z-10 flex shrink-0 flex-col gap-3"
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            // Appears as the line reaches them, after the last hop.
            transition={{ duration: 0.35, delay: route ? arriveAt(route.hops.length) : 0.3 }}
          >
            <ColumnTitle>{result.search.goal ? "Who fits" : "Who you want to reach"}</ColumnTitle>
            {targets.map((target) => {
              const chosen = target.id === result.target?.id;
              const on = lit.has(target.id);
              return (
                <button
                  key={target.id}
                  type="button"
                  data-node={chosen ? target.id : undefined}
                  onClick={() => (chosen ? onInspect(target.id) : onPickTarget(target.id))}
                  aria-pressed={inspected === target.id}
                  data-lit={on}
                  className={rowClass(on)}
                >
                  <Avatar id={target.id} name={target.name} profileUrl={target.profileUrl} />
                  <span className="truncate text-[14px] font-medium">{target.name}</span>
                </button>
              );
            })}
          </motion.div>
        ) : null}
      </div>
    </motion.div>
  );
}
