// Every person gets a character drawn from a hash of their id: the same
// person always looks the same, and nobody has to upload a photo.

const SKIN = ["#fbdcc6", "#f3c4a2", "#e3a77f", "#c98a62", "#9c6544", "#6f4631"];
const HAIR = ["#2b211c", "#4a3123", "#7a4a2a", "#b07a45", "#dcb46e", "#8f8f98", "#c2452f", "#3d3a58"];
const SHIRT = ["#ff8a5b", "#2fb37c", "#f2b632", "#e85d9a", "#3aa0e8", "#7c8796", "#14b8a6", "#ef4444", "#a3e635"];
const PANTS = ["#2d3142", "#3b4a6b", "#4b3f35", "#5c5f66", "#1f2937"];
export const STYLES = ["short", "swoop", "bob", "long", "bun", "curly", "buzz", "spiky"] as const;
export const BROWS = ["flat", "arch", "thick"] as const;

export type Look = {
  skin: string;
  hair: string;
  shirt: string;
  pants: string;
  style: (typeof STYLES)[number];
  brows: (typeof BROWS)[number];
  glasses: boolean;
  headWidth: number;
  height: number;
  phase: number;
};

function hash(text: string) {
  let value = 2166136261;
  for (const char of text) {
    value ^= char.charCodeAt(0);
    value = Math.imul(value, 16777619) >>> 0;
  }
  return value;
}

function pick<T>(list: readonly T[], id: string, salt: string): T {
  return list[hash(`${salt}:${id}`) % list.length];
}

export function lookFor(id: string): Look {
  return {
    skin: pick(SKIN, id, "skin"),
    hair: pick(HAIR, id, "hair"),
    shirt: pick(SHIRT, id, "shirt"),
    pants: pick(PANTS, id, "pants"),
    style: pick(STYLES, id, "style"),
    brows: pick(BROWS, id, "brows"),
    glasses: hash(`glasses:${id}`) % 5 === 0,
    headWidth: 0.95 + (hash(`head:${id}`) % 5) * 0.025,
    height: 0.92 + (hash(`height:${id}`) % 6) * 0.03,
    phase: (hash(`phase:${id}`) % 1000) / 1000,
  };
}

// A seeded random so wandering is the same for everyone who watches.
export function seeded(id: string) {
  let state = hash(`walk:${id}`) || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) % 10000) / 10000;
  };
}
