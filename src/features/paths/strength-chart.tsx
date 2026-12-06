"use client";

import { motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "./avatar";
import type { PathResult } from "./graph";

// Your strongest ties as packed circles: the bigger the circle, the stronger
// the connection, scored out of 100. The strongest sits in the middle and the
// rest pack around it. Drag a circle and the others make room, then drift
// back together. Clicking someone mutes everyone else and opens their card.

// Enough people that the weaker ties make a scatter of small circles.
export const TOP_TIES = 30;

const GAP = 0.06;

// How close you are to someone, out of 100. Tie strength (0 to 3) is most of
// it; the rest tells apart people with the same strength: where the server
// ranked them (it weighs evidence, reach and companies), whether the tie has
// evidence behind it, and how many people they know.
export function tieScore(
  contact: PathResult["contacts"][number],
  index: number,
  total: number,
  result: PathResult,
): number {
  const hop = (result.ties?.[result.owner.id] ?? []).find((entry) => entry.to === contact.person.id);
  const strength = (Math.max(0, Math.min(3, contact.strength)) / 3) * 55;
  const evidence = hop?.evidence || hop?.sourceUrl ? 10 : 0;
  const reach = (Math.min((result.ties?.[contact.person.id] ?? []).length, 8) / 8) * 15;
  const rank = (total > 1 ? 1 - index / (total - 1) : 1) * 20;
  return Math.round(Math.max(1, Math.min(100, strength + evidence + reach + rank)));
}

// Radius from a score out of 100. Steeply curved so your closest people are
// big and loose ties are small dots: a 100 is about seven times as wide as
// a 25.
const radiusFor = (score: number) => 0.12 + 1.4 * Math.pow(score / 100, 2.2);

type Placed = { x: number; y: number; r: number };

// Greedy packing for the starting layout: each circle, biggest first, takes
// the spot nearest the middle where it touches one or two circles already
// placed without overlapping any.
function pack(radii: number[]): Placed[] {
  const placed: Placed[] = [];
  const fits = (x: number, y: number, r: number) =>
    placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.r + r + GAP - 1e-6);
  for (const r of radii) {
    if (placed.length === 0) {
      placed.push({ x: 0, y: 0, r });
      continue;
    }
    let best: Placed | null = null;
    let bestDistance = Infinity;
    const consider = (x: number, y: number) => {
      const distance = Math.hypot(x, y);
      if (distance < bestDistance && fits(x, y, r)) {
        best = { x, y, r };
        bestDistance = distance;
      }
    };
    for (let i = 0; i < placed.length; i += 1) {
      const a = placed[i];
      const da = a.r + r + GAP;
      for (let step = 0; step < 24; step += 1) {
        const angle = (step / 24) * Math.PI * 2;
        consider(a.x + Math.cos(angle) * da, a.y + Math.sin(angle) * da);
      }
      for (let j = i + 1; j < placed.length; j += 1) {
        const b = placed[j];
        const db = b.r + r + GAP;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d === 0 || d > da + db || d < Math.abs(da - db)) continue;
        const along = (da * da - db * db + d * d) / (2 * d);
        const h = Math.sqrt(Math.max(0, da * da - along * along));
        const mx = a.x + (dx * along) / d;
        const my = a.y + (dy * along) / d;
        consider(mx + (-dy * h) / d, my + (dx * h) / d);
        consider(mx - (-dy * h) / d, my - (dx * h) / d);
      }
    }
    placed.push(best ?? { x: 0, y: bestDistance, r });
  }
  return placed;
}

// A circle in the simulation, in chart units. px/py is where it was last
// frame (Verlet): the difference is its velocity.
type Node = { id: string; r: number; x: number; y: number; px: number; py: number };

const LEGEND = [100, 75, 50, 25];

