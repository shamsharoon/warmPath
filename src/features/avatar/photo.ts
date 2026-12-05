import { generateText, Output } from "ai";
import { Err, Ok, type Result } from "ts-results";
import { z } from "zod";
import { MODEL } from "@/features/ai/model";
import {
  BEARD_STYLES,
  BROW_STYLES,
  CLOTHES,
  EYE_COLOR,
  EYE_STYLES,
  FACE_SHAPES,
  GLASSES_STYLES,
  HAIR_COLOR,
  HAIR_STYLES,
  type Look,
  lookSchema,
  MOUTH_STYLES,
  MUSTACHE_STYLES,
  NOSE_STYLES,
  PANTS,
  SKIN,
} from "@/features/plaza/look";

// Server only. "Make from a photo": one vision call turns a headshot into a
// Look built from our parts. The model gets a loose schema (plain strings for
// colours, unbounded numbers for sliders) so a near miss never fails the
// call; we then clamp sliders and snap every colour to our palettes in code.

// Frame colours for glasses. Not a customizer palette, just sane choices.
const FRAMES = ["#2a2a2e", "#5b3a29", "#9a9ea6", "#c9a64a", "#8b1e2d", "#2f4b7c"] as const;

// Names help the model choose; order matches the palettes in look.ts.
const NAMES = {
  SKIN: ["very fair", "fair", "light", "light-medium", "medium / tan", "medium-dark", "dark", "very dark"],
  HAIR_COLOR: ["black", "dark brown", "brown", "light brown", "dark blonde / caramel", "blonde", "grey", "white / platinum", "red / auburn", "dyed purple"],
  EYE_COLOR: ["very dark brown", "brown", "hazel / green", "blue", "grey"],
  CLOTHES: ["orange", "green", "mustard yellow", "pink", "sky blue", "grey", "teal", "red", "lime", "charcoal / black / navy", "white / off-white"],
  PANTS: ["dark navy", "denim blue", "brown", "grey", "charcoal / black", "khaki"],
  FRAMES: ["black", "tortoise / brown", "silver / metal", "gold", "burgundy", "navy"],
} as const;

function swatches(palette: readonly string[], names: readonly string[]) {
  return palette.map((hex, i) => `${hex} (${names[i]})`).join(", ");
}

const colour = (what: string) => z.string().describe(`${what}: one hex from the list in the instructions.`);
const amount = (what: string) => z.number().describe(`${what}, 0 to 1, 0.5 is average.`);

const draftSchema = z.object({
  faceVisible: z.boolean().describe("True only if a real human face is clearly visible."),
  problem: z.string().describe("If faceVisible is false, say why in a short sentence. Otherwise empty."),
  face: z.object({
    shape: z.enum(FACE_SHAPES),
    skin: colour("Skin tone"),
    width: amount("Face width, narrow 0 to wide 1"),
    freckles: z.boolean(),
    blush: z.boolean().describe("Visibly rosy cheeks."),
  }),
  hair: z.object({
    style: z.enum(HAIR_STYLES),
    color: colour("Hair colour"),
    flip: z.boolean().describe("True if the part or swoop sits on the right side of the image (as the viewer sees it)."),
  }),
  eyes: z.object({
    style: z.enum(EYE_STYLES),
    color: colour("Eye colour"),
    size: amount("Eye size"),
    spacing: amount("Eye spacing, close 0 to far apart 1"),
    height: amount("Eye height on the face, low 0 to high 1"),
  }),
  brows: z.object({
    style: z.enum(BROW_STYLES),
    height: amount("Brow height above the eyes"),
  }),
  nose: z.object({ style: z.enum(NOSE_STYLES), size: amount("Nose size") }),
  mouth: z.object({ style: z.enum(MOUTH_STYLES), size: amount("Mouth size") }),
  facialHair: z.object({ beard: z.enum(BEARD_STYLES), mustache: z.enum(MUSTACHE_STYLES) }),
  glasses: z.object({ style: z.enum(GLASSES_STYLES), color: colour("Frame colour") }),
  body: z.object({
    height: amount("Body height"),
    build: amount("Build, slim 0 to broad 1"),
    shirt: colour("Top colour"),
    pants: colour("Trousers colour"),
  }),
});

type Draft = z.infer<typeof draftSchema>;

