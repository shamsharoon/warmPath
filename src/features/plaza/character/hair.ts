import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Look } from "../look";
import { grid, type Head, hangProfile, hangT, profile, profileNormal, radiusAt, tAtY } from "./head";

// Hair is a sculpted shell over the head. For every direction around the
// head (phi, 0 = front, + toward the character's left/+x) a style says where
// the hair stops (its hairline or hem, as a profile angle t) and how thick it
// is at each point. Long styles "hang": below the widest point they drop
// straight down instead of following the jaw. Extras (ponytail, bun, braids)
// are smooth pieces merged into the same mesh.

type Style = Look["hair"]["style"];
const PI = Math.PI;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
function smooth(e0: number, e1: number, x: number) {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}
const pos = (v: number) => (v > 0 ? v : 0);
const gauss = (d2: number, w: number) => Math.exp(-d2 / (w * w));
const dist2 = (d: THREE.Vector3, x: number, y: number, z: number) => (d.x - x) ** 2 + (d.y - y) ** 2 + (d.z - z) ** 2;

// Smoothly interpolated keys over phi in [-PI, PI], sorted by angle.
function keyed(keys: [number, number][]) {
  return (phi: number) => {
    for (let i = 0; i + 1 < keys.length; i += 1) {
      const [a0, v0] = keys[i];
      const [a1, v1] = keys[i + 1];
      if (phi <= a1) {
        const s = clamp01((phi - a0) / (a1 - a0 || 1));
        return v0 + (v1 - v0) * s * s * (3 - 2 * s);
      }
    }
    return keys[keys.length - 1][1];
  };
}
// Mirror-symmetric keys, given for phi from 0 to PI.
function sym(keys: [number, number][]) {
  const left = keys
    .slice(1)
    .reverse()
    .map(([a, v]) => [-a, v] as [number, number]);
  return keyed([...left, ...keys]);
}

// Soft lumps for curly textures; continuous everywhere on the head.
function lumps(d: THREE.Vector3, f: number) {
  const n =
    (Math.sin(f * d.x + 1.3) + Math.sin(f * d.y + 0.4) + Math.sin(f * d.z + 2.2) + Math.sin(f * 0.7 * (d.x + d.z) + 0.9)) /
    4;
  return (n * 0.5 + 0.5) ** 2;
}

// Strip to positions only, weld, recompute normals: lets pieces merge.
function clean(geo: THREE.BufferGeometry) {
  for (const name of Object.keys(geo.attributes)) if (name !== "position") geo.deleteAttribute(name);
  const welded = mergeVertices(geo, 1e-5);
  geo.dispose();
  welded.computeVertexNormals();
  return welded;
}

// A tube along points whose radius follows radius(u), u from 0 to 1.
function taperedTube(points: THREE.Vector3[], radius: (u: number) => number, tubular = 36, radial = 16) {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, tubular, 1, radial, false);
  const attr = geo.attributes.position as THREE.BufferAttribute;
  const p = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i <= tubular; i += 1) {
    const u = i / tubular;
    curve.getPointAt(u, c);
    const r = Math.max(0.002, radius(u));
    for (let j = 0; j <= radial; j += 1) {
      const k = i * (radial + 1) + j;
      p.fromBufferAttribute(attr, k).sub(c).multiplyScalar(r).add(c);
      attr.setXYZ(k, p.x, p.y, p.z);
    }
  }
  return clean(geo);
}

function blob(at: THREE.Vector3, scale: THREE.Vector3, up?: THREE.Vector3, detail: [number, number] = [24, 16]) {
  const geo = new THREE.SphereGeometry(1, detail[0], detail[1]);
  const q = new THREE.Quaternion();
  if (up) q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up.clone().normalize());
  geo.applyMatrix4(new THREE.Matrix4().compose(at, q, scale));
  return clean(geo);
}

function ring(at: THREE.Vector3, axis: THREE.Vector3, radius: number, tube: number) {
  const geo = new THREE.TorusGeometry(radius, tube, 12, 32);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis.clone().normalize());
  geo.applyMatrix4(new THREE.Matrix4().compose(at, q, new THREE.Vector3(1, 1, 1)));
  return clean(geo);
}

