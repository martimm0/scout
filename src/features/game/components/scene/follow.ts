import type { Camera, DirectionalLight, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3 } from "three";
import { clamp } from "@/lib/math";
import type { Daylight } from "../../world/daylight";
import { groundDrop, terrainHeight, waterLevel } from "../../world/terrain";
import {
  BASE_FOV,
  BASE_SPEED,
  BOOST_FOV,
  BOOST_MULTIPLIER,
  CAMERA_DISTANCE,
  CAMERA_HEIGHT,
} from "./flight";

type Ref<T> = { current: T };

/**
 * The camera orbits the bee on a sphere, so pitch really tilts the view. It
 * hangs back at speed, looks a little ahead, widens on a boost and closes in on
 * a perch; none of that for anyone who asked for less motion. Smoothing is
 * delta-scaled, and it never sinks into a hillside, drawn or real.
 */
export function followCamera(
  camera: Camera,
  bee: Vector3,
  {
    yaw,
    pitch,
    velocity,
    onPerch,
    calm,
    boosting,
    fine,
    delta,
  }: {
    yaw: number;
    pitch: number;
    velocity: Vector3;
    onPerch: number;
    calm: boolean;
    boosting: boolean;
    fine: boolean;
    delta: number;
  },
  scratch: { target: Vector3; position: Vector3; pull: Ref<number>; fov: Ref<number> },
) {
  const cosPitch = Math.cos(pitch);
  const pace = clamp(velocity.length() / (BASE_SPEED * BOOST_MULTIPLIER), 0, 1);

  scratch.pull.current += (pace - scratch.pull.current) * (1 - Math.exp(-delta * 3));

  const distance =
    CAMERA_DISTANCE * (1 + (calm ? 0 : scratch.pull.current * 0.16 - onPerch * 0.2));

  scratch.target.copy(bee);

  if (!calm) {
    scratch.target.addScaledVector(velocity, 0.045 * (1 - onPerch));
  }

  scratch.position.set(
    bee.x - Math.sin(yaw) * distance * cosPitch,
    bee.y + CAMERA_HEIGHT + Math.sin(pitch) * distance,
    bee.z + Math.cos(yaw) * distance * cosPitch,
  );

  const lens = camera as PerspectiveCamera;
  const fovTarget = !calm && boosting ? BOOST_FOV : BASE_FOV;

  scratch.fov.current += (fovTarget - scratch.fov.current) * (1 - Math.exp(-delta * 4.5));

  if (Math.abs(lens.fov - scratch.fov.current) > 0.01) {
    lens.fov = scratch.fov.current;
    lens.updateProjectionMatrix();
  }

  camera.position.lerp(scratch.position, 1 - Math.exp(-delta * 5));

  const ground =
    terrainHeight(camera.position.x, camera.position.z) +
    Math.max(0, groundDrop(camera.position.x, camera.position.z, fine ? "high" : "low")) +
    0.7;

  if (camera.position.y < ground) {
    camera.position.y = ground;
  }

  camera.lookAt(scratch.target);
}

/**
 * The bee's own height shadow, straight down whatever the hour: on the ground
 * as drawn, larger and fainter as it climbs, and gone on a perch, where it would
 * show through the petals.
 */
export function placeHeightShadow(blob: Mesh, bee: Vector3, onPerch: number, fine: boolean) {
  const floor =
    Math.max(
      terrainHeight(bee.x, bee.z) + groundDrop(bee.x, bee.z, fine ? "high" : "low"),
      waterLevel(),
    ) + 0.14;
  const height = Math.max(0, bee.y - floor);

  blob.position.set(bee.x, floor, bee.z);
  blob.scale.setScalar(0.45 + Math.min(height, 70) * 0.03);
  (blob.material as MeshBasicMaterial).opacity =
    clamp(0.32 - height * 0.0042, 0.05, 0.32) * (1 - onPerch);
}

/**
 * The sun light rides along with the bee, since a shadow camera covers only a
 * small box, but shines from the real sun's direction. Further back on Ultra,
 * whose shadow box is twice the size.
 */
export function followSun(sun: DirectionalLight, bee: Vector3, sky: Daylight, ultra: boolean) {
  const [sx, sy, sz] = sky.sun;
  const back = ultra ? 230 : 140;

  sun.position.set(bee.x + sx * back, bee.y + sy * back, bee.z + sz * back);
  sun.target.position.copy(bee);
  sun.target.updateMatrixWorld();
  sun.intensity = sky.sunIntensity;
  sun.color.set(sky.sunColor);
}
