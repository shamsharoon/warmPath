"use client";

import { ContactShadows } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Character, type Presence } from "./character";
import type { Spot } from "./layout";
import { lookFor } from "./look";

const STAGE = "#f8f8f9";

// The plaza floor: soft rings of tiles fanning out from the middle,
// fading into the page at the edge.
function useFloorTexture() {
  return useMemo(() => {
    const size = 1024;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    const c = size / 2;
    ctx.fillStyle = STAGE;
    ctx.fillRect(0, 0, size, size);
    const rings = 16;
    for (let ring = rings; ring >= 1; ring -= 1) {
      const outer = (ring / rings) * c;
      const inner = ((ring - 1) / rings) * c;
      const sectors = 10 + ring * 4;
      for (let s = 0; s < sectors; s += 1) {
        const a0 = (s / sectors) * Math.PI * 2;
        const a1 = ((s + 1) / sectors) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(c, c, outer, a0, a1);
        ctx.arc(c, c, inner, a1, a0, true);
        ctx.closePath();
        ctx.fillStyle = (s + ring) % 2 === 0 ? "#ffffff" : "#ececf1";
        ctx.fill();
      }
    }
    const fade = ctx.createRadialGradient(c, c, c * 0.45, c, c, c);
    fade.addColorStop(0, "rgba(248,248,249,0)");
    fade.addColorStop(1, "rgba(248,248,249,1)");
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, size, size);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  }, []);
}

function Floor({ radius, onMiss }: { radius: number; onMiss: () => void }) {
  const texture = useFloorTexture();
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} onClick={onMiss}>
      <circleGeometry args={[radius, 96]} />
      <meshBasicMaterial map={texture} />
    </mesh>
  );
}

// Overview: high and back, the whole plaza in frame. Walking up: the camera
// glides to stand in front of the person, at eye level, framed a bit low so
// their speech bubble fits above.
function CameraRig({
  radius,
  focusId,
  live,
  cameraAt,
}: {
  radius: number;
  focusId: string | null;
  live: Map<string, THREE.Vector3>;
  cameraAt: React.RefObject<THREE.Vector3>;
}) {
  const { camera, pointer } = useThree();
  const lookAt = useRef(new THREE.Vector3());
  const goalPos = useRef(new THREE.Vector3());
  const goalLook = useRef(new THREE.Vector3());
  const approach = useRef(new THREE.Vector3(0, 0, 1));
  const lastFocus = useRef<string | null>(null);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const target = focusId ? live.get(focusId) : null;
    if (target) {
      if (lastFocus.current !== focusId) {
        // Approach from the plaza's middle side, so you "walk up" to them.
        const fromCenter = new THREE.Vector3(-target.x, 0, -target.z);
        approach.current = fromCenter.lengthSq() > 0.01 ? fromCenter.normalize() : new THREE.Vector3(0, 0, 1);
        lastFocus.current = focusId;
      }
      goalPos.current.copy(target).addScaledVector(approach.current, 3.5).setY(1.5);
      goalLook.current.copy(target).setY(1.02);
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

      <Floor radius={radius + 6} onMiss={() => onSelect(null)} />
      <ContactShadows position={[0, 0.005, 0]} scale={radius * 2 + 6} blur={2.2} far={2} opacity={0.35} resolution={512} />

      {routePeople.length > 1 ? <RouteTrail people={routePeople} live={live} /> : null}

      {spots.map((spot) => (
        <Character
          key={spot.id}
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
      ))}

      <CameraRig radius={radius} focusId={focusId} live={live} cameraAt={cameraAt} />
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
              data-lift={1.62 * lookFor(spot.id).height + (spot.id === targetId ? 0.4 : 0)}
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
