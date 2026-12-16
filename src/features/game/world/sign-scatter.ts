import {
  SIGNS,
  TRACK_ANIMALS,
  type Sign,
  type TrackAnimal,
} from "../data/signs";
import { plantPerch } from "../models/flora";
import { resolveCollision } from "./collision";
import { hash01 } from "./hash01";
import { scatterFoliage } from "./scatter";
import { pittsburghCalendarDate } from "./daylight";
import { scatterSpecies, type SpeciesInstance } from "./species-scatter";
import {
  activePark,
  areaAt,
  areas,
  terrainHeight,
  terrainSlope,
  waterLevel,
  world,
} from "./terrain";
import { freshSnow, type Weather } from "./weather";
import { isWinterMonth } from "./winter";

/**
 * Where the winter signs are, in the active park.
 *
 * Deterministic, like everything else placed in the park: the same gall is on
 * the same stalk for everybody, every visit, so that "there is one on the
 * goldenrod by the bowling green" is a thing one player can tell another.
 *
 * Each kind goes where it would actually be found:
 *
 * - **a gall** on a goldenrod stalk that is really standing there, part way up
 *   the stem, because the gall fly lays into the stem;
 * - **a queen** under open ground, which is all "generally below ground" says;
 * - **a pellet** on the ground under a real tree, with the owl up in it, because
 *   pellets are found "under perches";
 * - **tracks** as a line of prints across open ground, which changes with the
 *   day, because a trail is somebody's walk rather than a feature of the park.
 */

export type Print = {
  x: number;
  y: number;
  z: number;
  /** Which way the animal was facing. */
  angle: number;
  /** Which foot, for the shapes that are not mirror images. */
  side: -1 | 1;
};

export type SignInstance = {
  key: string;
  sign: Sign;
  /** What you fly up to: the gall, the spot, the pellet, the nearest print. */
  position: [number, number, number];
  /** Where the bee stands when it lands. */
  perch: [number, number, number];
  rotation: number;
  /** Tracks only: who made them, and the line of them. */
  animal?: TrackAnimal;
  prints?: Print[];
  /** Pellet only: the owl, up in the tree. */
  owl?: [number, number, number];
};

/** How far up the stalk, as a share of its drawn height, a gall sits. */
const GALL_HEIGHT = 0.42;
/** The gall's radius. A real one is a good deal bigger than the bee. */
export const GALL_RADIUS = 0.7;

/** How long the trail is, in prints, and how far apart the steps are. */
const TRAIL_PRINTS = 26;
const STRIDE: Record<TrackAnimal, number> = { deer: 6.5, fox: 4.5, rabbit: 7.5 };

/** How much of a trail is left while it is still snowing. */
export const FILLED_IN = 0.55;

function areaCenter(id: string): [number, number] | null {
  return areas().find((area) => area.id === id)?.center ?? null;
}

/**
 * Ground fit for something lying on it: in the area, dry, not a cliff, not in a
 * trunk, and inside the world the bee can fly in. An area runs to the edge of
 * the map, and the flight is clamped two units inside it, so a trail that
 * walked off the edge could be followed to the wall and never to its end.
 */
const EDGE = 12;

function openGround(x: number, z: number, area: string) {
  const bounds = world();

  if (
    x < bounds.minX + EDGE ||
    x > bounds.maxX - EDGE ||
    z < bounds.minZ + EDGE ||
    z > bounds.maxZ - EDGE
  ) {
    return false;
  }

  if (areaAt(x, z).id !== area) {
    return false;
  }

  const y = terrainHeight(x, z);

  if (y < waterLevel() + 4 || terrainSlope(x, z) > 0.7) {
    return false;
  }

  return !resolveCollision(x, y + 1, z, 2).hit;
}

function spotsIn(area: string, count: number, salt: string) {
  const center = areaCenter(area);
  const spots: [number, number][] = [];

  if (!center) {
    return spots;
  }

  for (let attempt = 0; attempt < 400 && spots.length < count; attempt += 1) {
    const angle = hash01(`${salt}:${attempt}`, 1) * Math.PI * 2;
    const radius = 15 + hash01(`${salt}:${attempt}`, 2) * 85;
    const x = center[0] + Math.cos(angle) * radius;
    const z = center[1] + Math.sin(angle) * radius;

    if (!openGround(x, z, area)) {
      continue;
    }

    // Not on top of each other: two queens a wingbeat apart is one find.
    if (spots.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 30)) {
      continue;
    }

    spots.push([x, z]);
  }

  return spots;
}

