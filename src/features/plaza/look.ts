import { z } from "zod";

// A character's look, built from parts like a character maker: face shape,
// hair, eyes, brows, nose, mouth, facial hair, glasses, body, clothes.
// Everyone starts with a look drawn from a hash of their id, so the same
// person always looks the same. A look can then be edited by hand in the
// customizer or generated from a headshot (src/features/avatar/).
//
// Numbers are 0 to 1 sliders; 0.5 is the default. The renderer maps each one
// to a sensible range, so any value in 0..1 must look fine.

const hex = z.string().regex(/^#[0-9a-f]{6}$/i, "A hex colour like #a1b2c3.");
const slider = z.number().min(0).max(1);

// Palettes the customizer offers as swatches. The photo model picks the
// closest swatch, so looks stay within colours the renderer is tuned for.
export const SKIN = ["#fde3cf", "#f8d0b4", "#efbd98", "#e0a57c", "#c98a62", "#a8704c", "#86563a", "#5f3c29"] as const;
export const HAIR_COLOR = ["#1f1915", "#3b2a20", "#5a3a26", "#8a5a34", "#b98552", "#e0bd7f", "#9c9ca4", "#e9e6e1", "#b5442e", "#4a3f6b"] as const;
export const EYE_COLOR = ["#2a1d17", "#4e3424", "#6b7b3a", "#3f6f9c", "#5b6670"] as const;
export const CLOTHES = ["#ff8a5b", "#2fb37c", "#f2b632", "#e85d9a", "#3aa0e8", "#7c8796", "#14b8a6", "#ef4444", "#a3e635", "#1f2937", "#f5f5f4"] as const;
export const PANTS = ["#2d3142", "#3b4a6b", "#4b3f35", "#5c5f66", "#1f2937", "#c8b89a"] as const;

export const FACE_SHAPES = ["round", "oval", "long", "square", "heart"] as const;
export const HAIR_STYLES = [
  "bald",
  "buzz",
  "short",
  "side-part",
  "swoop",
  "quiff",
  "curly-short",
  "afro",
  "bob",
  "shoulder",
  "long",
  "ponytail",
  "bun",
  "braids",
] as const;
export const EYE_STYLES = ["round", "almond", "narrow", "wide", "sleepy", "upturned"] as const;
export const BROW_STYLES = ["flat", "arched", "thick", "thin", "angled", "soft"] as const;
export const NOSE_STYLES = ["button", "small", "round", "long", "wide"] as const;
export const MOUTH_STYLES = ["smile", "grin", "neutral", "small", "wide"] as const;
export const BEARD_STYLES = ["none", "stubble", "short", "full", "goatee"] as const;
export const MUSTACHE_STYLES = ["none", "thin", "full"] as const;
export const GLASSES_STYLES = ["none", "round", "square", "thin", "browline"] as const;

export const lookSchema = z.object({
  face: z.object({
    shape: z.enum(FACE_SHAPES),
    skin: hex.describe("One of the SKIN swatches."),
    width: slider.describe("Narrow (0) to wide (1)."),
    freckles: z.boolean(),
    blush: z.boolean(),
  }),
  hair: z.object({
    style: z.enum(HAIR_STYLES),
    color: hex.describe("One of the HAIR_COLOR swatches."),
    flip: z.boolean().describe("Mirror the style, e.g. part on the other side."),
  }),
  eyes: z.object({
    style: z.enum(EYE_STYLES),
    color: hex.describe("One of the EYE_COLOR swatches."),
    size: slider,
    spacing: slider.describe("Close together (0) to far apart (1)."),
    height: slider.describe("Low on the face (0) to high (1)."),
  }),
  brows: z.object({
    style: z.enum(BROW_STYLES),
    height: slider.describe("Close to the eyes (0) to high (1)."),
  }),
  nose: z.object({
    style: z.enum(NOSE_STYLES),
    size: slider,
  }),
  mouth: z.object({
    style: z.enum(MOUTH_STYLES),
    size: slider,
  }),
  facialHair: z.object({
    beard: z.enum(BEARD_STYLES),
    mustache: z.enum(MUSTACHE_STYLES),
  }),
  glasses: z.object({
    style: z.enum(GLASSES_STYLES),
    color: hex,
  }),
  body: z.object({
    height: slider.describe("Short (0) to tall (1)."),
    build: slider.describe("Slim (0) to broad (1)."),
    shirt: hex.describe("One of the CLOTHES swatches."),
    pants: hex.describe("One of the PANTS swatches."),
  }),
});

export type Look = z.infer<typeof lookSchema>;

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

// A slider value from the hash, kept near the middle so defaults look calm.
function near(id: string, salt: string, spread = 0.5): number {
  const unit = (hash(`${salt}:${id}`) % 1000) / 1000;
  return 0.5 + (unit - 0.5) * spread;
}

// The default look for someone with no saved look.
export function lookFor(id: string): Look {
  const beardy = hash(`beard:${id}`) % 4 === 0;
  return {
    face: {
      shape: pick(FACE_SHAPES, id, "shape"),
      skin: pick(SKIN, id, "skin"),
      width: near(id, "width"),
      freckles: hash(`freckles:${id}`) % 7 === 0,
      blush: hash(`blush:${id}`) % 3 === 0,
    },
    hair: {
      style: pick(HAIR_STYLES.filter((s) => s !== "bald"), id, "style"),
      color: pick(HAIR_COLOR.slice(0, 8), id, "hair"),
      flip: hash(`flip:${id}`) % 2 === 0,
    },
    eyes: {
      style: pick(EYE_STYLES, id, "eyes"),
      color: pick(EYE_COLOR, id, "eyeColor"),
      size: near(id, "eyeSize"),
      spacing: near(id, "eyeSpacing"),
      height: near(id, "eyeHeight", 0.3),
    },
    brows: { style: pick(BROW_STYLES, id, "brows"), height: near(id, "browHeight", 0.4) },
    nose: { style: pick(NOSE_STYLES, id, "nose"), size: near(id, "noseSize") },
    mouth: { style: pick(MOUTH_STYLES, id, "mouth"), size: near(id, "mouthSize") },
    facialHair: {
      beard: beardy ? pick(BEARD_STYLES.slice(1), id, "beardStyle") : "none",
      mustache: beardy && hash(`mustache:${id}`) % 2 === 0 ? "full" : "none",
    },
    glasses: {
      style: hash(`glasses:${id}`) % 5 === 0 ? pick(GLASSES_STYLES.slice(1), id, "glassesStyle") : "none",
      color: "#2a2a2e",
    },
    body: {
      height: near(id, "height"),
      build: near(id, "build"),
      shirt: pick(CLOTHES, id, "shirt"),
      pants: pick(PANTS, id, "pants"),
    },
  };
}

// Animation offset so people don't idle in lockstep. Not part of the look.
export function phaseFor(id: string): number {
  return (hash(`phase:${id}`) % 1000) / 1000;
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
