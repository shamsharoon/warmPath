"use client";

import { ContactShadows } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Character, type Presence } from "./character";
import type { Spot } from "./layout";
import { getLook } from "@/features/avatar/store";

const STAGE = "#f8f8f9";

// Roughly how tall someone stands, top of the head, in world units. The
// look's height is a 0..1 slider; this tracks the character's scale closely
// enough for framing and name tags.
function standingHeight(id: string) {
  return 1.62 * (0.9 + 0.2 * getLook(id).body.height);
}

// The floor: soft square tiles with no edge anywhere. The tile contrast
// eases off with distance from the middle (and wherever tiles get smaller
// than a few pixels), and the colour settles on exactly the page's stage
// grey, so the ground dissolves into the background instead of ending in a
// rim or a horizon line. Drawn without tone mapping or colour conversion so
// that grey matches the canvas clear colour and the CSS around it.
const FLOOR_VERTEX = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FLOOR_FRAGMENT = /* glsl */ `
  uniform vec3 uStage;
  uniform vec3 uLight;
  uniform vec3 uDark;
  uniform float uTile;
  uniform float uFadeStart;
  uniform float uFadeEnd;
  varying vec3 vWorld;

  void main() {
    vec2 p = vWorld.xz / uTile + 0.5;
    vec2 w = max(fwidth(p), vec2(1e-4));
    // Box-filtered checker: soft, no shimmer at grazing angles.
    vec2 q = 2.0 * (abs(fract((p - 0.5 * w) * 0.5) - 0.5) - abs(fract((p + 0.5 * w) * 0.5) - 0.5)) / w;
    float check = 0.5 - 0.5 * q.x * q.y;
    // Softly rounded tile seams.
    vec2 f = abs(fract(p) - 0.5);
    float seam = smoothstep(0.5 - 1.5 * max(w.x, w.y), 0.5, max(f.x, f.y));
    vec3 tile = mix(uLight, uDark, check);
    tile = mix(tile, uDark, seam * 0.35);

    // Fade on a squircle (between a circle and a square), so the plaza
    // never reads as a disc, and fade the pattern where tiles get tiny.
    vec2 a = abs(vWorld.xz);
    float d = pow(pow(a.x, 3.0) + pow(a.y, 3.0), 1.0 / 3.0);
    float fade = smoothstep(uFadeStart, uFadeEnd, d);
    float tiny = smoothstep(0.25, 0.7, max(w.x, w.y));
    float k = max(fade, tiny);
    gl_FragColor = vec4(mix(tile, uStage, k * k * (3.0 - 2.0 * k)), 1.0);
  }
`;

// sRGB hex to the 0..1 values the shader writes straight to the screen.
function srgb(hex: string) {
  const value = parseInt(hex.slice(1), 16);
  return new THREE.Vector3(((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255);
}

function Floor({ radius, onMiss }: { radius: number; onMiss: () => void }) {
  const uniforms = useMemo(
    () => ({
      uStage: { value: srgb(STAGE) },
      uLight: { value: srgb("#ffffff") },
      uDark: { value: srgb("#ededf1") },
      uTile: { value: 1.25 },
      // Everyone stands on full tiles; past them the ground melts away.
      uFadeStart: { value: radius * 0.9 + 1.5 },
      uFadeEnd: { value: radius * 1.9 + 4 },
    }),
    [radius],
  );
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} onClick={onMiss}>
      <planeGeometry args={[240, 240]} />
      <shaderMaterial
        vertexShader={FLOOR_VERTEX}
        fragmentShader={FLOOR_FRAGMENT}
        uniforms={uniforms}
        toneMapped={false}
        fog={false}
      />
    </mesh>
  );
}

