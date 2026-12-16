"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  CircleGeometry,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
} from "three";

import type { TrackAnimal } from "../data/signs";
import { hash01 } from "../world/hash01";
import {
  GALL_RADIUS,
  signIsOut,
  visiblePrints,
  type Print,
  type SignInstance,
} from "../world/sign-scatter";
import { groundDrop } from "../world/terrain";
import type { Weather } from "../world/weather";

/**
 * The winter signs, drawn.
 *
 * Small, plain shapes at the bee's scale rather than at ours: a gall a little
 * bigger than the bee on a stalk ten times its height, a pellet the length of
 * four bees, prints you could stand in. The owl is up in its tree only while it
 * is calling, which is the only time anybody would know it was there.
 */
export function SignMarks({
  fine,
  month,
  owlCalling,
  signs,
  weather,
}: {
  /** Whether the fine ground is drawn, which stands a little proud of the real one. */
  fine: boolean;
  month: number;
  owlCalling: boolean;
  signs: SignInstance[];
  weather: Weather;
}) {
  const out = signs.filter((instance) => signIsOut(instance, month, weather));

  return (
    <group>
      {out.map((instance) => {
        const [x, y, z] = instance.position;

        switch (instance.sign.id) {
          case "gall":
            return (
              <mesh
                key={instance.key}
                position={[x, y, z]}
                rotation={[0, instance.rotation, 0]}
                scale={[1, 1.25, 1]}
              >
                <sphereGeometry args={[GALL_RADIUS, 14, 10]} />
                <meshStandardMaterial color="#8a6a45" roughness={1} />
              </mesh>
            );
          case "queen":
            return <QueenSpot instance={instance} key={instance.key} />;
          case "pellet":
            return (
              <group key={instance.key}>
                <mesh
                  position={[x, y - 0.1, z]}
                  rotation={[0, instance.rotation, Math.PI / 2]}
                >
                  <capsuleGeometry args={[0.75, 2.4, 4, 10]} />
                  <meshStandardMaterial color="#6e655a" roughness={1} />
                </mesh>
                {owlCalling && instance.owl ? (
                  <Owl at={instance.owl} facing={instance.rotation + Math.PI} />
                ) : null}
              </group>
            );
          default:
            return instance.prints && instance.animal ? (
              <Prints
                animal={instance.animal}
                fine={fine}
                key={instance.key}
                prints={visiblePrints(instance, weather)}
              />
            ) : null;
        }
      })}
    </group>
  );
}

