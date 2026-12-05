import { useSyncExternalStore } from "react";

// Which data the app runs on: "mock" (fixtures/warm-path-sample.mock.json,
// nothing else) or live (Supabase, plus Autumn research). Toggled by the
// "Mock data" button in the header and kept in a cookie, so the agent's
// channel (agent/channels/eve.ts) sees the same choice on every message.

export const DATA_MODE_COOKIE = "warmpath-data";

const listeners = new Set<() => void>();

// What graph.ts reads. Only ever true in the browser after the toggle; the
// server render always uses live data, and the client catches up right after.
let active = false;

export function isMockData(): boolean {
  return active;
}

// Called while rendering the workspace so graph.ts answers from the same
// source the screen shows.
export function setActiveMockData(mock: boolean) {
  active = mock;
}

function readCookie(): boolean {
  return document.cookie.split("; ").includes(`${DATA_MODE_COOKIE}=mock`);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setMockData(mock: boolean) {
  document.cookie = mock
    ? `${DATA_MODE_COOKIE}=mock; path=/; max-age=31536000; samesite=lax`
    : `${DATA_MODE_COOKIE}=; path=/; max-age=0; samesite=lax`;
  for (const listener of listeners) listener();
}

export function useMockData(): boolean {
  return useSyncExternalStore(subscribe, readCookie, () => false);
}
