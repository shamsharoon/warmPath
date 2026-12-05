"use client";

import type { Persona, PracticeContext } from "./types";
import { prefetchSpeech } from "./use-voice";

// One persona request per brief, so React's double effects in dev, a quick
// back-and-forth, and the warm-up below never pay for two model calls.
const personaRequests = new Map<string, Promise<Persona>>();

export function loadPersona(context: PracticeContext): Promise<Persona> {
  const key = JSON.stringify(context);
  let request = personaRequests.get(key);
  if (!request) {
    request = fetch("/api/practice/persona", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: key,
    }).then(async (response) => {
      const body = (await response.json()) as { persona?: Persona; error?: string };
      if (!body.persona) throw new Error(body.error ?? "Persona failed.");
      return body.persona;
    });
    request.catch(() => personaRequests.delete(key));
    personaRequests.set(key, request);
  }
  return request;
}

// Called when you walk up to someone: builds their persona and fetches the
// audio of their hello in the background, so pressing Practice is instant.
export function preloadPractice(context: PracticeContext) {
  loadPersona(context)
    .then((persona) => prefetchSpeech(persona.opener, persona.voice))
    .catch(() => {});
}