// Overview: high and back, the whole plaza in frame. Walking up: the camera
// glides to stand in front of the person, at eye level, framed a bit low so
// their speech bubble fits above. Talking: it steps back to a comfortable
// conversation distance and frames them whole, head about a third of the
// way down, so the bubble sits above and the mic below.
function CameraRig({
  radius,
  focusId,
  talking,
  live,
  cameraAt,
}: {
  radius: number;
  focusId: string | null;
  talking: boolean;
  live: Map<string, THREE.Vector3>;
  cameraAt: React.RefObject<THREE.Vector3>;
}) {
  const { camera, pointer } = useThree();
  const lookAt = useRef(new THREE.Vector3());
  const goalPos = useRef(new THREE.Vector3());
  const goalLook = useRef(new THREE.Vector3());
  const approach = useRef(new THREE.Vector3(0, 0, 1));
  const lastFocus = useRef<string | null>(null);
  const height = useRef(1.6);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const target = focusId ? live.get(focusId) : null;
    if (target) {
      if (lastFocus.current !== focusId) {
        // Approach from the plaza's middle side, so you "walk up" to them.
        const fromCenter = new THREE.Vector3(-target.x, 0, -target.z);
        approach.current = fromCenter.lengthSq() > 0.01 ? fromCenter.normalize() : new THREE.Vector3(0, 0, 1);
        lastFocus.current = focusId;
        height.current = standingHeight(focusId!);
      }
      if (talking) {
        const h = height.current;
        goalPos.current.copy(target).addScaledVector(approach.current, h * 2.8).setY(h * 0.8);
        goalLook.current.copy(target).setY(h * 0.67);
      } else {
        goalPos.current.copy(target).addScaledVector(approach.current, 3.5).setY(1.5);
        goalLook.current.copy(target).setY(1.02);
      }
    } else {
      lastFocus.current = null;
      const distance = Math.max(10.5, radius * 1.6);
      goalPos.current.set(pointer.x * 0.6, distance * 0.78, distance * 1.02);
      goalLook.current.set(0, 0, 0.6);
    }
    const ease = 1 - Math.exp(-dt * (focusId ? 2.6 : 2));
    camera.position.lerp(goalPos.current, ease);
    lookAt.current.lerp(goalLook.current, ease);
    camera.lookAt(lookAt.current);
    cameraAt.current.copy(camera.position);
  });
  return null;
}

// The route as a trail of dots on the floor between the people on it. It
// reads their live positions, so it follows anyone you pick up and move.
const TRAIL_MAX = 160;
const TRAIL_STEP = 0.3;
const TRAIL_GAP = 0.5;

function RouteTrail({
  people,
  live,
}: {
  people: string[];
  live: Map<string, THREE.Vector3>;
}) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  useFrame((state) => {
    const trail = mesh.current;
    if (!trail) return;
    let count = 0;
    const t = state.clock.elapsedTime;
    for (let i = 0; i + 1 < people.length; i += 1) {
      const a = live.get(people[i]);
      const b = live.get(people[i + 1]);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const length = Math.hypot(dx, dz);
      for (let d = TRAIL_GAP; d < length - TRAIL_GAP && count < TRAIL_MAX; d += TRAIL_STEP) {
        const k = d / length;
        // A gentle pulse runs along the trail toward the target.
        const pulse = 0.75 + 0.25 * Math.sin(d * 3 - t * 4);
        dummy.position.set(a.x + dx * k, 0.015, a.z + dz * k);
        dummy.scale.setScalar(pulse);
        dummy.updateMatrix();
        trail.setMatrixAt(count, dummy.matrix);
        count += 1;
      }
    }
    trail.count = count;
    trail.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, TRAIL_MAX]} frustumCulled={false}>
      <cylinderGeometry args={[0.07, 0.07, 0.01, 16]} />
      <meshBasicMaterial color="#6355ff" transparent opacity={0.75} />
    </instancedMesh>
  );
}

// Outside the component so the React compiler leaves the DOM writes alone.
function placeTag(element: HTMLElement, x: number, y: number, visible: boolean) {
  element.style.visibility = visible ? "" : "hidden";
  element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
}

