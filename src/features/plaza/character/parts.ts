import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Look } from "../look";
import { EYES, type Layout } from "./face";
import { type Head, radiusAt, revolve, surfaceZ } from "./head";

// Body pieces shared by every character, a material cache, and the
// per-look glasses and nose.

function once<T>(make: () => T): () => T {
  let value: T | undefined;
  return () => {
    if (value === undefined) value = make();
    return value;
  };
}

// Smooth lathe shapes, listed top to bottom as (radius, height).
export const shared = {
  sphere: once(() => new THREE.SphereGeometry(1, 32, 24)),
  torso: once(() =>
    revolve(
      [
        [0, 0.888], [0.05, 0.885], [0.1, 0.873], [0.142, 0.853], [0.166, 0.826], [0.175, 0.795],
        [0.172, 0.75], [0.163, 0.7], [0.152, 0.65], [0.145, 0.6], [0.144, 0.555], [0.149, 0.515],
        [0.156, 0.49], [0.154, 0.474], [0.13, 0.468], [0, 0.466],
      ],
      48,
      56,
    ),
  ),
  hips: once(() =>
    revolve(
      [[0, 0.54], [0.12, 0.54], [0.142, 0.52], [0.146, 0.48], [0.14, 0.44], [0.12, 0.405], [0.08, 0.385], [0, 0.38]],
      40,
      28,
    ),
  ),
  leg: once(() =>
    revolve(
      [[0, 0.03], [0.035, 0.026], [0.054, 0.005], [0.056, -0.04], [0.052, -0.15], [0.047, -0.28], [0.043, -0.37], [0.03, -0.395], [0, -0.4]],
      24,
      32,
    ),
  ),
  sleeve: once(() =>
    revolve(
      [[0, 0.045], [0.03, 0.04], [0.05, 0.015], [0.052, -0.03], [0.049, -0.1], [0.046, -0.135], [0.035, -0.142], [0, -0.144]],
      28,
      24,
    ),
  ),
  arm: once(() => new THREE.CapsuleGeometry(0.03, 0.22, 8, 18)),
  neck: once(() => new THREE.CapsuleGeometry(0.047, 0.05, 8, 20)),
  collar: once(() => new THREE.TorusGeometry(0.052, 0.011, 12, 40).rotateX(Math.PI / 2)),
  hem: once(() => new THREE.TorusGeometry(0.153, 0.009, 10, 56).rotateX(Math.PI / 2)),
};

const materials = new Map<string, THREE.MeshStandardMaterial>();

export function mat(color: string, opacity = 1, opts: { rough?: number; metal?: number; double?: boolean } = {}) {
  const rough = opts.rough ?? 0.62;
  const key = `${color}|${opacity}|${rough}|${opts.metal ?? 0}|${opts.double ? 1 : 0}`;
  let m = materials.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: rough,
      metalness: opts.metal ?? 0,
      transparent: opacity < 1,
      opacity,
      side: opts.double ? THREE.DoubleSide : THREE.FrontSide,
    });
    materials.set(key, m);
  }
  return m;
}

// The nose is a soft 3D bump: one or more squashed spheres half sunk into
// the face. Offsets and radii are in face units, before the size slider.
type Blob = { at: [number, number]; r: [number, number, number] };
const NOSES: Record<Look["nose"]["style"], Blob[]> = {
  button: [{ at: [0, 0], r: [0.022, 0.019, 0.02] }],
  small: [{ at: [0, 0.006], r: [0.016, 0.014, 0.017] }],
  round: [{ at: [0, -0.002], r: [0.032, 0.027, 0.026] }],
  long: [
    { at: [0, 0.026], r: [0.014, 0.04, 0.016] },
    { at: [0, -0.006], r: [0.02, 0.02, 0.022] },
  ],
  wide: [
    { at: [0, 0], r: [0.034, 0.018, 0.02] },
    { at: [-0.026, -0.004], r: [0.014, 0.012, 0.012] },
    { at: [0.026, -0.004], r: [0.014, 0.012, 0.012] },
  ],
};

export function noseBlobs(head: Head, style: Look["nose"]["style"], layout: Layout) {
  const k = layout.noseScale;
  return (NOSES[style] ?? NOSES.button).map(({ at, r }) => {
    const x = at[0] * k;
    const y = layout.noseY + at[1] * k;
    const scale: [number, number, number] = [r[0] * k, r[1] * k, r[2] * k];
    const z = surfaceZ(head, x, y) - scale[2] * 0.35;
    return { position: [x, y, z] as [number, number, number], scale };
  });
}

// Where the ears sit, and whether this head has room for them.
export function earSpots(head: Head, layout: Layout) {
  const y = layout.eyeY - 0.012;
  const x = radiusAt(head, y) * head.sx - 0.004;
  return [-1, 1].map((side) => ({
    position: [side * x, y, -0.012] as [number, number, number],
    rotation: [0, side * 0.35, 0] as [number, number, number],
  }));
}

