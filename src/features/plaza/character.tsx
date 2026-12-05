"use client";

import { type ThreeEvent, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { type Look, lookFor, seeded } from "./look";

// A plaza character: big round head, bean body, stubby limbs. Built from
// primitives so any person in the graph gets one instantly. Idles, wanders
// near their spot, turns to face you when you walk up, and talks with the
// practice room's voice level.

export type Presence = { level: number; mood: "neutral" | "happy" | "skeptical" | "thinking" };

const INK = "#24242c";
// Held this high off the floor while you carry someone.
const HOLD = 0.85;

function Mat({ color, ...rest }: { color: string } & Partial<THREE.MeshStandardMaterialParameters>) {
  return <meshStandardMaterial color={color} roughness={0.62} metalness={0} {...rest} />;
}

function Hair({ look }: { look: Look }) {
  const color = look.hair;
  const r = 0.405;
  // The back-and-sides piece leaves the face open: no sphere around the front.
  const back = (theta: number) => (
    <mesh>
      <sphereGeometry args={[r + 0.01, 32, 20, Math.PI / 2 + 1.0, Math.PI * 2 - 2.0, 0, theta]} />
      <Mat color={color} side={THREE.DoubleSide} />
    </mesh>
  );
  const cap = (theta = Math.PI * 0.4, lift = 0) => (
    <mesh position={[0, lift, -0.012]} rotation={[-0.18, 0, 0]}>
      <sphereGeometry args={[r, 32, 16, 0, Math.PI * 2, 0, theta]} />
      <Mat color={color} side={THREE.DoubleSide} />
    </mesh>
  );
  switch (look.style) {
    case "short":
      return cap();
    case "buzz":
      return cap(Math.PI * 0.33);
    case "swoop":
      return (
        <group>
          {cap(Math.PI * 0.38)}
          <mesh position={[0.12, 0.2, 0.26]} rotation={[0.5, 0.4, -0.6]} scale={[0.22, 0.09, 0.14]}>
            <sphereGeometry args={[1, 20, 14]} />
            <Mat color={color} />
          </mesh>
        </group>
      );
    case "spiky":
      return (
        <group>
          {cap(Math.PI * 0.36)}
          {Array.from({ length: 8 }, (_, i) => {
            const a = (i / 8) * Math.PI * 2;
            return (
              <mesh
                key={i}
                position={[Math.cos(a) * 0.2, 0.33, Math.sin(a) * 0.2 - 0.03]}
                rotation={[Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6]}
              >
                <coneGeometry args={[0.08, 0.2, 10]} />
                <Mat color={color} />
              </mesh>
            );
          })}
        </group>
      );
    case "curly":
      return (
        <group>
          {cap(Math.PI * 0.38)}
          {Array.from({ length: 10 }, (_, i) => {
            const a = (i / 10) * Math.PI * 2;
            return (
              <mesh key={i} position={[Math.cos(a) * 0.27, 0.27, Math.sin(a) * 0.27 - 0.04]}>
                <sphereGeometry args={[0.12, 14, 10]} />
                <Mat color={color} />
              </mesh>
            );
          })}
        </group>
      );
    case "bob":
      return (
        <group>
          {back(Math.PI * 0.62)}
          {cap(Math.PI * 0.36)}
        </group>
      );
    case "long":
      return (
        <group>
          {back(Math.PI * 0.66)}
          {cap(Math.PI * 0.4)}
          <mesh position={[0, -0.32, -0.2]} scale={[1, 1, 0.45]}>
            <capsuleGeometry args={[0.3, 0.3, 6, 16]} />
            <Mat color={color} />
          </mesh>
        </group>
      );
    case "bun":
      return (
        <group>
          {cap()}
          <mesh position={[0, 0.4, -0.12]}>
            <sphereGeometry args={[0.15, 18, 14]} />
            <Mat color={color} />
          </mesh>
        </group>
      );
  }
}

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
}) {
  const look = useMemo(() => lookFor(id), [id]);
  const shirt = isOwner ? "#6355ff" : look.shirt;
  const random = useMemo(() => seeded(id), [id]);

  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const eyes = useRef<THREE.Group>(null);
  const mouthOpen = useRef<THREE.Mesh>(null);
  const smile = useRef<THREE.Mesh>(null);
  const browL = useRef<THREE.Mesh>(null);
  const browR = useRef<THREE.Mesh>(null);
  const marker = useRef<THREE.Mesh>(null);

  const walk = useRef({
    goal: new THREE.Vector3(home[0], 0, home[1]),
    wait: random() * 3,
    stride: 0,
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
    const t = state.clock.elapsedTime + look.phase * 10;
    const w = walk.current;
    const pos = group.position;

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
      w.sway += ((pos.x - before) / Math.max(dt, 0.001) * -0.08 - w.sway) * Math.min(1, dt * 6);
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
    if (distance > 0.03 && !w.held && w.lift === 0) {
      speed = Math.min(0.75, distance * 2.5);
      pos.addScaledVector(toGoal.normalize(), speed * dt);
    }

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

    // Legs and arms swing with the walk.
    w.stride += dt * speed * 14;
    const swing = Math.sin(w.stride) * Math.min(1, speed * 2) * 0.7;
    const kick = w.held ? Math.sin(t * 16) * 0.55 : 0;
    if (legL.current) legL.current.rotation.x = swing + kick;
    if (legR.current) legR.current.rotation.x = -swing - kick;
    if (armL.current) {
      armL.current.rotation.x = -swing * 0.8;
      const raise = w.held ? -2.5 + Math.sin(t * 9) * 0.2 : -0.12;
      armL.current.rotation.z += (raise - armL.current.rotation.z) * Math.min(1, dt * 10);
    }
    if (armR.current) {
      if (w.held) {
        armR.current.rotation.x = 0;
        armR.current.rotation.z += (2.5 - Math.sin(t * 9) * 0.2 - armR.current.rotation.z) * Math.min(1, dt * 10);
      } else if (w.wave > 0) {
        w.wave -= dt;
        armR.current.rotation.x = 0;
        armR.current.rotation.z = 2.5 + Math.sin(t * 14) * 0.35;
      } else {
        armR.current.rotation.x = swing * 0.8;
        armR.current.rotation.z += (0.12 - armR.current.rotation.z) * Math.min(1, dt * 8);
      }
    }

    // Bob, hop on hover, talk.
    const level = talking ? presence.current?.level ?? 0 : w.held ? 0.45 : 0;
    if (w.hop > 0) w.hop = Math.max(0, w.hop - dt * 3);
    w.squash = Math.max(0, w.squash - dt * 1.6);
    if (body.current) {
      body.current.scale.set(1 + w.squash * 0.6, 1 - w.squash, 1 + w.squash * 0.6);
      body.current.position.y =
        Math.abs(Math.sin(w.stride)) * 0.04 * Math.min(1, speed * 2) +
        Math.sin(t * 2) * 0.008 +
        Math.sin(w.hop * Math.PI) * 0.18;
    }
    if (head.current) {
      w.look += dt;
      const glance = focused ? 0 : Math.sin(w.look * 0.6 + look.phase * 6) * 0.35;
      head.current.rotation.y += (glance - head.current.rotation.y) * Math.min(1, dt * 3);
      const mood = talking ? presence.current?.mood ?? "neutral" : w.held ? "skeptical" : "neutral";
      const tilt = mood === "thinking" ? 0.18 : mood === "skeptical" ? -0.08 : 0;
      head.current.rotation.z += (tilt - head.current.rotation.z) * Math.min(1, dt * 4);
      head.current.rotation.x = level * 0.12 * Math.sin(t * 9);

      if (browR.current && browL.current) {
        const raise = mood === "skeptical" ? 0.045 : mood === "happy" ? 0.02 : 0;
        browR.current.position.y += (0.135 + raise - browR.current.position.y) * Math.min(1, dt * 8);
        browR.current.rotation.z = mood === "skeptical" ? -0.25 : 0;
        browL.current.rotation.z = mood === "thinking" ? 0.25 : 0;
      }
      if (smile.current) {
        smile.current.visible = level < 0.06;
        const s = mood === "happy" ? 1.35 : mood === "skeptical" ? 0.6 : 1;
        smile.current.scale.setScalar(s);
      }
      if (mouthOpen.current) {
        mouthOpen.current.visible = level >= 0.06;
        mouthOpen.current.scale.set(0.065, 0.015 + level * 0.06, 0.03);
      }
    }

    // Blink every few seconds; squint when happy.
    w.blink -= dt;
    if (eyes.current) {
      const happy = talking && presence.current?.mood === "happy";
      let scaleY = happy ? 0.45 : 1;
      if (w.blink < 0) {
        scaleY = 0.1;
        if (w.blink < -0.12) w.blink = 2.5 + random() * 3;
      }
      eyes.current.scale.y = scaleY;
    }

    if (marker.current) {
      marker.current.rotation.y += dt * 1.6;
      marker.current.position.y = 1.85 + Math.sin(t * 2.4) * 0.05;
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

  const scale = look.height;
  const opacity = dimmed ? 0.35 : 1;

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
          <ringGeometry args={[0.36, 0.46, 40]} />
          <meshBasicMaterial color="#6355ff" transparent opacity={0.85} />
        </mesh>
      ) : null}
      {isTarget ? (
        <mesh ref={marker} position={[0, 1.85, 0]}>
          <octahedronGeometry args={[0.11]} />
          <meshStandardMaterial color="#f2b632" emissive="#f2b632" emissiveIntensity={0.35} />
        </mesh>
      ) : null}

      <group scale={scale}>
        <group ref={body}>
          {/* Legs, pivoting at the hip. */}
          {[
            [legL, -0.1],
            [legR, 0.1],
          ].map(([ref, x]) => (
            <group key={x as number} ref={ref as React.RefObject<THREE.Group>} position={[x as number, 0.36, 0]}>
              <mesh position={[0, -0.15, 0]}>
                <capsuleGeometry args={[0.07, 0.18, 4, 12]} />
                <Mat color={look.pants} transparent opacity={opacity} />
              </mesh>
              <mesh position={[0, -0.31, 0.04]} scale={[1, 0.6, 1.45]}>
                <sphereGeometry args={[0.09, 16, 12]} />
                <Mat color={INK} transparent opacity={opacity} />
              </mesh>
            </group>
          ))}

          {/* Bean body. */}
          <mesh position={[0, 0.56, 0]} scale={[1, 1, 0.82]}>
            <capsuleGeometry args={[0.21, 0.2, 8, 20]} />
            <Mat color={shirt} transparent opacity={opacity} />
          </mesh>

          {/* Arms, pivoting at the shoulder. */}
          {[
            [armL, -0.25, -0.12],
            [armR, 0.25, 0.12],
          ].map(([ref, x, z]) => (
            <group
              key={x as number}
              ref={ref as React.RefObject<THREE.Group>}
              position={[x as number, 0.7, 0]}
              rotation={[0, 0, z as number]}
            >
              <mesh position={[0, -0.13, 0]}>
                <capsuleGeometry args={[0.055, 0.17, 4, 10]} />
                <Mat color={shirt} transparent opacity={opacity} />
              </mesh>
              <mesh position={[0, -0.27, 0]}>
                <sphereGeometry args={[0.062, 14, 10]} />
                <Mat color={look.skin} transparent opacity={opacity} />
              </mesh>
            </group>
          ))}

          {/* Head. */}
          <group ref={head} position={[0, 1.07, 0]}>
            <mesh scale={[look.headWidth, 0.96, 0.93]}>
              <sphereGeometry args={[0.38, 36, 28]} />
              <Mat color={look.skin} transparent opacity={opacity} />
            </mesh>
            {[-1, 1].map((side) => (
              <mesh key={side} position={[side * 0.37 * look.headWidth, -0.02, 0]} scale={[0.6, 1, 1]}>
                <sphereGeometry args={[0.075, 14, 10]} />
                <Mat color={look.skin} transparent opacity={opacity} />
              </mesh>
            ))}
            <Hair look={look} />

            <group ref={eyes} position={[0, 0.02, 0.335]}>
              {[-0.125, 0.125].map((x) => (
                <group key={x} position={[x, 0, 0]}>
                  <mesh scale={[0.8, 1.2, 0.45]}>
                    <sphereGeometry args={[0.045, 16, 12]} />
                    <meshStandardMaterial color={INK} roughness={0.2} />
                  </mesh>
                  <mesh position={[0.013, 0.022, 0.018]}>
                    <sphereGeometry args={[0.012, 8, 6]} />
                    <meshBasicMaterial color="#ffffff" />
                  </mesh>
                </group>
              ))}
            </group>

            <mesh ref={browL} position={[-0.125, 0.135, 0.335]} rotation={[-0.3, 0, 0]}>
              <boxGeometry args={[look.brows === "thick" ? 0.12 : 0.1, look.brows === "thick" ? 0.03 : 0.02, 0.02]} />
              <Mat color={look.hair} />
            </mesh>
            <mesh ref={browR} position={[0.125, 0.135, 0.335]} rotation={[-0.3, 0, 0]}>
              <boxGeometry args={[look.brows === "thick" ? 0.12 : 0.1, look.brows === "thick" ? 0.03 : 0.02, 0.02]} />
              <Mat color={look.hair} />
            </mesh>

            <mesh position={[0, -0.05, 0.36]}>
              <sphereGeometry args={[0.035, 12, 10]} />
              <Mat color={look.skin} />
            </mesh>
            {[-1, 1].map((side) => (
              <mesh key={side} position={[side * 0.2, -0.09, 0.3]} scale={[1, 0.6, 0.3]}>
                <sphereGeometry args={[0.055, 12, 8]} />
                <meshBasicMaterial color="#ff8a8a" transparent opacity={0.35} />
              </mesh>
            ))}

            <mesh ref={smile} position={[0, -0.13, 0.338]} rotation={[0, 0, Math.PI]}>
              <torusGeometry args={[0.055, 0.011, 8, 20, Math.PI]} />
              <meshStandardMaterial color="#5a2630" />
            </mesh>
            <mesh ref={mouthOpen} position={[0, -0.15, 0.33]} visible={false}>
              <sphereGeometry args={[1, 16, 12]} />
              <meshStandardMaterial color="#5a2630" />
            </mesh>

            {look.glasses ? (
              <group position={[0, 0.02, 0.36]}>
                {[-0.125, 0.125].map((x) => (
                  <mesh key={x} position={[x, 0, 0]}>
                    <torusGeometry args={[0.075, 0.011, 8, 24]} />
                    <meshStandardMaterial color={INK} />
                  </mesh>
                ))}
                <mesh>
                  <boxGeometry args={[0.06, 0.012, 0.012]} />
                  <meshStandardMaterial color={INK} />
                </mesh>
              </group>
            ) : null}
          </group>
        </group>
      </group>

    </group>
  );
}