const INSTRUCTIONS = [
  "You are the 'make from a photo' feature of a cartoon character maker (like a Mii maker).",
  "Look at this headshot and choose the parts that rebuild this person's face. Return only what the schema asks for.",
  "",
  "Rules:",
  "- Describe only what is visible. Do not guess identity, age, ethnicity or anything not shown.",
  "- If there is no clearly visible real human face (a logo, a drawing, a landscape, a blank or generic placeholder avatar), set faceVisible to false, explain in problem, and fill the rest with any valid values.",
  "- If several people are visible, describe the most prominent face.",
  "- Colours: pick the closest swatch from each list, copying the hex exactly. Judge true colour, allowing for lighting and filters.",
  `  - skin (face.skin): ${swatches(SKIN, NAMES.SKIN)}`,
  `  - hair (hair.color): ${swatches(HAIR_COLOR, NAMES.HAIR_COLOR)}. If bald, pick the colour of any stubble or remaining hair.`,
  `  - eyes (eyes.color): ${swatches(EYE_COLOR, NAMES.EYE_COLOR)}. If you can't tell, use dark brown or brown.`,
  `  - top (body.shirt), from the visible shirt, jacket or top (the outermost layer that covers most of the chest): ${swatches(CLOTHES, NAMES.CLOTHES)}`,
  `  - trousers (body.pants), usually not visible: pick a neutral that suits the top, default #2d3142: ${swatches(PANTS, NAMES.PANTS)}`,
  `  - glasses frames (glasses.color): ${swatches(FRAMES, NAMES.FRAMES)}. Use #2a2a2e when there are no glasses.`,
  `- Hair style, the closest of: ${HAIR_STYLES.join(", ")}. Use bald for a shaved or bald head, buzz for a very short crop, short for short hair with no clear part, side-part or swoop when it is combed to one side, quiff when it is swept up at the front, curly-short / afro for curly or coily hair by volume, bob / shoulder / long by length, ponytail / bun / braids when tied. Hair tied back and not visible from the front still counts as ponytail or bun.`,
  `- Face shape: ${FACE_SHAPES.join(", ")}. Face width from how wide the face is relative to its height.`,
  `- Eyes: ${EYE_STYLES.join(", ")}. Brows: ${BROW_STYLES.join(", ")}. Nose: ${NOSE_STYLES.join(", ")}. Mouth: ${MOUTH_STYLES.join(", ")} (smile for a closed-mouth smile, grin for a toothy smile).`,
  `- Facial hair: beard ${BEARD_STYLES.join(", ")}; mustache ${MUSTACHE_STYLES.join(", ")}. Light shadow is stubble; a full beard usually comes with a full mustache; a goatee is chin hair only.`,
  `- Glasses: ${GLASSES_STYLES.join(", ")}. Only if glasses are actually worn on the face (thin for rimless or wire frames, browline for heavier tops).`,
  "- Sliders run 0 to 1 with 0.5 as average. Stay near 0.5 unless a feature is clearly bigger or smaller than usual.",
  "- Body height and build: 0.5 unless obvious from the photo.",
].join("\n");

// The model saw no usable face. The route turns this into a 422.
export class NoFaceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoFaceError";
  }
}

export async function lookFromImage(
  image: Uint8Array,
  mediaType: string,
): Promise<Result<Look, Error>> {
  let draft: Draft;
  try {
    const { output } = await generateText({
      model: MODEL,
      output: Output.object({ schema: draftSchema }),
      messages: [
        {
          role: "user",
          content: [
            { type: "file", data: image, mediaType },
            { type: "text", text: INSTRUCTIONS },
          ],
        },
      ],
    });
    draft = output;
  } catch (cause) {
    return Err(cause instanceof Error ? cause : new Error("Reading the photo failed.", { cause }));
  }

  if (!draft.faceVisible) {
    const why = draft.problem.trim();
    return Err(new NoFaceError(`No face found in that photo${why ? `: ${why.replace(/\.$/, "")}` : ""}. Try a clear, front-facing headshot.`));
  }

  const look = lookSchema.safeParse(toLook(draft));
  if (!look.success) return Err(new Error(`The photo gave an invalid look: ${look.error.message}`));
  return Ok(look.data);
}

function toLook(draft: Draft): Look {
  return {
    face: { ...draft.face, skin: snap(draft.face.skin, SKIN), width: clamp(draft.face.width) },
    hair: { ...draft.hair, color: snap(draft.hair.color, HAIR_COLOR) },
    eyes: {
      style: draft.eyes.style,
      color: snap(draft.eyes.color, EYE_COLOR),
      size: clamp(draft.eyes.size),
      spacing: clamp(draft.eyes.spacing),
      height: clamp(draft.eyes.height),
    },
    brows: { style: draft.brows.style, height: clamp(draft.brows.height) },
    nose: { style: draft.nose.style, size: clamp(draft.nose.size) },
    mouth: { style: draft.mouth.style, size: clamp(draft.mouth.size) },
    facialHair: draft.facialHair,
    glasses: { style: draft.glasses.style, color: snap(draft.glasses.color, FRAMES) },
    body: {
      height: clamp(draft.body.height),
      build: clamp(draft.body.build),
      shirt: snap(draft.body.shirt, CLOTHES),
      pants: snap(draft.body.pants, PANTS),
    },
  };
}

// Sliders: 0..1. A model that answers on a 0..10 or 0..100 scale is rescaled.
function clamp(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  const scaled = value > 10 ? value / 100 : value > 1 ? value / 10 : value;
  return Math.min(1, Math.max(0, Math.round(scaled * 100) / 100));
}

function rgb(hex: string): [number, number, number] | null {
  const match = /^#?([0-9a-f]{6}|[0-9a-f]{3})(?![0-9a-f])|^#?([0-9a-f]{6})/i.exec(hex.trim());
  if (!match) return null;
  const raw = match[1] ?? match[2];
  const digits = raw.length === 3 ? [...raw].map((c) => c + c).join("") : raw;
  const n = Number.parseInt(digits, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Nearest swatch by RGB distance, weighted for how eyes see colour ("redmean").
// Anything unparseable falls back to the palette's first swatch.
function snap(value: string, palette: readonly string[]): string {
  const target = rgb(value);
  if (!target) return palette[0];
  let best = palette[0];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const swatch of palette) {
    const [r, g, b] = rgb(swatch)!;
    const mean = (target[0] + r) / 2;
    const dr = target[0] - r;
    const dg = target[1] - g;
    const db = target[2] - b;
    const distance = (2 + mean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - mean) / 256) * db * db;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = swatch;
    }
  }
  return best;
}
