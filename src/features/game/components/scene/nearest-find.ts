import {
  distanceToSign,
  nearestPrint,
  signIsOut,
  type SignInstance,
} from "../../world/sign-scatter";
import {
  DISCOVERY_RADIUS,
  isFindable,
  landingHeight,
  type SpeciesInstance,
} from "../../world/species-scatter";
import type { Weather } from "../../world/weather";

type Point = { x: number; y: number; z: number };

type Candidate = {
  key: string;
  distance: number;
  instance: SpeciesInstance | null;
  sign: SignInstance | null;
  point: Point;
};

/**
 * Tab's choice among the finds in reach, by key, and the keys in reach at the
 * last tick, nearest first. `chosen` is null for "the nearest", and drops back
 * to null when the chosen one leaves reach.
 */
export const targeting = {
  chosen: null as string | null,
  inReach: [] as string[],
  /** Where the find in front of you is, for holding Enter to steer to it. */
  point: null as Point | null,
};

/** Tab: the next find in reach after the current one. False if there is no choice to make. */
export function cycleTarget() {
  const keys = targeting.inReach;

  if (keys.length < 2) {
    return false;
  }

  const at = keys.indexOf(targeting.chosen ?? keys[0]);

  targeting.chosen = keys[(at + 1) % keys.length];

  return true;
}

/**
 * The find in front of you: Tab's choice if it is still in reach, otherwise
 * the nearest thing that can be found right now. Measured from where the bee
 * is FLYING (not where it is drawn, which on a perch is the bloom and would
 * let it creep from flower to flower without moving).
 *
 * A plant out of bloom is still findable; only its pollinating waits. A sign
 * wins when it is closer, the same as between two flowers: a gall sits up a
 * goldenrod stalk, so "flowers first" would hide every gall behind its plant.
 * The trail being followed is not offered again; its end is the target.
 */
export function nearestFind(
  species: SpeciesInstance[],
  signs: SignInstance[],
  at: Point,
  hour: number,
  month: number,
  weather: Weather,
  followingKey: string | undefined,
): { instance: SpeciesInstance | null; sign: SignInstance | null } {
  const reach: Candidate[] = [];

  for (const candidate of species) {
    if (!isFindable(candidate, hour, month)) {
      continue;
    }

    // To the bloom or the cap, 88% of the way up the PLANT (not the world:
    // down in the creek the ground is at -70).
    const base = candidate.position[1];
    const top = base + (landingHeight(candidate) - base) * 0.88;
    const distance = Math.hypot(
      candidate.position[0] - at.x,
      top - at.y,
      candidate.position[2] - at.z,
    );

    if (distance < DISCOVERY_RADIUS) {
      reach.push({
        key: candidate.key,
        distance,
        instance: candidate,
        sign: null,
        point: { x: candidate.position[0], y: top, z: candidate.position[2] },
      });
    }
  }

  for (const candidate of signs) {
    if (candidate.key === followingKey || !signIsOut(candidate, month, weather)) {
      continue;
    }

    const distance = distanceToSign(candidate, weather, at.x, at.y, at.z);

    if (distance < DISCOVERY_RADIUS) {
      const print = candidate.prints ? nearestPrint(candidate, weather, at.x, at.z) : null;
      const [x, y, z] = print ? [print.x, print.y, print.z] : candidate.position;

      reach.push({ key: candidate.key, distance, instance: null, sign: candidate, point: { x, y, z } });
    }
  }

  // Stable, and the flowers went in first: a sign has to be strictly closer to win.
  reach.sort((a, b) => a.distance - b.distance);
  targeting.inReach = reach.map((candidate) => candidate.key);

  const chosen = reach.find((candidate) => candidate.key === targeting.chosen);

  if (!chosen) {
    targeting.chosen = null;
  }

  const pick = chosen ?? reach[0];

  targeting.point = pick?.point ?? null;

  return { instance: pick?.instance ?? null, sign: pick?.sign ?? null };
}