export function StrengthChart({
  result,
  selected,
  onSelect,
}: {
  result: PathResult;
  // The person whose card is open; everyone else is muted.
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  const reduced = useReducedMotion();

  const bubbles = useMemo(() => {
    const top = result.contacts.slice(0, TOP_TIES);
    const scored = top
      .map((contact, index) => {
        const score = tieScore(contact, index, top.length, result);
        return { contact, score, r: radiusFor(score) };
      })
      .sort((a, b) => b.r - a.r);
    const placed = pack(scored.map((entry) => entry.r));
    return scored.map((entry, index) => ({ ...entry, home: placed[index] }));
  }, [result]);

  // Live positions. Kept across reloads of the same people (e.g. a photo
  // was found), so the chart doesn't jump back to its starting layout.
  const nodes = useRef(new Map<string, Node>());
  const [pos, setPos] = useState<Record<string, { x: number; y: number }>>({});
  const [heldId, setHeldId] = useState<string | null>(null);

  // Fit the starting layout into the stage. The scale is fixed per layout,
  // not per frame, so nothing zooms while you drag.
  const frame = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      setBox({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const homes = bubbles.map((bubble) => bubble.home);
  const minX = Math.min(0, ...homes.map((b) => b.x - b.r));
  const maxX = Math.max(0, ...homes.map((b) => b.x + b.r));
  const minY = Math.min(0, ...homes.map((b) => b.y - b.r));
  const maxY = Math.max(0, ...homes.map((b) => b.y + b.r));
  const legendR = radiusFor(100);
  const wide = box.width > 900;
  // Room for the composer at the bottom, and for the legend on the right
  // (kept on both sides so the cluster sits in the middle of the card).
  // Every circle drifts toward 0,0, so 0,0 goes at the center.
  const usableW = Math.max(0, box.width - 48 - (wide ? 400 : 0));
  const usableH = Math.max(0, box.height - 160);
  const halfW = Math.max(-minX, maxX) || 1;
  const halfH = Math.max(-minY, maxY) || 1;
  const k = Math.min(usableW / (2 * halfW), usableH / (2 * halfH), 140);
  const originX = box.width / 2;
  const originY = 16 + usableH / 2;

  // The simulation: every circle drifts toward the middle, circles push
  // each other apart, and the one you hold stays under your pointer. It
  // sleeps once everything is still.
  const dragging = useRef<{ id: string; dx: number; dy: number; moved: number } | null>(null);
  const raf = useRef<number | null>(null);
  // The last press was a drag, so the click it ends in should not select.
  const dragged = useRef(false);
  const still = useRef(0);
  function wake() {
    still.current = 0;
    if (raf.current !== null) return;
    const step = () => {
      const list = [...nodes.current.values()];
      const held = dragging.current?.id;
      let motionSum = 0;
      for (const node of list) {
        if (node.id === held) {
          node.px = node.x;
          node.py = node.y;
          continue;
        }
        const vx = (node.x - node.px) * 0.82;
        const vy = (node.y - node.py) * 0.82;
        node.px = node.x;
        node.py = node.y;
        // Gentle pull to the middle; bigger circles pull a little harder so
        // the strongest ties settle toward the center.
        const pull = 0.006 + node.r * 0.004;
        node.x += vx - node.x * pull;
        node.y += vy - node.y * pull;
      }
      for (let pass = 0; pass < 4; pass += 1) {
        for (let i = 0; i < list.length; i += 1) {
          for (let j = i + 1; j < list.length; j += 1) {
            const a = list[i];
            const b = list[j];
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            let d = Math.hypot(dx, dy);
            const min = a.r + b.r + GAP;
            if (d >= min) continue;
            if (d < 1e-6) {
              dx = Math.random() - 0.5;
              dy = Math.random() - 0.5;
              d = Math.hypot(dx, dy);
            }
            const overlap = min - d;
            // The held circle doesn't budge; otherwise the lighter one moves more.
            const ma = a.id === held ? Infinity : a.r * a.r;
            const mb = b.id === held ? Infinity : b.r * b.r;
            const shareA = ma === Infinity ? 0 : mb === Infinity ? 1 : mb / (ma + mb);
            const shareB = 1 - shareA;
            const ux = dx / d;
            const uy = dy / d;
            a.x -= ux * overlap * shareA * 0.5;
            a.y -= uy * overlap * shareA * 0.5;
            b.x += ux * overlap * shareB * 0.5;
            b.y += uy * overlap * shareB * 0.5;
          }
        }
      }
      for (const node of list) motionSum += Math.abs(node.x - node.px) + Math.abs(node.y - node.py);
      still.current = motionSum < 0.0015 * list.length && !held ? still.current + 1 : 0;
      setPos(Object.fromEntries(list.map((node) => [node.id, { x: node.x, y: node.y }])));
      if (still.current > 20) {
        raf.current = null;
        return;
      }
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  }
  useEffect(
    () => () => {
      // Mark it stopped too: React's dev double-mount runs this and then
      // mounts again, and a stale id would make wake() think it's running.
      if (raf.current !== null) cancelAnimationFrame(raf.current);
      raf.current = null;
    },
    [],
  );
  useEffect(() => {
    const next = new Map<string, Node>();
    for (const bubble of bubbles) {
      const id = bubble.contact.person.id;
      const old = nodes.current.get(id);
      next.set(
        id,
        old
          ? { ...old, r: bubble.r }
          : { id, r: bubble.r, x: bubble.home.x, y: bubble.home.y, px: bubble.home.x, py: bubble.home.y },
      );
    }
    nodes.current = next;
    wake();
  }, [bubbles]);

  const [hovered, setHovered] = useState<string | null>(null);

  function toChart(event: React.PointerEvent) {
    const rect = frame.current!.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left - originX) / k,
      y: (event.clientY - rect.top - originY) / k,
    };
  }

  const labelId = hovered ?? selected;
  const labelBubble = labelId ? bubbles.find((b) => b.contact.person.id === labelId) : undefined;
  const labelNode = labelBubble ? { ...labelBubble.home, ...pos[labelId!], r: labelBubble.r } : undefined;
  const labelName = labelBubble?.contact.person.name ?? null;

  return (
    <div
      ref={frame}
      className="stage-canvas relative h-full touch-none overflow-hidden select-none"
      onClick={() => onSelect(null)}
    >
      {bubbles.length === 0 ? (
        <div className="grid h-full place-items-center">
          <p className="text-[14px] text-muted-foreground">No connections to chart yet.</p>
        </div>
      ) : k > 0 ? (
        <>
          {bubbles.map((bubble, index) => {
            const { person } = bubble.contact;
            const node = { ...bubble.home, ...pos[person.id], r: bubble.r };
            const size = node.r * 2 * k;
            const isSelected = selected === person.id;
            const muted = selected !== null && !isSelected;
            const held = heldId === person.id;
            return (
              <button
                key={person.id}
                type="button"
                aria-label={`${person.name}, ${bubble.score} out of 100`}
                aria-pressed={isSelected}
                onPointerEnter={() => setHovered(person.id)}
                onPointerLeave={() => setHovered((current) => (current === person.id ? null : current))}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  // No text selection or native drag stealing the gesture.
                  event.preventDefault();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  const at = toChart(event);
                  const node = nodes.current.get(person.id);
                  if (!node) return;
                  dragging.current = { id: person.id, dx: node.x - at.x, dy: node.y - at.y, moved: 0 };
                  setHeldId(person.id);
                  wake();
                }}
                onPointerMove={(event) => {
                  const drag = dragging.current;
                  const node = nodes.current.get(person.id);
                  if (!drag || drag.id !== person.id || !node) return;
                  const at = toChart(event);
                  const x = at.x + drag.dx;
                  const y = at.y + drag.dy;
                  drag.moved += Math.hypot(x - node.x, y - node.y) * k;
                  node.x = x;
                  node.y = y;
                  wake();
                }}
                onPointerUp={() => {
                  const drag = dragging.current;
                  dragging.current = null;
                  setHeldId(null);
                  // Let go: it falls back in with the rest.
                  wake();
                  // Kept for the click that follows, to tell a drag from a tap.
                  if (drag) dragged.current = drag.moved > 4;
                }}
                onClick={(event) => {
                  event.stopPropagation();
                  if (dragged.current) {
                    dragged.current = false;
                    return;
                  }
                  onSelect(isSelected ? null : person.id);
                }}
                className={`absolute rounded-full outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                  held ? "cursor-grabbing" : "cursor-grab"
                }`}
                style={{
                  left: originX + node.x * k - size / 2,
                  top: originY + node.y * k - size / 2,
                  width: size,
                  height: size,
                  zIndex: held ? 4 : isSelected ? 3 : 1,
                }}
              >
                <motion.span
                  initial={reduced ? false : { opacity: 0, scale: 0.4 }}
                  animate={{
                    opacity: muted ? (hovered === person.id ? 0.6 : 0.28) : 1,
                    scale: held ? 1.06 : isSelected ? 1.04 : hovered === person.id ? 1.03 : 1,
                    filter: muted ? "grayscale(0.85)" : "grayscale(0)",
                  }}
                  transition={{
                    opacity: { duration: 0.25 },
                    filter: { duration: 0.25 },
                    scale: reduced
                      ? { duration: 0 }
                      : { type: "spring", stiffness: 260, damping: 22, delay: Math.min(index * 0.03, 0.4) },
                  }}
                  className={`pointer-events-none block size-full overflow-hidden rounded-full shadow-sm ring-offset-stage ${
                    size < 40 ? "ring-offset-1" : "ring-offset-2"
                  } ${
                    isSelected
                      ? "ring-[3px] ring-brand"
                      : size < 40
                        ? "ring-1 ring-brand/35"
                        : "ring-2 ring-brand/35"
                  }`}
                >
                  <Avatar
                    id={person.id}
                    name={person.name}
                    profileUrl={person.profileUrl}
                    links={[person.linkedinUrl]}
                    size={Math.round(size)}
                    fill
                  />
                </motion.span>
              </button>
            );
          })}

          {/* One name tag above everything, so neighbours never cover it. */}
          {labelNode && labelName ? (
            <span
              className="pointer-events-none absolute -translate-x-1/2 rounded-full bg-foreground px-2.5 py-1 text-[12px] font-medium whitespace-nowrap text-background shadow"
              style={{ left: originX + labelNode.x * k, top: originY + (labelNode.y + labelNode.r) * k + 8, zIndex: 10 }}
            >
              {labelName}
            </span>
          ) : null}

          {wide ? (
            <div aria-hidden className="pointer-events-none absolute inset-0">
              {LEGEND.map((score) => {
                const r = radiusFor(score) * k;
                const cx = box.width - 32 - legendR * k;
                const bottom = 24 + legendR * 2 * k;
                return (
                  <div key={score}>
                    <span
                      className="absolute rounded-full border border-foreground/20"
                      style={{ left: cx - r, top: bottom - r * 2, width: r * 2, height: r * 2 }}
                    />
                    <span
                      className="absolute -translate-x-1/2 bg-stage px-1 text-[11px] leading-none font-medium text-muted-foreground tabular-nums"
                      style={{ left: cx, top: bottom - r * 2 - 5 }}
                    >
                      {score}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
