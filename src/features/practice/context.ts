import { goals, type Hop, type PathResult, type Route, tiesOf } from "@/features/paths/graph";
import { PUBLIC_BACKGROUND } from "./profiles";
import type { PracticeContext } from "./types";

// Their public background: live roles, school and topics from the loader,
// or the prototype's hand-written facts.
function backgroundFor(result: PathResult, personId: string): string[] {
  const about = result.about?.[personId];
  const backgroundId = personId === "https://github.com/shambo2" ? "shambo2" : personId;
  const fallback = PUBLIC_BACKGROUND[backgroundId] ?? [];
  if (!about) return fallback;
  const facts: string[] = [];
  if (about.currentCompany) {
    facts.push(
      [about.currentRole ?? "Works", about.currentTeam ? `on ${about.currentTeam}` : null, `at ${about.currentCompany}`]
        .filter(Boolean)
        .join(" ") + ".",
    );
  }
  if (about.school) facts.push(`Studied at ${about.school}.`);
  if (about.topics.length > 0) facts.push(`Interested in ${about.topics.slice(0, 5).join(", ")}.`);
  return facts.length > 0 ? facts : fallback;
}

// Turns what the stage already shows into the practice room's brief: who
// they are to you, what connects them, and what you're about to ask.
export function practiceContextFor(
  result: PathResult,
  personId: string,
  route: Route | null,
): PracticeContext {
  const person = result.people[personId];
  const contact = result.contacts.find((entry) => entry.person.id === personId);
  const onRoute = route?.people.includes(personId) ?? false;
  const routeTarget = route ? result.people[route.people.at(-1)!] : null;
  const isTarget =
    result.target?.id === personId ||
    result.candidates.some((entry) => entry.person.id === personId);

  let scenario: PracticeContext["scenario"] = "reconnect";
  let target: PracticeContext["target"] = null;
  if (isTarget) {
    scenario = "pitch_target";
  } else if (onRoute && routeTarget && routeTarget.id !== personId) {
    scenario = "ask_intro";
    target = { id: routeTarget.id, name: routeTarget.name };
  }

  const hops: Hop[] = [];
  const seen = new Set<string>();
  const add = (hop: Hop) => {
    const key = [hop.from, hop.to].sort().join("|");
    if (hop.kind === "researched" && !seen.has(key)) {
      seen.add(key);
      hops.push(hop);
    }
  };
  for (const hop of route?.hops ?? []) {
    if (hop.from === personId || hop.to === personId) add(hop);
  }
  for (const hop of result.ties?.[personId] ?? tiesOf(personId)) add(hop);

  return {
    person: { id: personId, name: person.name },
    requesterName: result.owner.name,
    scenario,
    target,
    topic: result.search.topic ?? null,
    goal: result.search.goal ? (goals()[result.search.goal] ?? result.search.goal) : null,
    background: backgroundFor(result, personId),
    tieToYou: contact ? { label: contact.label, strength: contact.strength } : null,
    evidence: hops.slice(0, 12).map((hop) => {
      const otherId = hop.from === personId ? hop.to : hop.from;
      return {
        withName: result.people[otherId]?.name ?? otherId,
        label: hop.label,
        evidence: hop.evidence,
        context: hop.context,
        date: hop.date,
      };
    }),
  };
}
