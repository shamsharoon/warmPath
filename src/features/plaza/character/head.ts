import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Look } from "../look";

// The head is a surface of revolution: a profile curve r(t), y(t) (t runs from
// 0 at the crown to PI at the chin) spun around the vertical axis, then
// stretched sideways by the face width. Hair, beards and the face decal are
// all built on top of the same analytic profile, so they hug any face shape.

export const CHIN_Y = 0.905; // model units at scale 1, feet at 0

type Shape = Look["face"]["shape"];

const pos = (v: number) => (v > 0 ? v : 0);

const SHAPES: Record<Shape, { R: number; H: number; raw: (t: number) => [number, number] }> = {
  round: { R: 0.27, H: 0.268, raw: (t) => [Math.sin(t), Math.cos(t)] },
  oval: {
    R: 0.262,
    H: 0.285,
    raw: (t) => [Math.sin(t) * (1 - 0.13 * pos(-Math.cos(t)) ** 2), Math.cos(t)],
  },
  long: {
    R: 0.252,
    H: 0.304,
    raw: (t) => [Math.sin(t) * (1 - 0.08 * pos(-Math.cos(t)) ** 2), Math.cos(t)],
  },
  square: {
    R: 0.262,
    H: 0.27,
    raw: (t) => {
      const c = Math.cos(t);
      const e = c < 0 ? 0.6 : 0.82;
      return [Math.abs(Math.sin(t)) ** e, Math.sign(c) * Math.abs(c) ** e];
    },
  },
  heart: {
    R: 0.272,
    H: 0.278,
    raw: (t) => {
      const c = Math.cos(t);
      return [Math.sin(t) * (1 + 0.05 * pos(c)) * (1 - 0.27 * pos(-c) ** 1.6), c];
    },
  },
};

const SAMPLES = 160;

export type Head = {
  shape: Shape;
  R: number;
  H: number;
  sx: number;
  sz: number;
  rs: Float64Array;
  ys: Float64Array;
  tWide: number;
  rWide: number;
  yWide: number;
};

export function makeHead(face: { shape: Shape; width: number }): Head {
  const spec = SHAPES[face.shape] ?? SHAPES.round;
  const rs = new Float64Array(SAMPLES + 1);
  const ys = new Float64Array(SAMPLES + 1);
  let wide = 0;
  for (let i = 0; i <= SAMPLES; i += 1) {
    const [a, b] = spec.raw((i / SAMPLES) * Math.PI);
    rs[i] = a * spec.R;
    ys[i] = b * spec.H;
    if (rs[i] > rs[wide]) wide = i;
  }
  return {
    shape: face.shape in SHAPES ? face.shape : "round",
    R: spec.R,
    H: spec.H,
    sx: 0.9 + 0.22 * face.width,
    sz: 0.94,
    rs,
    ys,
    tWide: (wide / SAMPLES) * Math.PI,
    rWide: rs[wide],
    yWide: ys[wide],
  };
}

// Radius (before the sideways stretch) and height at profile angle t.
export function profile(head: Head, t: number): [number, number] {
  const [a, b] = SHAPES[head.shape].raw(Math.min(Math.PI, Math.max(0, t)));
  return [a * head.R, b * head.H];
}

// Outward normal of the profile curve at t, in the (r, y) plane.
export function profileNormal(head: Head, t: number): [number, number] {
  if (t < 1e-3) return [0, 1];
  if (t > Math.PI - 1e-3) return [0, -1];
  const e = Math.min(1e-3, t, Math.PI - t);
  const [r1, y1] = profile(head, t - e);
  const [r2, y2] = profile(head, t + e);
  const tx = r2 - r1;
  const ty = y2 - y1;
  const len = Math.hypot(tx, ty) || 1;
  return [-ty / len, tx / len];
}

// Profile radius at height y (0 above the crown or below the chin).
export function radiusAt(head: Head, y: number): number {
  const { ys, rs } = head;
  if (y >= ys[0] || y <= ys[SAMPLES]) return 0;
  let lo = 0;
  let hi = SAMPLES;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ys[mid] >= y) lo = mid;
    else hi = mid;
  }
  const k = (ys[lo] - y) / (ys[lo] - ys[hi] || 1);
  return rs[lo] + (rs[hi] - rs[lo]) * k;
}

