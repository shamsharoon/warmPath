"use client";

import { motion, useReducedMotion } from "motion/react";
import { useState } from "react";

// The connector to the person open in the info panel: the line inks in from
// you to them one hop at a time, then one ripple marks the arrival. No
// looping. Each hop is its own segment, keyed by its ends, so following the
// path one person further only draws the new hop; the hops already shown
// stay put.

type Point = { x: number; y: number };

// One hop's draw time. path-columns.tsx paces the route and the columns
// with the same beat, so each person appears as the line reaches them.
export const HOP_S = 0.55;

export function Signal({
  segments,
  to,
}: {
  segments: { key: string; d: string }[];
  to: Point & { key: string };
}) {
  const reduced = useReducedMotion();

  const keys = JSON.stringify(segments.map((segment) => segment.key));
  const [sequence, setSequence] = useState({ keys, fresh: segments.map((segment) => segment.key) });
  if (sequence.keys !== keys) {
    const previous = new Set<string>(JSON.parse(sequence.keys));
    setSequence({ keys, fresh: segments.filter((segment) => !previous.has(segment.key)).map((segment) => segment.key) });
  }
  const delayOf = (key: string) => Math.max(0, sequence.fresh.indexOf(key)) * HOP_S;
  const arrival = sequence.fresh.length * HOP_S;

  return (
    <g>
      {segments.map((segment) => (
        <motion.path
          key={segment.key}
          d={segment.d}
          fill="none"
          stroke="var(--brand)"
          strokeWidth={2.25}
          strokeLinecap="round"
          initial={reduced ? false : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: HOP_S, delay: delayOf(segment.key), ease: [0.65, 0, 0.35, 1] }}
        />
      ))}

      {reduced
        ? null
        : [0, 0.18].map((lag) => (
            <motion.circle
              key={`${to.key}-${lag}`}
              cx={to.x}
              cy={to.y}
              fill="none"
              stroke="var(--brand)"
              strokeWidth={1.5}
              initial={{ r: 19, opacity: 0 }}
              animate={{ r: 38, opacity: [0, 0.5, 0] }}
              transition={{ duration: 0.9, delay: arrival - 0.05 + lag, ease: [0.2, 0.7, 0.2, 1] }}
            />
          ))}
    </g>
  );
}
