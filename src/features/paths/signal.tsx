"use client";

import { motion, useReducedMotion } from "motion/react";

// The connector to the person open in the info panel: the line inks in from
// you to them, then one ripple marks the arrival. No looping.

type Point = { x: number; y: number };

const DRAW_S = 0.7;

export function Signal({ d, to }: { d: string; to: Point }) {
  const reduced = useReducedMotion();

  return (
    <g>
      <motion.path
        d={d}
        fill="none"
        stroke="var(--brand)"
        strokeWidth={2.25}
        strokeLinecap="round"
        initial={reduced ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: DRAW_S, ease: [0.65, 0, 0.35, 1] }}
      />

      {reduced
        ? null
        : [0, 0.18].map((lag) => (
            <motion.circle
              key={lag}
              cx={to.x}
              cy={to.y}
              fill="none"
              stroke="var(--brand)"
              strokeWidth={1.5}
              initial={{ r: 19, opacity: 0 }}
              animate={{ r: 38, opacity: [0, 0.5, 0] }}
              transition={{ duration: 0.9, delay: DRAW_S - 0.05 + lag, ease: [0.2, 0.7, 0.2, 1] }}
            />
          ))}
    </g>
  );
}