/** A hollow in the ground with dead leaves over it. She is underneath. */
function QueenSpot({ instance }: { instance: SignInstance }) {
  const [x, y, z] = instance.position;
  const leaves = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) => ({
        angle: hash01(instance.key, index) * Math.PI * 2,
        reach: 0.3 + hash01(instance.key, index + 20) * 1.2,
        turn: hash01(instance.key, index + 40) * Math.PI,
        color: ["#7a5230", "#8f6a3c", "#5e4128"][index % 3],
      })),
    [instance.key],
  );

  return (
    <group position={[x, y - 0.35, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[1.7, 16]} />
        <meshStandardMaterial color="#2e2218" roughness={1} />
      </mesh>
      {leaves.map((leaf, index) => (
        <mesh
          key={index}
          position={[Math.cos(leaf.angle) * leaf.reach, 0.06 + index * 0.015, Math.sin(leaf.angle) * leaf.reach]}
          rotation={[-Math.PI / 2, 0, leaf.turn]}
          scale={[1, 0.55, 1]}
        >
          <circleGeometry args={[0.75, 8]} />
          <meshStandardMaterial color={leaf.color} roughness={1} side={2} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * A great horned owl on a limb: a dark upright body, a round head, the two
 * feather tufts it is named for, and the eyes, which are what you would see.
 */
function Owl({ at, facing }: { at: [number, number, number]; facing: number }) {
  const head = useRef<Object3D>(null);

  useFrame(({ clock }) => {
    if (head.current) {
      // An owl turns its head and keeps its body still.
      head.current.rotation.y = Math.sin(clock.elapsedTime * 0.35) * 0.9;
    }
  });

  return (
    <group position={at} rotation={[0, facing, 0]} scale={1.4}>
      <mesh position={[0, 1.6, 0]}>
        <capsuleGeometry args={[1.1, 1.8, 4, 10]} />
        <meshStandardMaterial color="#5a4a3a" roughness={1} />
      </mesh>
      <group position={[0, 3.6, 0]} ref={head}>
        <mesh>
          <sphereGeometry args={[1.05, 14, 12]} />
          <meshStandardMaterial color="#62513f" roughness={1} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={`tuft${side}`} position={[side * 0.55, 1.05, 0]} rotation={[0, 0, -side * 0.35]}>
            <coneGeometry args={[0.28, 0.9, 6]} />
            <meshStandardMaterial color="#4b3d2f" roughness={1} />
          </mesh>
        ))}
        {[-1, 1].map((side) => (
          <mesh key={`eye${side}`} position={[side * 0.4, 0.15, 0.9]}>
            <sphereGeometry args={[0.24, 10, 8]} />
            <meshBasicMaterial color="#f2c230" />
          </mesh>
        ))}
      </group>
    </group>
  );
}

type Part = { dx: number; dz: number; sx: number; sz: number };

/**
 * One step's marks, in the animal's own frame: +x is the way it was going.
 *
 * Drawn from what was sourced and nothing finer. A cloven hoof is two halves.
 * A fox's print is a pad with its toes, about six centimetres. A cottontail has
 * large hind feet on hind legs longer than its front ones.
 */
function partsFor(animal: TrackAnimal): Part[] {
  switch (animal) {
    case "deer":
      return [
        { dx: 0, dz: -0.42, sx: 1.6, sz: 0.62 },
        { dx: 0, dz: 0.42, sx: 1.6, sz: 0.62 },
      ];
    case "fox":
      return [
        { dx: -0.3, dz: 0, sx: 0.85, sz: 0.95 },
        { dx: 0.75, dz: -0.55, sx: 0.32, sz: 0.3 },
        { dx: 0.95, dz: -0.18, sx: 0.32, sz: 0.3 },
        { dx: 0.95, dz: 0.18, sx: 0.32, sz: 0.3 },
        { dx: 0.75, dz: 0.55, sx: 0.32, sz: 0.3 },
      ];
    default:
      return [
        // The long hind feet, side by side, then the small front ones.
        { dx: 0.9, dz: -0.75, sx: 1.9, sz: 0.5 },
        { dx: 0.9, dz: 0.75, sx: 1.9, sz: 0.5 },
        { dx: -1.6, dz: -0.2, sx: 0.55, sz: 0.45 },
        { dx: -2.6, dz: 0.2, sx: 0.55, sz: 0.45 },
      ];
  }
}

const MAX_PRINT_PARTS = 26 * 5;

function Prints({
  animal,
  fine,
  prints,
}: {
  animal: TrackAnimal;
  fine: boolean;
  prints: Print[];
}) {
  const mesh = useRef<InstancedMesh>(null);
  const geometry = useMemo(() => {
    const circle = new CircleGeometry(1, 12);

    circle.rotateX(-Math.PI / 2);

    return circle;
  }, []);
  const material = useMemo(
    () =>
      new MeshBasicMaterial({
        color: "#8797b0",
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    [],
  );

  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useEffect(() => {
    const instanced = mesh.current;

    if (!instanced) {
      return;
    }

    const dummy = new Object3D();
    const parts = partsFor(animal);
    let index = 0;

    for (const print of prints) {
      const cos = Math.cos(print.angle);
      const sin = Math.sin(print.angle);
      // Left foot, right foot: a walk is two lines, not one. Not for the
      // cottontail, whose step is all four feet at once.
      const offset = animal === "rabbit" ? 0 : print.side * 0.9;
      const rise = fine ? Math.max(0, groundDrop(print.x, print.z, "high")) : 0;

      for (const part of parts) {
        if (index >= MAX_PRINT_PARTS) {
          break;
        }

        const lx = part.dx;
        const lz = part.dz + offset;

        dummy.position.set(
          print.x + lx * cos - lz * sin,
          print.y + rise,
          print.z + lx * sin + lz * cos,
        );
        dummy.rotation.set(0, -print.angle, 0);
        dummy.scale.set(part.sx, 1, part.sz);
        dummy.updateMatrix();
        instanced.setMatrixAt(index, dummy.matrix);
        index += 1;
      }
    }

    instanced.count = index;
    instanced.instanceMatrix.needsUpdate = true;
  }, [animal, fine, prints]);

  return (
    <instancedMesh
      args={[geometry, material, MAX_PRINT_PARTS]}
      frustumCulled={false}
      ref={mesh}
    />
  );
}
