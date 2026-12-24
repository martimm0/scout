"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { STARTER_POLLINATORS } from "../data/starter-pollinators";
import { partyPoses, usePartyStore } from "../state/party-store";
import type { Gesture } from "./pollinator-model";
import { PollinatorModel } from "./pollinator-model";
import { wind } from "../world/wind";

/**
 * The other bees in the park, nine at most: the player's model drawn nine more
 * times. Poses are read from a plain Map in the frame loop, not React state
 * (eighty updates a second). Movement is interpolated, a fraction of a second
 * behind; nothing is decided by where a bee is drawn, since the room referees
 * from the poses.
 */

const EASE = 6;

/** What a pose may carry. Anything else on the wire is no gesture at all. */
const GESTURES: Gesture[] = ["greet", "dance", "celebrate"];

export function OtherBees() {
  const others = usePartyStore((state) => state.others);

  return (
    <>
      {others.map((other) => (
        <RemoteBee key={other.sub} sub={other.sub} type={other.pollinator} />
      ))}
    </>
  );
}

function RemoteBee({ sub, type }: { sub: string; type: string }) {
  const group = useRef<THREE.Group>(null);
  // Their greet or dance, mirrored from the pose they send. Its clock runs
  // here: the wire says which gesture, and the sender ends it by sending none.
  const gestureRef = useRef<{ kind: Gesture; time: number }>({
    kind: "none",
    time: 0,
  });

  /**
   * Whether this bee has had a position yet. A `join` carries no pose, and easing
   * from the origin swooped every newcomer across the park, so the first pose is a
   * placement and the bee is not drawn until it arrives.
   */
  const placed = useRef(false);

  // Their chosen species, drawn in its default colours. The party carries the
  // pollinator type, not the whole customised paint job: a saved bee is a
  // private thing and the wire does not need it to draw a recognisable insect.
  const pollinator = useMemo(
    () =>
      STARTER_POLLINATORS.find((starter) => starter.type === type) ??
      STARTER_POLLINATORS[0],
    [type],
  );

  useFrame((_state, delta) => {
    const pose = partyPoses.get(sub);
    const node = group.current;

    if (!node) {
      return;
    }

    /**
     * No pose: not drawn, and not PLACED either.
     *
     * A pose goes missing in the middle of a party in one case, a hider while
     * you are the one counting, whose pose the store throws away as the count
     * begins. Un-placing is the half that matters then. A bee that stays
     * placed keeps its old position, so when the count ends and the hider's
     * poses come back it eases from where it set off to where it hid, in full
     * view: a streak across the park that points straight at the hiding place.
     * Un-placed, its first pose is a placement, and it is simply there.
     */
    if (!pose) {
      node.visible = false;
      placed.current = false;

      return;
    }

    const kind = GESTURES.includes(pose.gesture as Gesture)
      ? (pose.gesture as Gesture)
      : "none";

    if (kind !== gestureRef.current.kind) {
      gestureRef.current = { kind, time: 0 };
    } else if (kind !== "none") {
      gestureRef.current.time += delta;
    }

    // The first pose is where they ARE, not somewhere to travel to.
    if (!placed.current) {
      placed.current = true;
      node.position.set(pose.x, pose.altitude, pose.z);
      node.rotation.y = pose.heading;
      node.visible = true;

      return;
    }

    // Ease toward the last known pose. Framerate-independent: the same easing
    // at 30fps and 120fps, which a plain lerp by a constant is not.
    const t = 1 - Math.exp(-EASE * delta);

    node.position.x += (pose.x - node.position.x) * t;
    node.position.y += (pose.altitude - node.position.y) * t;
    node.position.z += (pose.z - node.position.z) * t;

    // Shortest way round, so a bee turning past due south does not spin the
    // long way about.
    let turn = pose.heading - node.rotation.y;

    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;

    node.rotation.y += turn * t;
  });

  return (
    <group
      ref={group}
      scale={1}
      // Hidden until the first pose places it. See `placed`.
      visible={false}
      // Marks this as somebody else's bee, in the scene graph itself. The test
      // counts these rather than counting React state or socket messages: a
      // party where the messages arrive and nothing is drawn is the failure
      // worth catching, and only the graph knows the difference.
      userData={{ remoteBee: sub }}
    >
      <PollinatorModel
        animationState="flying"
        gestureRef={gestureRef}
        photographed
        pollinator={pollinator}
      />
    </group>
  );
}

/**
 * Hand the live scene to the test harness, outside production only.
 *
 * The alternative was asserting that a `pos` message arrived, which passes
 * happily against a scene that draws nothing. Rather than ship a permanent
 * global to make that testable, this exists in development and is compiled out
 * of the production bundle, and the suite runs the dev server.
 */
export function SceneHandle() {
  const scene = useThree((state) => state.scene);
  // The renderer too, for the specs that count what a frame costs.
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);

  useEffect(() => {
    if (process.env.NODE_ENV === "production") {
      return;
    }

    const holder = window as unknown as {
      __scoutScene?: unknown;
      __scoutGl?: unknown;
      __scoutWind?: unknown;
      __scoutCamera?: unknown;
    };

    holder.__scoutScene = scene;
    holder.__scoutGl = gl;
    // The wind's two numbers and the water's clock, which live in uniforms and
    // are otherwise only visible as leaves moving.
    holder.__scoutWind = wind;
    // The lens, for the spec that checks it widens when the bee hurries.
    holder.__scoutCamera = camera;

    return () => {
      delete holder.__scoutScene;
      delete holder.__scoutGl;
      delete holder.__scoutWind;
      delete holder.__scoutCamera;
    };
  }, [camera, gl, scene]);

  return null;
}

