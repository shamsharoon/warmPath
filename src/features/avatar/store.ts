"use client";

import { useSyncExternalStore } from "react";
import { type Look, lookFor, lookSchema } from "@/features/plaza/look";
import { SEEDED_LOOKS } from "./seeded-looks";

// Saved looks, per person id, kept in this browser's localStorage. Anyone
// without a saved look gets the default from lookFor(id). Hackathon scope:
// no database table yet.

const KEY = "warmpath:looks";
const listeners = new Set<() => void>();
let saved: Record<string, Look> | null = null;

function read(): Record<string, Look> {
  if (saved) return saved;
  saved = {};
  if (typeof window === "undefined") return saved;
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    for (const [id, value] of Object.entries(raw)) {
      const parsed = lookSchema.safeParse(value);
      if (parsed.success) saved[id] = parsed.data;
    }
  } catch {
    // A broken entry just means everyone falls back to their default look.
  }
  return saved;
}

function write(next: Record<string, Look>) {
  saved = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the look still applies for this visit.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Defaults are cached so useSyncExternalStore gets the same object each time.
const defaults = new Map<string, Look>();

function oldGitHubId(id: string): string {
  return /^https:\/\/github\.com\/([a-z0-9-]+)$/i.exec(id)?.[1] ?? id;
}

function defaultLook(id: string): Look {
  let look = defaults.get(id);
  if (!look) {
    look = SEEDED_LOOKS[oldGitHubId(id)] ?? lookFor(id);
    defaults.set(id, look);
  }
  return look;
}

export function getLook(id: string): Look {
  return read()[id] ?? read()[oldGitHubId(id)] ?? defaultLook(id);
}

export function saveLook(id: string, look: Look) {
  write({ ...read(), [id]: look });
}

export function resetLook(id: string) {
  const rest = { ...read() };
  delete rest[id];
  delete rest[oldGitHubId(id)];
  write(rest);
}

export function hasSavedLook(id: string): boolean {
  return id in read() || oldGitHubId(id) in read();
}

// The look to draw for a person, updating when it is saved or reset.
export function useLook(id: string): Look {
  return useSyncExternalStore(
    subscribe,
    () => getLook(id),
    () => defaultLook(id),
  );
}
