"use client";

import { useEffect, useImperativeHandle, useMemo, useRef } from "react";
import type * as THREE from "three";
import type { Look } from "../look";
import { FaceRig, faceLayout, facePatchGeometry, shade } from "./face";
import { beardGeometry, hairGeometry } from "./hair";
import { CHIN_Y, headGeometry, makeHead } from "./head";
import { earSpots, glassesGeometry, mat, noseBlobs, shared } from "./parts";

// The character model: a big friendly head on a slim, simple body. It only
// draws; whoever owns the Rig animates it (walking, waving, expressions).

export type Rig = {
  readonly body: THREE.Group | null;
  readonly head: THREE.Group | null;
  readonly legL: THREE.Group | null;
  readonly legR: THREE.Group | null;
  readonly armL: THREE.Group | null;
  readonly armR: THREE.Group | null;
  readonly face: FaceRig | null;
};

// What a driver sees before the model has mounted.
export const NO_RIG: Rig = { body: null, head: null, legL: null, legR: null, armL: null, armR: null, face: null };

const SHOE = "#2c2c35";
const SOLE = "#f1f1f4";

// Shoulders sit this far out at build 1 (the torso lathe's widest radius).
const SHOULDER = 0.175;
const HIP_Y = 0.45;
const SHOULDER_Y = 0.805;

export function bodyScale(look: Look) {
  return 0.92 + 0.16 * look.body.height;
}

const HAIR_LIFT: Record<Look["hair"]["style"], number> = {
  bald: 0,
  buzz: 0.008,
  short: 0.05,
  "side-part": 0.055,
  swoop: 0.06,
  quiff: 0.1,
  "curly-short": 0.07,
  afro: 0.14,
  bob: 0.05,
  shoulder: 0.05,
  long: 0.04,
  ponytail: 0.03,
  bun: 0.05,
  braids: 0.03,
};

// Height of the top of the head (hair included) above the feet, in world
// units, for placing labels and markers.
export function headTop(look: Look) {
  const head = makeHead(look.face);
  return (CHIN_Y + 2 * head.H + (HAIR_LIFT[look.hair.style] ?? 0.04)) * bodyScale(look);
}