function roundedRect(hw: number, hh: number, r: number, path: THREE.Path, cx = 0, cy = 0) {
  const rr = Math.min(r, hw, hh);
  path.moveTo(cx - hw + rr, cy - hh);
  path.lineTo(cx + hw - rr, cy - hh);
  path.quadraticCurveTo(cx + hw, cy - hh, cx + hw, cy - hh + rr);
  path.lineTo(cx + hw, cy + hh - rr);
  path.quadraticCurveTo(cx + hw, cy + hh, cx + hw - rr, cy + hh);
  path.lineTo(cx - hw + rr, cy + hh);
  path.quadraticCurveTo(cx - hw, cy + hh, cx - hw, cy + hh - rr);
  path.lineTo(cx - hw, cy - hh + rr);
  path.quadraticCurveTo(cx - hw, cy - hh, cx - hw + rr, cy - hh);
  return path;
}

function ellipsePath(rx: number, ry: number, path: THREE.Path, cy = 0) {
  path.absellipse(0, cy, rx, ry, 0, Math.PI * 2, false, 0);
  return path;
}

function lensFrame(style: Exclude<Look["glasses"]["style"], "none">, L: number) {
  const shape = new THREE.Shape();
  const hole = new THREE.Path();
  switch (style) {
    case "round":
      ellipsePath(L, L, shape);
      ellipsePath(L - 0.0075, L - 0.0075, hole);
      break;
    case "square":
      roundedRect(L * 1.1, L * 0.8, 0.016, shape);
      roundedRect(L * 1.1 - 0.0085, L * 0.8 - 0.0085, 0.01, hole);
      break;
    case "thin":
      ellipsePath(L * 1.05, L * 0.88, shape);
      ellipsePath(L * 1.05 - 0.0036, L * 0.88 - 0.0036, hole);
      break;
    case "browline": {
      const hw = L * 1.12;
      const hh = L * 0.82;
      roundedRect(hw, hh, 0.02, shape);
      // Heavy top bar, wire rim below.
      roundedRect(hw - 0.004, hh - 0.0105, 0.016, hole, 0, -0.0065);
      break;
    }
  }
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.005,
    bevelEnabled: true,
    bevelThickness: 0.0022,
    bevelSize: 0.0018,
    bevelSegments: 2,
    curveSegments: 14,
  });
  geo.translate(0, 0, -0.0025);
  return geo;
}

function tube(points: THREE.Vector3[], radius: number) {
  const curve = new THREE.QuadraticBezierCurve3(points[0], points[1], points[2]);
  return new THREE.TubeGeometry(curve, 20, radius, 10, false);
}

export function glassesGeometry(head: Head, style: Look["glasses"]["style"], eyeStyle: Look["eyes"]["style"], layout: Layout) {
  if (style === "none") return null;
  const eye = EYES[eyeStyle] ?? EYES.round;
  const { eyeX, eyeY } = layout;
  const L = Math.min(eyeX - 0.008, Math.max(0.04, eye.w * layout.eyeScale * 1.25 + 0.012));
  const zF = surfaceZ(head, eyeX, eyeY) + 0.028;
  const yC = eyeY + 0.003;
  const parts: THREE.BufferGeometry[] = [];
  const wrap = 0.15;
  for (const side of [-1, 1]) {
    const lens = lensFrame(style, L);
    lens.rotateY(side * wrap);
    lens.translate(side * eyeX, yC, zF);
    parts.push(lens);
    const rx = radiusAt(head, eyeY) * head.sx;
    const outerX = side * (eyeX + L * Math.cos(wrap));
    const outerZ = zF - L * Math.sin(wrap);
    parts.push(
      tube(
        [
          new THREE.Vector3(outerX, yC + L * 0.3, outerZ),
          new THREE.Vector3(side * (rx + 0.022), yC + L * 0.2, zF * 0.75),
          new THREE.Vector3(side * (rx + 0.004), eyeY + 0.01, -0.03),
        ],
        0.0042,
      ),
    );
  }
  const innerX = eyeX - L * Math.cos(wrap) + 0.002;
  const innerZ = zF + L * Math.sin(wrap) - 0.004;
  parts.push(
    tube(
      [
        new THREE.Vector3(-innerX, yC + L * 0.25, innerZ),
        new THREE.Vector3(0, yC + L * 0.25 + 0.012, innerZ + 0.008),
        new THREE.Vector3(innerX, yC + L * 0.25, innerZ),
      ],
      style === "browline" ? 0.006 : 0.0045,
    ),
  );
  const flat = parts.map((g) => {
    g.deleteAttribute("uv");
    const out = g.index ? g.toNonIndexed() : g;
    if (out !== g) g.dispose();
    return out;
  });
  const merged = mergeGeometries(flat, false);
  for (const g of flat) g.dispose();
  return merged;
}