function galls(sign: Sign, home: string, species: SpeciesInstance[]): SignInstance[] {
  const stalks = species.filter(
    (instance) =>
      instance.id === "canada-goldenrod" &&
      areaAt(instance.position[0], instance.position[2]).id === home,
  );

  return stalks.slice(0, sign.count).map((stalk, index) => {
    if (stalk.species.kind !== "plant") {
      throw new Error("a gall on something that is not a plant");
    }

    // On the stem the bloom stood on: the perch is the top of it, in the
    // model's own space, so the gall goes part way up the same line.
    const [lx, ly, lz] = plantPerch(stalk.species.plant);
    const cos = Math.cos(stalk.rotation);
    const sin = Math.sin(stalk.rotation);
    const x = stalk.position[0] + (lx * cos + lz * sin) * stalk.scale;
    const z = stalk.position[2] + (-lx * sin + lz * cos) * stalk.scale;
    const y = stalk.position[1] + ly * stalk.scale * GALL_HEIGHT;

    return {
      key: `sign-gall-${index}`,
      sign,
      position: [x, y, z],
      perch: [x, y + GALL_RADIUS, z],
      rotation: stalk.rotation,
    };
  });
}

function queens(sign: Sign, home: string, park: string): SignInstance[] {
  return spotsIn(home, sign.count, `queen:${park}`).map(([x, z], index) => {
    const y = terrainHeight(x, z);

    return {
      key: `sign-queen-${index}`,
      sign,
      position: [x, y + 0.4, z],
      perch: [x, y + 0.5, z],
      rotation: hash01(`queen:${park}:${index}`, 3) * Math.PI * 2,
    };
  });
}

function pellet(sign: Sign, home: string): SignInstance[] {
  const center = areaCenter(home);

  if (!center) {
    return [];
  }

  const foliage = scatterFoliage();
  const trees = [
    ...foliage.oak.map((placement) => ({ placement, height: 76, radius: 11 })),
    ...foliage.hemlock.map((placement) => ({ placement, height: 96, radius: 9 })),
  ]
    .filter(
      ({ placement }) =>
        areaAt(placement.position[0], placement.position[2]).id === home,
    )
    .sort(
      (a, b) =>
        Math.hypot(a.placement.position[0] - center[0], a.placement.position[2] - center[1]) -
        Math.hypot(b.placement.position[0] - center[0], b.placement.position[2] - center[1]),
    );

  for (const { placement, height, radius } of trees) {
    const [tx, ty, tz] = placement.position;
    const reach = radius * placement.scale;

    // Out from the trunk, under the canopy, on the side the ground allows.
    for (let turn = 0; turn < 8; turn += 1) {
      const angle = (turn / 8) * Math.PI * 2 + placement.rotation;
      const x = tx + Math.cos(angle) * (reach + 3);
      const z = tz + Math.sin(angle) * (reach + 3);

      if (!openGround(x, z, home)) {
        continue;
      }

      const y = terrainHeight(x, z);

      return [
        {
          key: "sign-pellet-0",
          sign,
          position: [x, y + 0.6, z],
          perch: [x, y + 1.2, z],
          rotation: angle,
          // On a limb, out at the edge of the crown, above where it drops them.
          owl: [
            tx + Math.cos(angle) * reach * 0.8,
            ty + height * placement.scale * 0.55,
            tz + Math.sin(angle) * reach * 0.8,
          ],
        },
      ];
    }
  }

  return [];
}

/** Which animal walked through this park today. The same all day, for everybody. */
export function trailAnimal(park: string, day: string): TrackAnimal {
  const index = Math.floor(hash01(`tracks:${park}:${day}`, 4) * TRACK_ANIMALS.length);

  return TRACK_ANIMALS[Math.min(index, TRACK_ANIMALS.length - 1)];
}

function tracks(sign: Sign, home: string, park: string, day: string): SignInstance[] {
  const animal = trailAnimal(park, day);
  const stride = STRIDE[animal];
  const [start] = spotsIn(home, 1, `tracks:${park}:${day}`);

  if (!start) {
    return [];
  }

  let heading = hash01(`tracks:${park}:${day}`, 5) * Math.PI * 2;
  let [x, z] = start;
  const prints: Print[] = [];

  for (let step = 0; step < TRAIL_PRINTS * 3 && prints.length < TRAIL_PRINTS; step += 1) {
    // A walk, not a ruler: the heading wanders a little each step.
    heading += (hash01(`tracks:${park}:${day}:${step}`, 6) - 0.5) * 0.5;

    const nx = x + Math.cos(heading) * stride;
    const nz = z + Math.sin(heading) * stride;

    if (!openGround(nx, nz, areaAt(nx, nz).id) || areaAt(nx, nz).id !== home) {
      // Turn away from whatever is in the way and try again.
      heading += Math.PI / 3;
      continue;
    }

    x = nx;
    z = nz;
    prints.push({
      x,
      y: terrainHeight(x, z) + 0.08,
      z,
      angle: heading,
      side: prints.length % 2 === 0 ? -1 : 1,
    });
  }

  if (prints.length < TRAIL_PRINTS / 2) {
    return [];
  }

  const first = prints[0];

  return [
    {
      key: "sign-tracks-0",
      sign,
      position: [first.x, first.y + 0.5, first.z],
      perch: [first.x, first.y + 0.4, first.z],
      rotation: first.angle,
      animal,
      prints,
    },
  ];
}

