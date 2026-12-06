"use client";

import { motion } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import { type PathResult, type Route, tiesOf } from "./graph";
import { Avatar, initials } from "./avatar";
import { HOP_S, Signal } from "./signal";

type Box = { left: number; right: number; y: number };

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
// you're looking at, a quiet hover otherwise.
function rowClass(lit: boolean) {
  return `flex w-full items-center gap-2.5 rounded-full py-1 pr-3 pl-1 text-left transition-colors duration-200 ${
    lit ? "bg-brand text-brand-foreground" : "hover:bg-foreground/[0.05]"
  }`;
}

export function PathColumns({
  result,
  route,
  inspected,
  trail,
  onInspect,
  onFollow,
  onPickTarget,
}: {
  result: PathResult;
  route: Route | null;
  inspected: string | null;
  // With no search running: the people you've opened up, one per column.
  trail: string[];
  // Opens someone's own network as the column after `depth`.
  onFollow: (personId: string, depth: number) => void;
  // Opens the info panel for a person, and follows their route if they have one.
  onInspect: (personId: string, routeId?: string) => void;
  onPickTarget: (personId: string) => void;
}) {
  const canvas = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState<Record<string, Box>>({});

  const everyRoute = [...result.routes, ...result.leads];

  // The route each contact starts, and why it stands out.
  const routeFor: Record<string, Route> = {};
  for (const entry of everyRoute) {
    routeFor[entry.people[1]] ??= entry;
  }
  // Only middle-hoppers from the currently picked route, so the column
  // disappears when the best route is direct (no visual clash with the
  // straight connector-to-target line).
  const middles: string[] = [];
  if (route && route.people.length === 4 && !middles.includes(route.people[2])) {
    middles.push(route.people[2]);
  }

  const targets = result.candidates.length
    ? result.candidates.map((candidate) => candidate.person)
    : result.target
      ? [result.target]
      : [];

  // Everyone you know always shows; with a target selected, the ones off the
  // picked route are greyed out. The target sits in its own column, so it's
  // left out here.
  const targetIds = new Set(targets.map((t) => t.id));
  const visibleContacts = result.contacts.filter((c) => !targetIds.has(c.person.id));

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
  const layoutKey = JSON.stringify([result.search, route?.id, targets.length, trail]);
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
    // New columns appear on the right; bring them into view.
    root.parentElement?.scrollTo({ left: root.scrollWidth, behavior: "smooth" });
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    for (const node of root.querySelectorAll("[data-node]")) {
      observer.observe(node);
    }
    return () => observer.disconnect();
  }, [layoutKey]);

  // Keep the canvas quiet: owner→contact spokes always, network ties while
  // browsing, but drop the extra route hops that duplicate the bold route
  // line and visually crisscross the middle nodes.
  const faint: { key: string; d: string; dashed: boolean }[] = [];
  for (const contact of visibleContacts) {
    const from = boxes[result.owner.id];
    const to = boxes[contact.person.id];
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

  return (
    <div className="h-full overflow-auto">
      <div
        ref={canvas}
        className="relative flex min-h-full w-max min-w-full items-center gap-32 px-12 py-8"
      >
        <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
          {faint.map((edge) => (
            <motion.path
              key={edge.key}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.6, delay: 0.2 }}
              d={edge.d}
              fill="none"
              stroke="var(--line-strong)"
              strokeWidth={1.25}
              strokeDasharray={edge.dashed ? "4 5" : undefined}
            />
          ))}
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

        <div className="relative flex shrink-0 flex-col gap-2">
          <div
            data-node={result.owner.id}
            className="grid size-14 place-items-center rounded-full bg-foreground text-[13px] font-medium text-background"
          >
            {isPerson ? "You" : initials(result.owner.name)}
          </div>
        </div>

        <div className="relative z-10 flex shrink-0 flex-col gap-3">
          <ColumnTitle>
            People {isPerson ? "you" : "they"} know · {visibleContacts.length}
          </ColumnTitle>
          {visibleContacts.map((contact, index) => {
            const id = contact.person.id;
            const excluded = result.search.excluded.includes(id);
            const entry = routeFor[id];
            const on = lit.has(id);
            // Off the picked route: greyed out, still clickable.
            const faded = !on && (excluded || targets.length > 0);
            return (
              <motion.button
                key={id}
                type="button"
                data-node={id}
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: faded ? 0.45 : 1, x: 0 }}
                transition={{ duration: 0.45, delay: index * 0.05, ease: [0.2, 0.7, 0.2, 1] }}
                onClick={() => (browsing ? onFollow(id, 0) : onInspect(id, entry?.id))}
                aria-pressed={inspected === id}
                data-lit={on}
                className={rowClass(on)}
              >
                <Avatar id={id} name={contact.person.name} profileUrl={contact.person.profileUrl} />
                <span className={`truncate text-[14px] font-medium ${excluded ? "line-through" : ""}`}>
                  {contact.person.name}
                </span>
              </motion.button>
            );
          })}
        </div>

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
                onClick={() => onInspect(id)}
                aria-pressed={inspected === id}
                data-lit={lit.has(id)}
                className={rowClass(lit.has(id))}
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
    </div>
  );
}
