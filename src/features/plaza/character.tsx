"use client";

import { type ThreeEvent, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useLook } from "@/features/avatar/store";
import { Avatar, headTop, NO_RIG, type Rig } from "./character/avatar";
import type { Mood } from "./character/face";
import { type Look, phaseFor, seeded } from "./look";

// A plaza character: a big friendly head with a face built from parts, on a
// slim body (model in ./character/). Idles, wanders near their spot, turns to
// face you when you walk up, and talks with the practice room's voice level.

export type Presence = { level: number; mood: Mood };
export { bodyScale, headTop } from "./character/avatar";

// Held this high off the floor while you carry someone.
const HOLD = 0.85;
const OWNER = "#6355ff";

function setCursor(cursor: string) {
  document.body.style.cursor = cursor;
}

export function Character({
  id,
  home,
  live,
  presence,
  cameraAt,
  focused,
  talking,
  highlighted,
  isTarget,
  isOwner,
  dimmed,
  grabbable,
  onSelect,
  onHover,
  look: lookOverride,
}: {
  id: string;
  home: [number, number];
  live: Map<string, THREE.Vector3>;
  presence: React.RefObject<Presence>;
  cameraAt: React.RefObject<THREE.Vector3>;
  focused: boolean;
  talking: boolean;
  highlighted: boolean;
  isTarget: boolean;
  isOwner: boolean;
  dimmed: boolean;
  grabbable: boolean;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
  look?: Look;
}) {
  const savedLook = useLook(id);
  const look = lookOverride ?? savedLook;
  const phase = useMemo(() => phaseFor(id), [id]);
  const random = useMemo(() => seeded(id), [id]);
  const top = useMemo(() => headTop(look), [look]);

  const root = useRef<THREE.Group>(null);
  const rig = useRef<Rig>(null);
  const marker = useRef<THREE.Mesh>(null);

  const walk = useRef({
    goal: new THREE.Vector3(home[0], 0, home[1]),
    wait: random() * 3,
    stride: 0,
    // Eased walking speed and gait (0 standing, 1 full stride), so starting
    // and stopping roll in and out instead of snapping.
    speed: 0,
    gait: 0,
    blink: 2 + random() * 3,
    wave: 0,
    hop: 0,
    look: 0,
    // Their spot. Starts where the layout put them; dropping them moves it.
    homeX: home[0],
    homeZ: home[1],
    // Picking up: a press becomes a carry once the pointer moves a bit.
    pressed: null as { x: number; y: number } | null,
    held: false,
    dragX: home[0],
    dragZ: home[1],
    lift: 0,
    fall: 0,
    squash: 0,
    sway: 0,
  });
  const grabPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), -(HOLD + 1.05)), []);
  const grabPoint = useMemo(() => new THREE.Vector3(), []);

  // A new layout (another search) gives them a new spot.
  useEffect(() => {
    walk.current.homeX = home[0];
    walk.current.homeZ = home[1];
  }, [home]);

  const wasFocused = useRef(false);

  useFrame((state, rawDelta) => {
    const group = root.current;
    if (!group) return;
    const dt = Math.min(rawDelta, 0.05);
    const t = state.clock.elapsedTime + phase * 10;
    const w = walk.current;
    const pos = group.position;
    const { body, head, legL, legR, armL, armR, face } = rig.current ?? NO_RIG;

    if (focused && !wasFocused.current) w.wave = 1.4;
    wasFocused.current = focused;

    // Wander near home unless someone is talking to them or they're on the
    // route being shown (those stand still on their spot).
    const still = focused || highlighted || isOwner;
    let speed = 0;
    if (w.held) {
      // Carried: follow the pointer, legs kicking, arms up.
      const before = pos.x;
      pos.x += (w.dragX - pos.x) * Math.min(1, dt * 18);
      pos.z += (w.dragZ - pos.z) * Math.min(1, dt * 18);
      w.lift += (HOLD - w.lift) * Math.min(1, dt * 10);
      w.sway += (((pos.x - before) / Math.max(dt, 0.001)) * -0.08 - w.sway) * Math.min(1, dt * 6);
      w.goal.set(pos.x, 0, pos.z);
    } else if (w.lift > 0 || w.fall !== 0) {
      // Dropped: fall, and bounce once if it was a long way down.
      w.fall += 14 * dt;
      w.lift -= w.fall * dt;
      if (w.lift <= 0) {
        w.lift = 0;
        w.squash = Math.min(0.35, w.fall * 0.05);
        w.fall = w.fall > 3 ? -w.fall * 0.28 : 0;
      }
      w.goal.set(pos.x, 0, pos.z);
    } else if (still) {
      w.goal.set(w.homeX, 0, w.homeZ);
      if (focused) w.goal.copy(pos).setY(0);
    } else {
      w.wait -= dt;
      if (w.wait <= 0 && pos.distanceTo(w.goal) < 0.05) {
        const angle = random() * Math.PI * 2;
        const reach = 0.25 + random() * 0.55;
        w.goal.set(w.homeX + Math.cos(angle) * reach, 0, w.homeZ + Math.sin(angle) * reach);
        w.wait = 2 + random() * 4;
      }
    }
    pos.y = w.lift;
    w.sway *= w.held ? 1 : Math.max(0, 1 - dt * 5);
    group.rotation.z = THREE.MathUtils.clamp(w.sway, -0.5, 0.5);
    const toGoal = w.goal.clone().sub(pos).setY(0);
    const distance = toGoal.length();
    const walking = distance > 0.03 && !w.held && w.lift === 0;
    // Ease toward the target speed: a soft start, and a slow-down that
    // settles onto the spot rather than stopping dead.
    const want = walking ? Math.min(0.75, distance * 1.8 + 0.12) : 0;
    w.speed += (want - w.speed) * Math.min(1, dt * (want > w.speed ? 4 : 7));
    if (walking) pos.addScaledVector(toGoal.normalize(), Math.min(distance, w.speed * dt));
    speed = w.speed;

    // Face where they walk, or the camera when you're with them.
    let facing: number | null = null;
    if ((focused || w.held) && cameraAt.current) {
      const toCam = cameraAt.current.clone().sub(pos);
      facing = Math.atan2(toCam.x, toCam.z);
    } else if (speed > 0.05) {
      facing = Math.atan2(toGoal.x, toGoal.z);
    }
    if (facing !== null) {
      let diff = facing - group.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      group.rotation.y += diff * Math.min(1, dt * 6);
    }

    // Legs and arms swing with the walk. Longer legs than before, so a
    // slightly smaller swing reads as the same stride.
    w.gait += (Math.min(1, speed * 2.2) - w.gait) * Math.min(1, dt * 6);
    // Keep the step cycle turning while the gait fades so the legs finish
    // their swing instead of freezing mid-step.
    if (w.gait > 0.01) w.stride += dt * (4 + speed * 8);
    const swing = Math.sin(w.stride) * w.gait * 0.6;
    const kick = w.held ? Math.sin(t * 16) * 0.5 : 0;
    if (legL) legL.rotation.x = swing + kick;
    if (legR) legR.rotation.x = -swing - kick;
    if (armL) {
      armL.rotation.x = -swing * 0.8;
      const raise = w.held ? -2.5 + Math.sin(t * 9) * 0.2 : -0.1;
      armL.rotation.z += (raise - armL.rotation.z) * Math.min(1, dt * 10);
    }
    if (armR) {
      if (w.held) {
        armR.rotation.x = 0;
        armR.rotation.z += (2.5 - Math.sin(t * 9) * 0.2 - armR.rotation.z) * Math.min(1, dt * 10);
      } else if (w.wave > 0) {
        w.wave -= dt;
        armR.rotation.x = 0;
        armR.rotation.z = 2.5 + Math.sin(t * 14) * 0.35;
      } else {
        armR.rotation.x = swing * 0.8;
        armR.rotation.z += (0.1 - armR.rotation.z) * Math.min(1, dt * 8);
      }
    }

    // Bob, hop on hover, talk.
    const level = talking ? (presence.current?.level ?? 0) : w.held ? 0.45 : 0;
    const mood: Mood = talking ? (presence.current?.mood ?? "neutral") : w.held ? "skeptical" : "neutral";
    if (w.hop > 0) {
      w.hop = Math.max(0, w.hop - dt * 2.6);
      // Land with a squash.
      if (w.hop === 0) w.squash = Math.max(w.squash, 0.12);
    }
    w.squash = Math.max(0, w.squash - dt * 1.6);
    if (body) {
      // One bounce per step: a smooth hump (no hard cusp at the footfall),
      // stretched at the top of the step and squashed as the foot lands.
      const step = 0.5 - 0.5 * Math.cos(w.stride * 2);
      const bounce = step * 0.07 * w.gait;
      const stepSquash = (1 - step) * 0.045 * w.gait - step * 0.03 * w.gait;
      // Standing: a slow, springy breathe-bounce.
      const idle = (1 - w.gait) * (0.5 - 0.5 * Math.cos(t * 2.2));
      const hop = Math.sin(w.hop * Math.PI);
      const squash = w.squash + stepSquash + idle * 0.012 - hop * 0.06;
      body.scale.set(1 + squash * 0.6, 1 - squash, 1 + squash * 0.6);
      body.position.y = bounce + idle * 0.012 + hop * 0.2;
      // A little side-to-side waddle in time with the steps.
      body.rotation.z = Math.sin(w.stride) * 0.05 * w.gait;
    }
    if (head) {
      w.look += dt;
      const glance = focused ? 0 : Math.sin(w.look * 0.6 + phase * 6) * 0.35;
      head.rotation.y += (glance - head.rotation.y) * Math.min(1, dt * 3);
      const tilt = mood === "thinking" ? 0.16 : mood === "skeptical" ? -0.08 : 0;
      head.rotation.z += (tilt - head.rotation.z) * Math.min(1, dt * 4);
      head.rotation.x = level * 0.1 * Math.sin(t * 9);
    }

    // Blink every few seconds; the face also handles mood and the open mouth.
    w.blink -= dt;
    const blinking = w.blink < 0;
    if (w.blink < -0.12) w.blink = 2.5 + random() * 3;
    face?.tick(dt, { blink: blinking, mood, level });

    if (marker.current) {
      marker.current.rotation.y += dt * 1.6;
      marker.current.position.y = top + 0.32 + Math.sin(t * 2.4) * 0.05;
    }

    // Anyone standing right where the camera is when you walk up to someone
    // else steps out of the shot.
    if (cameraAt.current) {
      const dx = cameraAt.current.x - pos.x;
      const dz = cameraAt.current.z - pos.z;
      group.visible = focused || dx * dx + dz * dz > 1.4 * 1.4 || cameraAt.current.y > 4;
    }

    const shared = live.get(id);
    if (shared) shared.copy(pos);
    else live.set(id, pos.clone());
  });

  return (
    <group
      ref={root}
      position={[home[0], 0, home[1]]}
      onPointerOver={(event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation();
        onHover(id);
        if (!walk.current.held) walk.current.hop = 1;
        if (!walk.current.held) setCursor(grabbable ? "grab" : "pointer");
      }}
      onPointerOut={() => {
        onHover(null);
        if (!walk.current.held) setCursor("");
      }}
      // Selection happens on pointer up; this only stops the click falling
      // through to the floor, which would deselect them again.
      onClick={(event: ThreeEvent<MouseEvent>) => event.stopPropagation()}
      onPointerDown={(event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation();
        walk.current.pressed = { x: event.clientX, y: event.clientY };
        (event.target as unknown as Element).setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event: ThreeEvent<PointerEvent>) => {
        const w = walk.current;
        if (!w.pressed) return;
        event.stopPropagation();
        if (!w.held) {
          const moved = Math.hypot(event.clientX - w.pressed.x, event.clientY - w.pressed.y);
          if (!grabbable || moved < 6) return;
          w.held = true;
          w.fall = 0;
          setCursor("grabbing");
        }
        // The head follows the pointer: aim at the plane their head is in.
        if (event.ray.intersectPlane(grabPlane, grabPoint)) {
          w.dragX = grabPoint.x;
          w.dragZ = grabPoint.z;
        }
      }}
      onPointerUp={(event: ThreeEvent<PointerEvent>) => {
        const w = walk.current;
        event.stopPropagation();
        (event.target as unknown as Element).releasePointerCapture(event.pointerId);
        if (w.held) {
          // Wherever you put them down is their spot now.
          w.held = false;
          w.homeX = w.dragX;
          w.homeZ = w.dragZ;
          w.wait = 3;
          setCursor("grab");
        } else if (w.pressed) {
          onSelect(id);
        }
        w.pressed = null;
      }}
    >
      {highlighted ? (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
          <ringGeometry args={[0.36, 0.46, 48]} />
          <meshBasicMaterial color={OWNER} transparent opacity={0.85} />
        </mesh>
      ) : null}
      {isTarget ? (
        <mesh ref={marker} position={[0, top + 0.32, 0]}>
          <octahedronGeometry args={[0.11]} />
          <meshStandardMaterial color="#f2b632" emissive="#f2b632" emissiveIntensity={0.35} />
        </mesh>
      ) : null}

      <Avatar look={look} shirt={isOwner ? OWNER : undefined} opacity={dimmed ? 0.35 : 1} ref={rig} />
    </group>
  );
}

