"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

// The Path composer's outer ring, shared by every place the composer sits
// (the landing, the bottom of the stage, the /brand sidebar). When one
// composer leaves and another arrives (a tab switch, the landing opening
// the stage), a copy of the new one flies from the old spot to the new one,
// drawn above the page so no panel clips it, then the real one appears and
// flashes the focus glow for a moment.

// Where the composer was the last time you clicked or typed: the moment
// before anything changes. A flight starts from here.
let lastRect: DOMRect | null = null;
let lastRectAt = 0;
// How many composers are mounted, and when the last one left. A composer
// that mounts while another is still there, or in the same moment one
// left, is the same composer moving, not a fresh page.
let mounted = 0;
let leftAt = 0;

const FLIGHT_MS = 520;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

export function ComposerShell({
  busy,
  radius,
  className,
  children,
}: {
  busy: boolean;
  // Corner radius in px.
  radius: number;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [glow, setGlow] = useState(false);

  // Keep lastRect current: measured on every press or key, before the
  // click or Enter it starts can change anything.
  useEffect(() => {
    function record() {
      const node = ref.current;
      if (!node) return;
      lastRect = node.getBoundingClientRect();
      lastRectAt = Date.now();
    }
    document.addEventListener("pointerdown", record, true);
    document.addEventListener("keydown", record, true);
    return () => {
      document.removeEventListener("pointerdown", record, true);
      document.removeEventListener("keydown", record, true);
    };
  }, []);

  useLayoutEffect(() => {
    const node = ref.current;
    const handoff = mounted > 0 || Date.now() - leftAt < 80;
    mounted += 1;
    const from = lastRect;
    let ghost: HTMLElement | null = null;
    let glowTimer: ReturnType<typeof setTimeout> | null = null;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (node && handoff && from && Date.now() - lastRectAt < 10_000 && !reduced) {
      const to = node.getBoundingClientRect();
      const far = Math.abs(to.left - from.left) + Math.abs(to.top - from.top) > 4;
      if (far && to.width > 0) {
        // The copy: same markup as the new composer, sized by the box it
        // flies in, so its contents lay out at every size instead of
        // stretching.
        ghost = node.cloneNode(true) as HTMLElement;
        ghost.removeAttribute("data-glow");
        ghost.setAttribute("aria-hidden", "true");
        ghost.querySelectorAll("input, button").forEach((el) => el.setAttribute("tabindex", "-1"));
        Object.assign(ghost.style, {
          position: "fixed",
          left: "0px",
          top: "0px",
          margin: "0",
          zIndex: "60",
          pointerEvents: "none",
          boxSizing: "border-box",
        });
        const inner = ghost.firstElementChild as HTMLElement | null;
        if (inner) inner.style.height = "100%";
        document.body.appendChild(ghost);
        node.style.visibility = "hidden";
        const fromRadius = Math.min(from.height / 2, radius);
        const animation = ghost.animate(
          [
            {
              left: `${from.left}px`,
              top: `${from.top}px`,
              width: `${from.width}px`,
              height: `${from.height}px`,
              borderRadius: `${fromRadius}px`,
            },
            {
              left: `${to.left}px`,
              top: `${to.top}px`,
              width: `${to.width}px`,
              height: `${to.height}px`,
              borderRadius: `${Math.min(to.height / 2, radius)}px`,
            },
          ],
          { duration: FLIGHT_MS, easing: EASE, fill: "forwards" },
        );
        animation.onfinish = () => {
          node.style.visibility = "";
          ghost?.remove();
          ghost = null;
          setGlow(true);
          glowTimer = setTimeout(() => setGlow(false), 500);
        };
      }
    }
    return () => {
      mounted -= 1;
      leftAt = Date.now();
      if (ghost) {
        ghost.remove();
        if (node) node.style.visibility = "";
      }
      if (glowTimer) clearTimeout(glowTimer);
    };
    // Runs once per composer: a mount is an arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={ref}
      className={`path-composer ${className ?? ""}`}
      data-busy={busy || undefined}
      data-glow={glow || undefined}
      style={{ borderRadius: radius }}
    >
      {children}
    </div>
  );
}