type Spec = {
  end: (phi: number) => number;
  thick: (d: THREE.Vector3) => number;
  edge?: number;
  taper?: number;
  hang?: boolean;
  flare?: number;
  ears?: boolean;
  extras?: () => THREE.BufferGeometry[];
};

function specFor(style: Style, head: Head): Spec | null {
  const ty = (y: number) => hangT(head, y);
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  switch (style) {
    case "bald":
      return null;
    case "buzz":
      return {
        end: sym([[0, 0.95], [0.9, 1.05], [1.5, 1.42], [2.2, 1.92], [PI, 2.05]]),
        thick: () => 0.008,
        edge: 0.005,
        taper: 0.2,
      };
    case "short":
      return {
        end: sym([[0, 0.98], [0.5, 0.95], [1.0, 1.15], [1.5, 1.42], [2.3, 1.95], [PI, 2.08]]),
        thick: (d) => 0.028 + 0.026 * pos(d.y),
        edge: 0.013,
        taper: 0.3,
      };
    case "side-part":
      return {
        end: keyed([
          [-PI, 2.05], [-2.3, 1.95], [-1.5, 1.45], [-0.7, 1.17], [-0.15, 1.03],
          [0.45, 0.92], [1.0, 1.08], [1.5, 1.42], [2.3, 1.95], [PI, 2.05],
        ]),
        thick: (d) => {
          const th = 0.032 + 0.02 * pos(d.y) + 0.024 * smooth(0.3, -0.6, d.x) * smooth(-0.2, 0.5, d.y);
          const groove = gauss((d.x - 0.4) ** 2, 0.07) * smooth(0.15, 0.55, d.y) * smooth(-0.5, 0.1, d.z);
          return th * (1 - 0.7 * groove);
        },
        edge: 0.017,
        taper: 0.28,
      };
    case "swoop":
      return {
        end: keyed([
          [-PI, 2.05], [-2.3, 1.95], [-1.5, 1.48], [-0.85, 1.34], [-0.3, 1.2],
          [0.3, 1.0], [0.9, 1.02], [1.5, 1.42], [2.3, 1.95], [PI, 2.05],
        ]),
        thick: (d) => 0.03 + 0.025 * pos(d.y) + 0.055 * gauss(dist2(d, -0.25, 0.5, 0.8), 0.55),
        edge: 0.022,
        taper: 0.3,
      };
    case "quiff":
      return {
        end: sym([[0, 0.9], [0.6, 0.96], [1.1, 1.2], [1.5, 1.42], [2.3, 1.95], [PI, 2.05]]),
        thick: (d) => 0.012 + 0.026 * smooth(0.2, 0.8, d.y) + 0.085 * gauss(dist2(d, 0, 0.7, 0.72), 0.42),
        edge: 0.016,
        taper: 0.22,
      };
    case "curly-short":
      return {
        end: sym([[0, 1.0], [0.8, 1.1], [1.5, 1.46], [2.3, 1.95], [PI, 2.02]]),
        thick: (d) => 0.036 + 0.018 * pos(d.y) + 0.03 * lumps(d, 13),
        edge: 0.02,
        taper: 0.25,
      };
    case "afro":
      return {
        end: sym([[0, 0.95], [0.8, 1.15], [1.4, 1.7], [2.3, 2.05], [PI, 2.15]]),
        thick: (d) => 0.1 + 0.035 * pos(d.y) + 0.025 * lumps(d, 10),
        edge: 0.03,
        taper: 0.35,
        ears: false,
      };
    case "bob":
      return {
        end: sym([[0, 1.12], [0.62, 1.1], [0.82, 1.3], [1.08, ty(-0.19)], [1.8, ty(-0.18)], [PI, ty(-0.15)]]),
        thick: (d) => 0.034 + 0.014 * pos(d.y),
        edge: 0.03,
        taper: 0.12,
        hang: true,
        flare: -0.012,
        ears: false,
      };
    case "shoulder":
      return {
        end: keyed([
          [-PI, ty(-0.44)], [-1.7, ty(-0.42)], [-1.08, ty(-0.38)], [-0.85, 1.35], [-0.45, 1.22],
          [0.1, 1.0], [0.55, 0.98], [0.85, 1.3], [1.08, ty(-0.38)], [1.7, ty(-0.42)], [PI, ty(-0.44)],
        ]),
        thick: (d) => 0.03 + 0.016 * pos(d.y) + 0.012 * smooth(0.2, -0.6, d.x) * smooth(0, 0.6, d.y),
        edge: 0.024,
        taper: 0.14,
        hang: true,
        flare: 0.022,
        ears: false,
      };
    case "long":
      return {
        end: sym([[0, 0.94], [0.4, 1.08], [0.75, 1.4], [1.05, ty(-0.4)], [1.7, ty(-0.6)], [PI, ty(-0.7)]]),
        thick: (d) =>
          (0.028 + 0.012 * pos(d.y)) *
          (1 - 0.55 * gauss(d.x * d.x, 0.06) * smooth(0.2, 0.6, d.y) * smooth(-0.3, 0.3, d.z)),
        edge: 0.022,
        taper: 0.14,
        hang: true,
        flare: 0.035,
        ears: false,
      };
    case "ponytail": {
      const zb = -radiusAt(head, 0.1) * head.sz;
      return {
        end: sym([[0, 0.95], [0.8, 1.05], [1.5, 1.45], [2.3, 1.98], [PI, 2.1]]),
        thick: (d) => 0.018 + 0.012 * pos(d.y),
        edge: 0.011,
        taper: 0.2,
        extras: () => [
          taperedTube(
            [v(0, 0.11, zb + 0.05), v(0, 0.1, zb - 0.03), v(0, 0.0, zb - 0.085), v(0, -0.16, zb - 0.09), v(0, -0.3, zb - 0.05), v(0, -0.38, zb - 0.02)],
            (u) => 0.05 * Math.sin(PI * (0.15 + 0.85 * u)) ** 0.7,
          ),
          ring(v(0, 0.104, zb - 0.022), v(0, -0.15, -1), 0.03, 0.011),
        ],
      };
    }
    case "bun": {
      const at = v(0, head.H * 0.82, -head.R * 0.42 * head.sz);
      const dir = at.clone().normalize();
      return {
        end: sym([[0, 0.92], [0.8, 1.02], [1.5, 1.45], [2.3, 1.98], [PI, 2.08]]),
        thick: (d) => 0.017 + 0.01 * pos(d.y),
        edge: 0.011,
        taper: 0.2,
        extras: () => [
          blob(at, v(0.1, 0.088, 0.1), dir, [32, 24]),
          ring(at.clone().addScaledVector(dir, -0.05), dir, 0.068, 0.022),
        ],
      };
    }
    case "braids": {
      const rx = head.rWide * head.sx;
      return {
        end: sym([[0, 0.96], [0.6, 1.06], [1.5, 1.5], [2.3, 1.98], [PI, 2.08]]),
        thick: (d) =>
          (0.02 + 0.01 * pos(d.y)) * (1 - 0.6 * gauss(d.x * d.x, 0.05) * smooth(0.2, 0.6, d.y) * smooth(-0.4, 0.3, d.z)),
        edge: 0.011,
        taper: 0.2,
        extras: () => {
          const out: THREE.BufferGeometry[] = [];
          for (const s of [-1, 1]) {
            const curve = new THREE.CatmullRomCurve3([
              v(s * (rx - 0.03), -0.02, -0.07),
              v(s * (rx - 0.005), -0.14, -0.03),
              v(s * (rx - 0.03), -0.28, 0.02),
              v(s * (rx - 0.07), -0.4, 0.075),
            ]);
            const count = 7;
            for (let k = 0; k < count; k += 1) {
              const u = 0.08 + (k / (count - 1)) * 0.82;
              const r = 0.036 * (1 - 0.25 * u);
              out.push(blob(curve.getPointAt(u), v(r, r * 1.4, r * 0.95), curve.getTangentAt(u), [18, 12]));
            }
            const tip = curve.getPointAt(1);
            const tan = curve.getTangentAt(1);
            out.push(ring(curve.getPointAt(0.95), tan, 0.021, 0.008));
            out.push(blob(tip.clone().addScaledVector(tan, 0.022), v(0.022, 0.034, 0.022), tan, [16, 12]));
          }
          return out;
        },
      };
    }
  }
}