// The same model standing still at the origin (feet at y=0, facing +z) with
// a gentle idle: breathing, blinking, a little sway. For previews.
export function CharacterPreview({ look, mood = "neutral" }: { look: Look; mood?: Presence["mood"] }) {
  const rig = useRef<Rig>(null);
  const idle = useRef({ blink: 2, t: 0 });

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const s = idle.current;
    s.t += dt;
    const { body, head, armL, armR, face } = rig.current ?? NO_RIG;
    const breath = Math.sin(s.t * 1.7);
    if (body) {
      body.position.y = breath * 0.005;
      body.scale.set(1 + breath * 0.004, 1, 1 + breath * 0.004);
    }
    if (head) {
      head.rotation.y = Math.sin(s.t * 0.45) * 0.12;
      head.rotation.z = (mood === "thinking" ? 0.14 : 0) + Math.sin(s.t * 0.6) * 0.025;
    }
    if (armL) armL.rotation.z = -0.1 - breath * 0.015;
    if (armR) armR.rotation.z = 0.1 + breath * 0.015;
    s.blink -= dt;
    const blinking = s.blink < 0;
    if (s.blink < -0.12) s.blink = 2.2 + Math.random() * 3;
    face?.tick(dt, { blink: blinking, mood, level: 0 });
  });

  return (
    <group>
      <Avatar look={look} ref={rig} />
    </group>
  );
}
