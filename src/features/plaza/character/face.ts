import * as THREE from "three";
import type { Look } from "../look";
import { type Head, silhouetteX, surfaceZ } from "./head";

// The face is painted onto a canvas and shown on a thin patch that hugs the
// front of the head, like a decal. Features are drawn from parts (eyes,
// brows, mouth, blush, freckles, stubble, mustache) and the canvas is only
// repainted when the expression actually changes (blink, mood, talking).

export type Mood = "neutral" | "happy" | "skeptical" | "thinking";

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const PI = Math.PI;

// ---------- colour helpers ----------

function parse(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function toHex([r, g, b]: [number, number, number]) {
  const c = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}
// amount < 0 darkens toward black, > 0 lightens toward white.
export function shade(hex: string, amount: number) {
  const rgb = parse(hex);
  const target = amount < 0 ? 0 : 255;
  const k = Math.abs(amount);
  return toHex([lerp(rgb[0], target, k), lerp(rgb[1], target, k), lerp(rgb[2], target, k)]);
}
function rgba(hex: string, alpha: number) {
  const [r, g, b] = parse(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}
function luminance(hex: string) {
  const [r, g, b] = parse(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

// ---------- parts ----------

type EyeSpec = {
  kind: "ellipse" | "almond";
  w: number;
  h: number;
  low?: number;
  iris: number;
  lid: number;
  droop?: number;
  tilt?: number;
  flick?: boolean;
};

export const EYES: Record<Look["eyes"]["style"], EyeSpec> = {
  round: { kind: "ellipse", w: 0.029, h: 0.034, iris: 0.022, lid: 0.0058 },
  almond: { kind: "almond", w: 0.036, h: 0.027, low: 0.7, iris: 0.02, lid: 0.006 },
  narrow: { kind: "almond", w: 0.037, h: 0.015, low: 0.65, iris: 0.017, lid: 0.0068 },
  wide: { kind: "ellipse", w: 0.036, h: 0.038, iris: 0.021, lid: 0.0046 },
  sleepy: { kind: "ellipse", w: 0.033, h: 0.03, iris: 0.021, lid: 0.0062, droop: 0.42 },
  upturned: { kind: "almond", w: 0.035, h: 0.027, low: 0.55, iris: 0.02, lid: 0.0062, tilt: 0.28, flick: true },
};

type BrowSpec = { w: number; c: (u: number) => number; t: (u: number) => number };

const BROWS: Record<Look["brows"]["style"], BrowSpec> = {
  flat: { w: 0.026, c: (u) => 0.002 * Math.sin(PI * u), t: (u) => 0.011 * (1 - 0.2 * u) },
  arched: { w: 0.027, c: (u) => 0.011 * Math.sin(PI * (0.1 + 0.85 * u)) - 0.002, t: (u) => 0.0115 * (1 - 0.5 * u) },
  thick: { w: 0.029, c: (u) => 0.004 * Math.sin(PI * u), t: (u) => 0.019 * (1 - 0.3 * u) },
  thin: { w: 0.026, c: (u) => 0.009 * Math.sin(PI * u), t: () => 0.0048 },
  angled: {
    w: 0.028,
    c: (u) => (u < 0.6 ? -0.004 + 0.017 * (u / 0.6) : 0.013 - 0.016 * ((u - 0.6) / 0.4)),
    t: (u) => 0.0125 * (1 - 0.4 * u),
  },
  soft: { w: 0.02, c: (u) => 0.004 * Math.sin(PI * u), t: (u) => 0.0145 * Math.sin(PI * (0.08 + 0.84 * u)) ** 0.6 },
};

type MouthSpec = { w: number; curve: number; lw: number; grin?: number; dimples?: boolean };

const MOUTHS: Record<Look["mouth"]["style"], MouthSpec> = {
  smile: { w: 0.03, curve: 0.011, lw: 0.0062 },
  grin: { w: 0.034, curve: 0.006, lw: 0.0035, grin: 0.022 },
  neutral: { w: 0.024, curve: 0.0025, lw: 0.006 },
  small: { w: 0.016, curve: 0.006, lw: 0.0058 },
  wide: { w: 0.044, curve: 0.013, lw: 0.0062, dimples: true },
};

const INK = "#26222b";
const LIP = "#5a2731";
const MOUTH_IN = "#4a1d27";
const TONGUE = "#e0707c";
const SCLERA = "#fdfcfb";

// ---------- layout ----------

export type Layout = {
  eyeX: number;
  eyeY: number;
  eyeScale: number;
  browY: number;
  noseY: number;
  noseScale: number;
  mouthY: number;
  mouthScale: number;
};

// How big the features are on the head. Bigger reads friendlier and
// carries the face at plaza distance.
export const FACE = 1.4;

export function faceLayout(look: Look, head: Head): Layout {
  const v = head.H / 0.27;
  const eyeY = lerp(-0.04, 0.02, look.eyes.height) * v;
  const eyeScale = lerp(0.78, 1.28, look.eyes.size) * FACE;
  const eye = EYES[look.eyes.style] ?? EYES.round;
  return {
    eyeX: lerp(0.066, 0.104, look.eyes.spacing) * Math.sqrt(head.sx) * 1.18,
    eyeY,
    eyeScale,
    browY: eyeY + eye.h * eyeScale + lerp(0.012, 0.036, look.brows.height) * FACE,
    noseY: eyeY - 0.06 * v,
    noseScale: lerp(0.75, 1.3, look.nose.size) * 1.25,
    mouthY: eyeY - 0.126 * v,
    mouthScale: lerp(0.8, 1.22, look.mouth.size) * 1.3,
  };
}

// ---------- the decal patch ----------

const SIZE = 512;
const X0 = -0.26;
const YT = 0.19;
const SPAN = 0.52;
const YB = YT - SPAN;

export function facePatchGeometry(head: Head) {
  const geo = new THREE.PlaneGeometry(SPAN, SPAN, 40, 40);
  geo.translate(0, (YT + YB) / 2, 0);
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i += 1) {
    const x = p.getX(i);
    const y = p.getY(i);
    const edge = silhouetteX(head, y);
    if (Math.abs(x) < edge) {
      p.setZ(i, surfaceZ(head, x, y) + 0.0025);
    } else {
      // Off the head: fold onto the rim, where the head hides it.
      p.setX(i, Math.sign(x) * edge);
      p.setZ(i, 0);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

// ---------- expression rig ----------

type Expr = {
  openL: number;
  openR: number;
  squint: number;
  browLR: number;
  browRR: number;
  browLT: number;
  browRT: number;
  smile: number;
  smirk: number;
  purse: number;
  gazeX: number;
  gazeY: number;
};

const REST: Expr = {
  openL: 1,
  openR: 1,
  squint: 0,
  browLR: 0,
  browRR: 0,
  browLT: 0,
  browRT: 0,
  smile: 0,
  smirk: 0,
  purse: 0,
  gazeX: 0,
  gazeY: 0,
};

const MOODS: Record<Mood, Partial<Expr>> = {
  neutral: {},
  happy: { smile: 1, squint: 0.5, browLR: 0.35, browRR: 0.35 },
  skeptical: { smirk: 1, smile: -0.2, browRR: 1, browRT: 0.35, browLR: -0.3, browLT: -0.25, openL: 0.8 },
  thinking: { purse: 1, gazeX: 0.5, gazeY: 0.6, browLR: 0.5, browLT: 0.3, browRR: -0.1 },
};

const KEYS = Object.keys(REST) as (keyof Expr)[];

type Pt = [number, number];

function trace(ctx: CanvasRenderingContext2D, pts: Pt[], close = true) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
  if (close) ctx.closePath();
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.ellipse(x, y, r, r, 0, 0, PI * 2);
}

export class FaceRig {
  readonly material: THREE.MeshLambertMaterial;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private look: Look | null = null;
  private layout: Layout | null = null;
  private outline: Pt[] = [];
  private state: Expr = { ...REST };
  private talk = 0;
  private blink = false;
  private key = "";

  constructor() {
    this.canvas = document.createElement("canvas");
    this.canvas.width = SIZE;
    this.canvas.height = SIZE;
    this.ctx = this.canvas.getContext("2d")!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    // Premultiplied upload + premultiplied blending: no dark fringes where
    // features meet transparent canvas.
    this.texture.premultiplyAlpha = true;
    this.material = new THREE.MeshLambertMaterial({
      map: this.texture,
      transparent: true,
      depthWrite: false,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
  }

  setLook(look: Look, layout: Layout, head: Head) {
    this.look = look;
    this.layout = layout;
    const pts: Pt[] = [];
    const n = 48;
    for (let i = 0; i <= n; i += 1) {
      const y = YT - (SPAN * i) / n;
      pts.push([Math.max(0, silhouetteX(head, y) - 0.004), y]);
    }
    this.outline = [...pts, ...pts.reverse().map(([x, y]) => [-x, y] as Pt)];
    this.paint();
  }

  setOpacity(opacity: number) {
    // Premultiplied: colour scales with alpha.
    this.material.opacity = opacity;
    this.material.color.setScalar(opacity);
  }

  tick(dt: number, input: { blink: boolean; mood: Mood; level: number }) {
    const goal = MOODS[input.mood] ?? MOODS.neutral;
    const k = Math.min(1, dt * 9);
    for (const name of KEYS) {
      const target = goal[name] ?? REST[name];
      this.state[name] += (target - this.state[name]) * k;
    }
    this.talk = input.level >= 0.06 ? Math.min(1, input.level) : 0;
    this.blink = input.blink;
    let key = this.blink ? "b" : "o";
    for (const name of KEYS) key += Math.round(this.state[name] * 20);
    key += `|${Math.round(this.talk * 25)}`;
    if (key !== this.key) {
      this.key = key;
      this.paint();
    }
  }

  dispose() {
    this.texture.dispose();
    this.material.dispose();
  }

  private paint() {
    const { look, layout, ctx } = this;
    if (!look || !layout) return;
    const s = this.state;
    const px = SIZE / SPAN;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, SIZE, SIZE);
    // Work in face units, y up.
    ctx.setTransform(px, 0, 0, -px, -X0 * px, YT * px);
    ctx.save();
    trace(ctx, this.outline);
    ctx.clip();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const { eyeX, eyeY, eyeScale, browY, noseY, noseScale, mouthY, mouthScale } = layout;
    const skin = look.face.skin;
    const hair = look.hair.color;

    if (look.facialHair.beard === "stubble") this.stubble(hair, layout);

    if (look.face.blush) {
      for (const side of [-1, 1]) {
        const cx = side * (eyeX + 0.024);
        const cy = eyeY - 0.062;
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 0.032);
        g.addColorStop(0, "rgba(255,112,122,0.42)");
        g.addColorStop(1, "rgba(255,112,122,0)");
        ctx.fillStyle = g;
        ctx.fillRect(cx - 0.04, cy - 0.04, 0.08, 0.08);
      }
    }

    if (look.face.freckles) {
      ctx.fillStyle = rgba(shade(skin, -0.42), 0.7);
      const dots: Pt[] = [[0, 0], [0.012, 0.006], [0.022, -0.002], [0.006, -0.011], [0.017, -0.012], [-0.008, -0.005]];
      for (const side of [-1, 1]) {
        for (const [dx, dy] of dots) {
          circle(ctx, side * (eyeX - 0.004 + dx), eyeY - 0.054 + dy, 0.0027);
          ctx.fill();
        }
      }
    }

    // Soft shadow under the nose bump.
    {
      const r = 0.024 * noseScale;
      ctx.save();
      ctx.translate(0, noseY - 0.02 * noseScale);
      ctx.scale(1, 0.45);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, "rgba(110,50,35,0.16)");
      g.addColorStop(1, "rgba(110,50,35,0)");
      ctx.fillStyle = g;
      ctx.fillRect(-r, -r, 2 * r, 2 * r);
      ctx.restore();
    }

    this.mouth(look, mouthY, mouthScale);
    if (look.facialHair.mustache !== "none") this.mustache(look.facialHair.mustache, hair, (mouthY + noseY) / 2 - 0.006, mouthScale);

    const eye = EYES[look.eyes.style] ?? EYES.round;
    const lidSkin = shade(skin, -0.1);
    const gaze: Pt = [s.gazeX, s.gazeY];
    this.eye(-eyeX, eyeY, -1, eye, eyeScale, this.blink ? 0.05 : s.openL, s.squint, gaze, look.eyes.color, lidSkin);
    this.eye(eyeX, eyeY, 1, eye, eyeScale, this.blink ? 0.05 : s.openR, s.squint, gaze, look.eyes.color, lidSkin);

    const brow = BROWS[look.brows.style] ?? BROWS.flat;
    const browColor = luminance(hair) > 0.55 ? shade(hair, -0.35) : shade(hair, -0.12);
    const bx = eyeX + 0.002;
    this.brow(-bx, browY, -1, brow, s.browLR, s.browLT, browColor);
    this.brow(bx, browY, 1, brow, s.browRR, s.browRT, browColor);

    ctx.restore();
    this.texture.needsUpdate = true;
  }

  private eye(
    cx: number,
    cy: number,
    side: number,
    st: EyeSpec,
    scale: number,
    open: number,
    squint: number,
    gaze: Pt,
    color: string,
    lidSkin: string,
  ) {
    const { ctx } = this;
    const w = st.w * scale;
    const h0 = st.h * scale;
    const tilt = st.tilt ?? 0;
    const at = (x: number, y: number): Pt => [cx + side * x, cy + y + tilt * x * 0.5];
    const N = 24;
    const effective = open * (1 - squint * 0.4);

    if (effective < 0.22) {
      const pts: Pt[] = [];
      for (let k = 0; k <= N; k += 1) {
        const u = k / N;
        pts.push(at(-w + 2 * w * u, -h0 * 0.2 * Math.sin(PI * u) - h0 * 0.1));
      }
      trace(ctx, pts, false);
      ctx.strokeStyle = INK;
      ctx.lineWidth = st.lid * scale * 1.1;
      ctx.stroke();
      return;
    }

    const h = h0 * effective;
    const low = (st.low ?? 1) * (1 - squint * 0.6);
    const top: Pt[] = [];
    const bottom: Pt[] = [];
    for (let k = 0; k <= N; k += 1) {
      const u = k / N;
      if (st.kind === "ellipse") {
        const a = PI * (1 - u);
        top.push(at(w * Math.cos(a), h * Math.sin(a)));
      } else {
        top.push(at(-w + 2 * w * u, h * Math.sin(PI * u) ** 0.85));
      }
    }
    for (let k = N; k >= 0; k -= 1) {
      const u = k / N;
      if (st.kind === "ellipse") {
        const a = PI * (1 - u);
        bottom.push(at(w * Math.cos(a), -h * low * Math.sin(a)));
      } else {
        bottom.push(at(-w + 2 * w * u, -h * low * Math.sin(PI * u) ** 1.1));
      }
    }

    trace(ctx, [...top, ...bottom]);
    ctx.fillStyle = SCLERA;
    ctx.fill();
    ctx.save();
    ctx.clip();

    // Iris, pupil, glints.
    const ir = st.iris * scale;
    const ix = cx + gaze[0] * w * 0.35;
    const iy = cy - h0 * 0.06 + gaze[1] * h0 * 0.3;
    const g = ctx.createRadialGradient(ix, iy - ir * 0.2, ir * 0.1, ix, iy, ir);
    g.addColorStop(0, shade(color, 0.28));
    g.addColorStop(0.7, color);
    g.addColorStop(1, shade(color, -0.45));
    ctx.fillStyle = g;
    circle(ctx, ix, iy, ir);
    ctx.fill();
    ctx.fillStyle = "#15110f";
    circle(ctx, ix, iy, ir * 0.5);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    circle(ctx, ix - ir * 0.32, iy + ir * 0.36, ir * 0.3);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    circle(ctx, ix + ir * 0.36, iy - ir * 0.32, ir * 0.13);
    ctx.fill();

    // A soft shadow under the upper lid gives the eye depth.
    const shadow = ctx.createLinearGradient(0, cy + h, 0, cy + h - 0.014);
    shadow.addColorStop(0, "rgba(40,20,30,0.2)");
    shadow.addColorStop(1, "rgba(40,20,30,0)");
    ctx.fillStyle = shadow;
    ctx.fillRect(cx - w - 0.01, cy - h0 - 0.01, 2 * w + 0.02, 2 * h0 + 0.03);

    let lidLine = top;
    if (st.droop) {
      // Heavy upper lid: skin covers the top of the eye.
      const lidY = (u: number) => cy + h * (1 - 2 * st.droop!) + h * 0.18 * Math.sin(PI * u);
      lidLine = top.map(([x, y], k) => [x, Math.min(y, lidY(k / N))] as Pt);
      ctx.fillStyle = lidSkin;
      ctx.beginPath();
      ctx.moveTo(lidLine[0][0], lidLine[0][1]);
      for (const p of lidLine) ctx.lineTo(p[0], p[1]);
      ctx.lineTo(cx + side * (w + 0.01), cy + h0 + 0.02);
      ctx.lineTo(cx - side * (w + 0.01), cy + h0 + 0.02);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Upper lash line, heavier toward the outer corner.
    ctx.strokeStyle = INK;
    ctx.lineWidth = st.lid * scale;
    trace(ctx, lidLine, false);
    ctx.stroke();
    ctx.lineWidth = st.lid * scale * 1.45;
    trace(ctx, lidLine.slice(Math.floor(N * 0.6)), false);
    ctx.stroke();
    const [ox, oy] = lidLine[N];
    const wing = st.flick ? [0.011, 0.008] : [0.004, 0.0025];
    ctx.lineWidth = st.lid * scale * (st.flick ? 1.1 : 1.3);
    ctx.beginPath();
    ctx.moveTo(lidLine[N - 2][0], lidLine[N - 2][1]);
    ctx.lineTo(ox, oy);
    ctx.lineTo(ox + side * wing[0] * scale, oy + wing[1] * scale);
    ctx.stroke();
  }

  private brow(cx: number, cy: number, side: number, st: BrowSpec, raise: number, tilt: number, color: string) {
    const { ctx } = this;
    const a = tilt * 0.28;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const dy = raise * 0.011 * FACE;
    const N = 20;
    const upper: Pt[] = [];
    const lower: Pt[] = [];
    const put = (lx: number, ly: number): Pt => [cx + side * (lx * ca - ly * sa), cy + dy + lx * sa + ly * ca];
    for (let k = 0; k <= N; k += 1) {
      const u = k / N;
      const lx = (-st.w + 2 * st.w * u) * FACE;
      const ly = st.c(u) * FACE;
      const half = (st.t(u) / 2) * FACE;
      upper.push(put(lx, ly + half));
      lower.push(put(lx, ly - half));
    }
    trace(ctx, [...upper, ...lower.reverse()]);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.0016;
    ctx.stroke();
  }

  private mouth(look: Look, cy: number, ms: number) {
    const { ctx } = this;
    const s = this.state;
    const spec = MOUTHS[look.mouth.style] ?? MOUTHS.smile;
    let w = spec.w * ms * (1 + s.smile * 0.12) * (1 - 0.5 * s.purse);
    const cx = s.purse * 0.014;
    if (this.talk > 0) {
      w = Math.max(spec.w * 0.85, 0.022) * ms * (1 + s.smile * 0.1) * (1 - 0.35 * s.purse);
      const depth = (0.009 + this.talk * 0.032) * ms;
      this.openMouth(cx, cy, w, depth, 0.004 + s.smile * 0.004, depth > 0.014);
      return;
    }
    if (spec.grin) {
      const depth = spec.grin * ms * (1 + 0.25 * Math.max(0, s.smile)) * (1 - 0.6 * s.purse);
      this.openMouth(cx, cy, w, depth, spec.curve * (1 + s.smile * 0.5), true);
      return;
    }
    const curve = (spec.curve + s.smile * 0.008) * ms * (1 - 0.7 * s.purse);
    const pts: Pt[] = [];
    for (let k = 0; k <= 20; k += 1) {
      const u = -1 + (2 * k) / 20;
      const smirk = s.smirk * (0.008 * Math.max(0, u) ** 2 - 0.002 * Math.max(0, -u) ** 2);
      pts.push([cx + u * w, cy - curve * (1 - u * u) + curve * 0.5 + smirk]);
    }
    ctx.strokeStyle = LIP;
    ctx.lineWidth = spec.lw * Math.sqrt(ms);
    trace(ctx, pts, false);
    ctx.stroke();
    if (spec.dimples) {
      ctx.lineWidth = spec.lw * 0.55;
      for (const side of [-1, 1]) {
        const ex = cx + side * (w + 0.004);
        const ey = cy + curve * 0.5 + 0.003;
        ctx.beginPath();
        ctx.moveTo(ex, ey);
        ctx.quadraticCurveTo(ex + side * 0.004, ey - 0.003, ex + side * 0.001, ey - 0.007);
        ctx.stroke();
      }
    }
  }

  // A rounded open mouth: grins, and talking.
  private openMouth(cx: number, cy: number, w: number, depth: number, curve: number, teeth: boolean) {
    const { ctx } = this;
    const N = 20;
    const top: Pt[] = [];
    const bottom: Pt[] = [];
    const topY = (u: number) => cy + 0.004 - curve * 0.35 * (1 - u * u) + curve * 0.3 * u * u;
    for (let k = 0; k <= N; k += 1) {
      const u = -1 + (2 * k) / N;
      top.push([cx + u * w, topY(u)]);
    }
    for (let k = N; k >= 0; k -= 1) {
      const u = -1 + (2 * k) / N;
      bottom.push([cx + u * w, topY(u) - depth * Math.max(0, 1 - u * u) ** 0.75]);
    }
    trace(ctx, [...top, ...bottom]);
    ctx.fillStyle = MOUTH_IN;
    ctx.fill();
    ctx.save();
    ctx.clip();
    if (teeth) {
      ctx.fillStyle = "#ffffff";
      trace(ctx, [...top, ...top.slice().reverse().map(([x, y]) => [x, y - depth * 0.34] as Pt)]);
      ctx.fill();
    }
    ctx.fillStyle = TONGUE;
    ctx.beginPath();
    ctx.ellipse(cx, topY(0) - depth * 0.95, w * 0.55, depth * 0.42, 0, 0, PI * 2);
    ctx.fill();
    ctx.restore();
    trace(ctx, [...top, ...bottom]);
    ctx.strokeStyle = LIP;
    ctx.lineWidth = 0.0032;
    ctx.stroke();
  }

  private mustache(style: Look["facialHair"]["mustache"], color: string, cy: number, ms: number) {
    const { ctx } = this;
    const N = 24;
    if (style === "thin") {
      const w = 0.03 * ms;
      const pts: Pt[] = [];
      for (let k = 0; k <= N; k += 1) {
        const u = -1 + (2 * k) / N;
        pts.push([u * w, cy + 0.004 * (1 - u * u) - 0.006 * u * u]);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 0.0045;
      trace(ctx, pts, false);
      ctx.stroke();
      return;
    }
    const w = 0.044 * Math.sqrt(ms);
    const top: Pt[] = [];
    const bottom: Pt[] = [];
    for (let k = 0; k <= N; k += 1) {
      const u = -1 + (2 * k) / N;
      const y = cy + 0.006 * (1 - u * u) - 0.009 * u * u - 0.0022 * Math.exp(-(u * u) / 0.02);
      top.push([u * w, y]);
    }
    for (let k = N; k >= 0; k -= 1) {
      const u = -1 + (2 * k) / N;
      const y = cy + 0.006 * (1 - u * u) - 0.009 * u * u;
      bottom.push([u * w, y - (0.014 * (1 - Math.abs(u) ** 2.5) + 0.002)]);
    }
    trace(ctx, [...top, ...bottom]);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.002;
    ctx.stroke();
  }

  private stubble(color: string, layout: Layout) {
    const { ctx } = this;
    const { eyeY, noseY, mouthY } = layout;
    const region: Pt[] = [
      [-0.26, eyeY - 0.03],
      [-0.17, eyeY - 0.075],
      [-0.07, mouthY + 0.02],
      [-0.03, noseY - 0.028],
      [0.03, noseY - 0.028],
      [0.07, mouthY + 0.02],
      [0.17, eyeY - 0.075],
      [0.26, eyeY - 0.03],
      [0.26, YB],
      [-0.26, YB],
    ];
    ctx.save();
    trace(ctx, region);
    ctx.clip();
    ctx.fillStyle = rgba(color, 0.2);
    ctx.fillRect(-0.26, YB, 0.52, 0.4);
    ctx.fillStyle = rgba(color, 0.38);
    let seed = 7;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 320; i += 1) {
      const x = -0.22 + rand() * 0.44;
      const y = mouthY + 0.06 - rand() * 0.24;
      circle(ctx, x, y, 0.0011);
      ctx.fill();
    }
    ctx.restore();
  }
}