const COLS = 96;
const ROWS = 40;

export function hairGeometry(head: Head, style: Style): { geometry: THREE.BufferGeometry | null; ears: boolean } {
  const spec = specFor(style, head);
  if (!spec) return { geometry: null, ears: true };
  const edge = spec.edge ?? 0.006;
  const taper = spec.taper ?? 0.3;
  const flare = spec.flare ?? 0;
  const d = new THREE.Vector3();
  const ends = Array.from({ length: COLS + 1 }, (_, i) => spec.end(-PI + (i / COLS) * 2 * PI));

  const shell = grid(COLS, ROWS + 1, (i, j, out) => {
    const phi = -PI + (i / COLS) * 2 * PI;
    const tEnd = ends[i];
    const hem = j > ROWS;
    const t = tEnd * (Math.min(j, ROWS) / ROWS);
    let r: number;
    let y: number;
    let nr: number;
    let ny: number;
    if (spec.hang) {
      [r, y, nr, ny] = hangProfile(head, t, flare);
    } else {
      [r, y] = profile(head, t);
      [nr, ny] = profileNormal(head, t);
    }
    const s = Math.sin(phi);
    const c = Math.cos(phi);
    let th: number;
    if (hem) {
      // Tuck the edge back under so the hair reads as having thickness.
      th = -0.006;
      y += spec.hang && t > head.tWide ? 0.006 : 0;
    } else {
      d.set((s * r) / head.R, y / head.H, (c * r) / head.R);
      const ramp = smooth(0, taper, tEnd - t);
      th = edge + (spec.thick(d) - edge) * ramp;
    }
    out.set(s * (r * head.sx + nr * th), y + ny * th, c * (r * head.sz + nr * th));
  });

  if (!spec.extras) return { geometry: shell, ears: spec.ears ?? true };
  const merged = mergeGeometries([shell, ...spec.extras()], false);
  return { geometry: merged ?? shell, ears: spec.ears ?? true };
}