// Name tags live in one HTML layer over the canvas. Each frame this projects
// every person's head into screen space and moves their tag there.
function LabelProjector({
  live,
  labels,
}: {
  live: Map<string, THREE.Vector3>;
  labels: React.RefObject<Map<string, HTMLSpanElement>>;
}) {
  const { camera, size } = useThree();
  const point = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    for (const [id, element] of labels.current) {
      const pos = live.get(id);
      if (!pos) continue;
      const lift = Number(element.dataset.lift ?? 1.6);
      point.copy(pos).setY(pos.y + lift).project(camera);
      placeTag(element, ((point.x + 1) / 2) * size.width, ((1 - point.y) / 2) * size.height, point.z <= 1);
    }
  });
  return null;
}

export default function PlazaScene({
  spots,
  radius,
  ownerId,
  routePeople,
  targetId,
  focusId,
  talking,
  presence,
  dimOthers,
  onSelect,
}: {
  spots: Spot[];
  radius: number;
  ownerId: string;
  routePeople: string[];
  targetId: string | null;
  focusId: string | null;
  talking: boolean;
  presence: React.RefObject<Presence>;
  dimOthers: boolean;
  onSelect: (id: string | null) => void;
}) {
  const live = useMemo(() => new Map<string, THREE.Vector3>(), []);
  const labels = useRef(new Map<string, HTMLSpanElement>());
  const [hovered, setHovered] = useState<string | null>(null);
  const cameraAt = useRef(new THREE.Vector3(0, 12, 12));

  return (
    <div className="relative size-full">
    <Canvas
      dpr={[1, 2]}
      camera={{ fov: 38, position: [0, 12, 12], near: 0.1, far: 100 }}
      onPointerMissed={() => onSelect(null)}
      style={{ touchAction: "none" }}
    >
      <color attach="background" args={[STAGE]} />
      <fog attach="fog" args={[STAGE, radius * 2.9, radius * 4.6]} />
      <hemisphereLight args={["#ffffff", "#d9d6e8", 1.6]} />
      <directionalLight position={[4, 9, 6]} intensity={1.5} />
      <directionalLight position={[-5, 4, -3]} intensity={0.35} color="#c9c3ff" />

      <Floor radius={radius} onMiss={() => onSelect(null)} />
      <ContactShadows position={[0, 0.005, 0]} scale={radius * 2 + 6} blur={2.2} far={2} opacity={0.35} resolution={512} />

      {routePeople.length > 1 && !talking ? <RouteTrail people={routePeople} live={live} /> : null}

      {spots.map((spot) => (
        // While you talk to someone, everyone else steps out of the shot.
        <group key={spot.id} visible={!talking || spot.id === focusId}>
        <Character
          id={spot.id}
          home={spot.home}
          live={live}
          presence={presence}
          cameraAt={cameraAt}
          focused={spot.id === focusId}
          talking={talking && spot.id === focusId}
          highlighted={routePeople.includes(spot.id)}
          isTarget={spot.id === targetId}
          isOwner={spot.id === ownerId}
          dimmed={dimOthers && spot.id !== focusId}
          grabbable={!talking}
          onSelect={onSelect}
          onHover={setHovered}
        />
        </group>
      ))}

      <CameraRig radius={radius} focusId={focusId} talking={talking} live={live} cameraAt={cameraAt} />
      <LabelProjector live={live} labels={labels} />
    </Canvas>
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {spots.map((spot) => {
          const onRoute = routePeople.includes(spot.id);
          const shown =
            !focusId && (hovered === spot.id || onRoute || spot.ring <= 1 || spot.id === targetId);
          return (
            <span
              key={spot.id}
              ref={(element) => {
                if (element) labels.current.set(spot.id, element);
                else labels.current.delete(spot.id);
              }}
              data-lift={standingHeight(spot.id) + (spot.id === targetId ? 0.4 : 0)}
              style={{ visibility: "hidden" }}
              className={`absolute top-0 left-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-medium shadow-sm transition-opacity duration-200 ${
                onRoute ? "bg-brand text-brand-foreground" : "bg-card text-foreground"
              } ${shown ? "opacity-100" : "opacity-0"}`}
            >
              {spot.id === ownerId ? "You" : spot.name}
            </span>
          );
        })}
      </div>
    </div>
  );
}