// Profile angle t where the head reaches height y.
export function tAtY(head: Head, y: number): number {
  const { ys } = head;
  if (y >= ys[0]) return 0;
  if (y <= ys[SAMPLES]) return Math.PI;
  let lo = 0;
  let hi = SAMPLES;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ys[mid] >= y) lo = mid;
    else hi = mid;
  }
  const k = (ys[lo] - y) / (ys[lo] - ys[hi] || 1);
  return ((lo + k) / SAMPLES) * Math.PI;
}

// Like tAtY, but below the widest point hair hangs straight down instead of
// following the jaw, so t keeps growing past the chin.
export function hangT(head: Head, y: number): number {
  if (y >= head.yWide) return tAtY(head, y);
  return head.tWide + (head.yWide - y) / head.H;
}

// Point and normal on the hanging-hair profile.
export function hangProfile(head: Head, t: number, flare: number): [number, number, number, number] {
  if (t <= head.tWide) {
    const [r, y] = profile(head, t);
    const [nr, ny] = profileNormal(head, t);
    return [r, y, nr, ny];
  }
  const k = Math.min(1, (t - head.tWide) / 2.4);
  return [head.rWide + flare * k * k, head.yWide - (t - head.tWide) * head.H, 1, 0];
}

// Depth of the head's front surface at (x, y), or 0 outside the silhouette.
export function surfaceZ(head: Head, x: number, y: number): number {
  const r = radiusAt(head, y);
  const q = r * r - (x / head.sx) ** 2;
  return q > 0 ? head.sz * Math.sqrt(q) : 0;
}

// Half-width of the head's silhouette (seen from the front) at height y.
export function silhouetteX(head: Head, y: number): number {
  return radiusAt(head, y) * head.sx;
}

// A (cols x rows) grid surface. Columns run around (phi), rows run downward;
// the winding makes normals face outward for that orientation. Seams and
// poles are welded so shading stays smooth.
export function grid(cols: number, rows: number, at: (i: number, j: number, out: THREE.Vector3) => void) {
  const positions = new Float32Array((cols + 1) * (rows + 1) * 3);
  const v = new THREE.Vector3();
  let k = 0;
  for (let i = 0; i <= cols; i += 1) {
    for (let j = 0; j <= rows; j += 1) {
      at(i, j, v);
      positions[k++] = v.x;
      positions[k++] = v.y;
      positions[k++] = v.z;
    }
  }
  const index: number[] = [];
  for (let i = 0; i < cols; i += 1) {
    for (let j = 0; j < rows; j += 1) {
      const a = i * (rows + 1) + j;
      const b = a + 1;
      const c = (i + 1) * (rows + 1) + j;
      const d = c + 1;
      index.push(a, b, c, b, d, c);
    }
  }
  const raw = new THREE.BufferGeometry();
  raw.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  raw.setIndex(index);
  const welded = mergeVertices(raw, 1e-5);
  raw.dispose();
  welded.computeVertexNormals();
  return welded;
}

// A surface of revolution from (r, y) points listed top to bottom.
export function revolve(points: [number, number][], segments: number, smoothTo = 0) {
  let pts = points;
  if (smoothTo > 0) {
    const curve = new THREE.SplineCurve(points.map(([r, y]) => new THREE.Vector2(r, y)));
    pts = curve.getPoints(smoothTo).map((p) => [Math.max(0, p.x), p.y] as [number, number]);
    pts[0] = points[0];
    pts[pts.length - 1] = points[points.length - 1];
  }
  return grid(segments, pts.length - 1, (i, j, out) => {
    const phi = -Math.PI + (i / segments) * Math.PI * 2;
    const [r, y] = pts[j];
    out.set(Math.sin(phi) * r, y, Math.cos(phi) * r);
  });
}

export function headGeometry(head: Head) {
  const cols = 72;
  const rows = 48;
  return grid(cols, rows, (i, j, out) => {
    const phi = -Math.PI + (i / cols) * Math.PI * 2;
    const [r, y] = profile(head, (j / rows) * Math.PI);
    out.set(Math.sin(phi) * r * head.sx, y, Math.cos(phi) * r * head.sz);
  });
}