export function Avatar({
  look,
  shirt,
  opacity = 1,
  ref,
}: {
  look: Look;
  shirt?: string;
  opacity?: number;
  ref?: React.Ref<Rig>;
}) {
  const { shape, width, skin } = look.face;
  const head = useMemo(() => makeHead({ shape, width }), [shape, width]);
  const headGeo = useMemo(() => headGeometry(head), [head]);
  const patchGeo = useMemo(() => facePatchGeometry(head), [head]);

  const { eyes, brows, nose, mouth } = look;
  const layout = useMemo(
    () => faceLayout(look, head),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [head, eyes.style, eyes.size, eyes.spacing, eyes.height, brows.height, nose.size, mouth.size],
  );

  const hair = useMemo(() => hairGeometry(head, look.hair.style), [head, look.hair.style]);
  const beard = useMemo(() => beardGeometry(head, look.facialHair.beard, layout), [head, look.facialHair.beard, layout]);
  const glasses = useMemo(
    () => glassesGeometry(head, look.glasses.style, eyes.style, layout),
    [head, look.glasses.style, eyes.style, layout],
  );
  const noses = useMemo(() => noseBlobs(head, nose.style, layout), [head, nose.style, layout]);
  const ears = useMemo(() => earSpots(head, layout), [head, layout]);

  useEffect(() => () => headGeo.dispose(), [headGeo]);
  useEffect(() => () => patchGeo.dispose(), [patchGeo]);
  useEffect(() => () => hair.geometry?.dispose(), [hair]);
  useEffect(() => () => beard?.dispose(), [beard]);
  useEffect(() => () => glasses?.dispose(), [glasses]);

  const face = useMemo(() => new FaceRig(), []);
  useEffect(() => () => face.dispose(), [face]);

  const body = useRef<THREE.Group>(null);
  const headGroup = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  useImperativeHandle(
    ref,
    () => ({
      get body() {
        return body.current;
      },
      get head() {
        return headGroup.current;
      },
      get legL() {
        return legL.current;
      },
      get legR() {
        return legR.current;
      },
      get armL() {
        return armL.current;
      },
      get armR() {
        return armR.current;
      },
      face,
    }),
    [face],
  );
  useEffect(() => face.setLook(look, layout, head), [face, look, layout, head]);
  useEffect(() => face.setOpacity(opacity), [face, opacity]);

  const shirtColor = shirt ?? look.body.shirt;
  const m = useMemo(
    () => ({
      skin: mat(skin, opacity),
      hair: mat(look.hair.color, opacity, { rough: 0.5, double: true }),
      shirt: mat(shirtColor, opacity, { rough: 0.7 }),
      trim: mat(shade(shirtColor, -0.14), opacity, { rough: 0.7 }),
      pants: mat(look.body.pants, opacity, { rough: 0.7 }),
      shoe: mat(SHOE, opacity, { rough: 0.5 }),
      sole: mat(SOLE, opacity, { rough: 0.6 }),
      glasses: mat(look.glasses.color, opacity, { rough: 0.32, metal: 0.1 }),
    }),
    [skin, look.hair.color, shirtColor, look.body.pants, look.glasses.color, opacity],
  );

  const build = look.body.build;
  const bx = 0.85 + 0.35 * build;
  const bz = 0.72 * (0.92 + 0.16 * build);
  const limb = 0.9 + 0.22 * build;
  const shoulderX = SHOULDER * bx + 0.008;
  const hipX = 0.066 * (0.92 + 0.16 * build);
  const S = shared;

  return (
    <group scale={bodyScale(look)}>
      <group ref={body}>
        {/* Legs, pivoting at the hip, with rounded sneakers. */}
        {([-1, 1] as const).map((side) => (
          <group
            key={side}
            ref={side < 0 ? legL : legR}
            position={[side * hipX, HIP_Y, 0]}
          >
            <mesh geometry={S.leg()} material={m.pants} scale={[limb, 1, limb]} />
            <mesh geometry={S.sphere()} material={m.shoe} position={[0, -HIP_Y + 0.047, 0.024]} scale={[0.058, 0.047, 0.094]} />
            <mesh geometry={S.sphere()} material={m.sole} position={[0, -HIP_Y + 0.016, 0.026]} scale={[0.062, 0.016, 0.099]} />
          </group>
        ))}

        {/* Slim, slightly tapered torso with a collar and hem band. */}
        <group scale={[bx, 1, bz]}>
          <mesh geometry={S.torso()} material={m.shirt} />
          <mesh geometry={S.hem()} material={m.trim} position={[0, 0.488, 0]} />
          <mesh geometry={S.hips()} material={m.pants} scale={[0.98, 1, 1.08]} />
        </group>
        <mesh geometry={S.neck()} material={m.skin} position={[0, 0.915, 0]} />
        <mesh geometry={S.collar()} material={m.trim} position={[0, 0.876, 0]} scale={[1, 1, 0.92]} />

        {/* Slender arms with ball hands, pivoting at the shoulder. */}
        {([-1, 1] as const).map((side) => (
          <group
            key={side}
            ref={side < 0 ? armL : armR}
            position={[side * shoulderX, SHOULDER_Y, 0]}
          >
            <mesh geometry={S.sleeve()} material={m.shirt} scale={[limb, 1, limb]} />
            <mesh geometry={S.arm()} material={m.skin} position={[0, -0.2, 0]} scale={[limb, 1, limb]} />
            <mesh geometry={S.sphere()} material={m.skin} position={[0, -0.36, 0.005]} scale={0.042} />
          </group>
        ))}

        {/* Head. */}
        <group ref={headGroup} position={[0, CHIN_Y + head.H, 0]}>
          <mesh geometry={headGeo} material={m.skin} />
          {hair.ears
            ? ears.map((ear, i) => (
                <mesh
                  key={i}
                  geometry={S.sphere()}
                  material={m.skin}
                  position={ear.position}
                  rotation={ear.rotation}
                  scale={[0.022, 0.045, 0.036]}
                />
              ))
            : null}
          {noses.map((blob, i) => (
            <mesh key={i} geometry={S.sphere()} material={m.skin} position={blob.position} scale={blob.scale} />
          ))}
          <mesh geometry={patchGeo} material={face.material} renderOrder={2} />
          {hair.geometry ? (
            <mesh geometry={hair.geometry} material={m.hair} scale={[look.hair.flip ? -1 : 1, 1, 1]} />
          ) : null}
          {beard ? <mesh geometry={beard} material={m.hair} /> : null}
          {glasses ? <mesh geometry={glasses} material={m.glasses} /> : null}
        </group>
      </group>
    </group>
  );
}