// Short, full and goatee beards as shells over the jaw. Stubble is painted on
// the face instead (see face.ts).
export function beardGeometry(
  head: Head,
  style: Look["facialHair"]["beard"],
  layout: { eyeY: number; mouthY: number },
): THREE.BufferGeometry | null {
  if (style === "none" || style === "stubble") return null;
  const { eyeY, mouthY } = layout;
  const t = (y: number) => tAtY(head, y);
  const goatee = style === "goatee";
  const P = goatee ? 0.42 : 1.62;
  const from = goatee
    ? sym([[0, t(mouthY - 0.028)], [0.42, t(mouthY - 0.05)]])
    : sym([
        [0, t(mouthY - 0.032)],
        [0.28, t(mouthY - 0.012)],
        [0.55, t(mouthY + 0.026)],
        [1.0, t(eyeY - 0.075)],
        [1.45, t(eyeY - 0.03)],
        [1.62, t(eyeY + 0.01)],
      ]);
  const tTo = PI - (goatee ? 0.45 : style === "short" ? 0.3 : 0.15);
  const thick = (d: THREE.Vector3) => {
    if (style === "short") return 0.012;
    if (goatee) return 0.018 + 0.014 * smooth(-0.6, -0.95, d.y);
    return 0.024 + 0.022 * smooth(-0.55, -0.95, d.y) * pos(d.z);
  };
  const cols = goatee ? 24 : 56;
  const rows = 22;
  const d = new THREE.Vector3();
  return grid(cols, rows, (i, j, out) => {
    const phi = -P + (i / cols) * 2 * P;
    const t0 = from(phi);
    const tt = t0 + (tTo - t0) * (j / rows);
    const [r, y] = profile(head, tt);
    const [nr, ny] = profileNormal(head, tt);
    const s = Math.sin(phi);
    const c = Math.cos(phi);
    d.set((s * r) / head.R, y / head.H, (c * r) / head.R);
    const ramp = smooth(0, 0.16, tt - t0) * smooth(0, 0.22, P - Math.abs(phi)) * smooth(0, 0.18, tTo - tt);
    const th = 0.004 + (thick(d) - 0.004) * ramp;
    out.set(s * (r * head.sx + nr * th), y + ny * th, c * (r * head.sz + nr * th));
  });
}