/**
 * Every sign in the active park, whether or not it is out today.
 *
 * `species` is the park's scatter, for the goldenrod the galls sit on. `day` is
 * the calendar day ("2026-12-16"), which picks the trail.
 */
export function scatterSigns(species: SpeciesInstance[], day: string): SignInstance[] {
  const park = activePark().id;
  const result: SignInstance[] = [];

  for (const sign of SIGNS) {
    const home = sign.homes.find((entry) => entry.park === park);

    if (!home) {
      continue;
    }

    if (sign.id === "gall") {
      result.push(...galls(sign, home.area, species));
    } else if (sign.id === "queen") {
      result.push(...queens(sign, home.area, park));
    } else if (sign.id === "pellet") {
      result.push(...pellet(sign, home.area));
    } else {
      result.push(...tracks(sign, home.area, park, day));
    }
  }

  return result;
}

const cache = new Map<string, SignInstance[]>();

/** Pittsburgh's calendar day, which picks the trail. */
export function signDay(now = new Date()) {
  return pittsburghCalendarDate(now);
}

/**
 * The active park's signs for a day, built once.
 *
 * Read from both of the game's React roots, the park and the HUD over it, so
 * both have to land on the same list: a deterministic scatter, cached by park
 * and day. The goldenrod the galls sit on is in the solo scatter, so the party
 * species do not change it.
 */
export function signsToday(day = signDay()): SignInstance[] {
  const key = `${activePark().id}:${day}`;
  let signs = cache.get(key);

  if (!signs) {
    signs = scatterSigns(scatterSpecies(), day);
    cache.set(key, signs);
  }

  return signs;
}

/** One sign by its key, in the active park, today. */
export function signByKey(key: string, day = signDay()): SignInstance | undefined {
  return signsToday(day).find((instance) => instance.key === key);
}

/**
 * Whether a sign is there to be found.
 *
 * The gall, the queen and the pellet are winter's: the months the game draws
 * bare. They are objects, not flowers, so they are there at every hour. The
 * tracks need new snow, whatever the month says.
 */
export function signIsOut(instance: SignInstance, month: number, weather: Weather) {
  if (instance.sign.id === "tracks") {
    return freshSnow(weather);
  }

  return isWinterMonth(month);
}

/**
 * The prints still showing. All of them, unless it is snowing now, in which
 * case the far end of the trail has filled in.
 */
export function visiblePrints(instance: SignInstance, weather: Weather): Print[] {
  const prints = instance.prints ?? [];

  return weather.falling === "snow"
    ? prints.slice(0, Math.max(2, Math.floor(prints.length * FILLED_IN)))
    : prints;
}

/** Where a trail ends, or where it stops being readable. */
export function trailEnd(instance: SignInstance, weather: Weather): Print | null {
  const prints = visiblePrints(instance, weather);

  return prints[prints.length - 1] ?? null;
}

/** Whether the trail has filled in before its end. */
export function trailFilledIn(weather: Weather) {
  return weather.falling === "snow";
}

/**
 * The distance from a point to a sign, for finding it.
 *
 * A trail is found anywhere along it, not only at its first print: you come
 * across tracks in the middle as often as at either end.
 */
export function distanceToSign(
  instance: SignInstance,
  weather: Weather,
  x: number,
  y: number,
  z: number,
): number {
  if (instance.prints) {
    let best = Infinity;

    for (const print of visiblePrints(instance, weather)) {
      best = Math.min(best, Math.hypot(print.x - x, print.y - y, print.z - z));
    }

    return best;
  }

  const [sx, sy, sz] = instance.position;

  return Math.hypot(sx - x, sy - y, sz - z);
}

/** The print nearest a point, for where the bee lands on a trail. */
export function nearestPrint(
  instance: SignInstance,
  weather: Weather,
  x: number,
  z: number,
): Print | null {
  let best: Print | null = null;
  let bestDistance = Infinity;

  for (const print of visiblePrints(instance, weather)) {
    const distance = Math.hypot(print.x - x, print.z - z);

    if (distance < bestDistance) {
      bestDistance = distance;
      best = print;
    }
  }

  return best;
}
