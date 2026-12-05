import { type PathResult, tiesOf } from "@/features/paths/graph";

// Where everyone stands. You in the middle, the people you know in a ring
// around you, the people they know further out behind them, and so on.

export type Spot = {
  id: string;
  name: string;
  home: [number, number];
  ring: number;
};

const RADII = [0, 3, 5.6, 8.1];
const FAN = 0.42;

export function plazaLayout(result: PathResult): { spots: Spot[]; radius: number } {
  const spots = new Map<string, Spot>();
  const angles = new Map<string, number>();
  const place = (id: string, ring: number, angle: number) => {
    const person = result.people[id];
    if (!person || spots.has(id)) return;
    const r = RADII[Math.min(ring, RADII.length - 1)];
    spots.set(id, {
      id,
      name: person.name,
      home: [Math.sin(angle) * r, Math.cos(angle) * r],
      ring,
    });
    angles.set(id, angle);
  };

  place(result.owner.id, 0, 0);

  const ring1 = result.contacts.map((entry) => entry.person.id);
  ring1.forEach((id, index) => {
    // Start a little off-axis so nobody stands right in front of the camera.
    place(id, 1, ((index + 0.5) / ring1.length) * Math.PI * 2 + Math.PI);
  });

  let frontier = ring1;
  for (let ring = 2; ring <= 3; ring += 1) {
    const next: string[] = [];
    for (const parent of frontier) {
      const children = (result.ties?.[parent] ?? tiesOf(parent))
        .map((hop) => hop.to)
        .filter((id) => !spots.has(id) && !next.includes(id));
      const base = angles.get(parent) ?? 0;
      children.forEach((id, index) => {
        const offset = (index - (children.length - 1) / 2) * (FAN / (ring - 1));
        place(id, ring, base + offset);
        next.push(id);
      });
    }
    frontier = next;
  }

  // Anyone the search names who isn't on the map yet stands at the edge.
  const extras = [
    ...(result.target ? [result.target.id] : []),
    ...result.candidates.map((entry) => entry.person.id),
  ].filter((id) => !spots.has(id));
  extras.forEach((id, index) => place(id, 3, Math.PI * 0.15 * (index + 1)));

  let radius = 0;
  for (const spot of spots.values()) {
    radius = Math.max(radius, Math.hypot(spot.home[0], spot.home[1]));
  }
  return { spots: [...spots.values()], radius };
}
