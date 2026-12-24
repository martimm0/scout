import { distanceToSign, signIsOut, type SignInstance } from "../../world/sign-scatter";
import {
  DISCOVERY_RADIUS,
  isFindable,
  landingHeight,
  type SpeciesInstance,
} from "../../world/species-scatter";
import type { Weather } from "../../world/weather";

/**
 * The nearest thing within reach that can be found right now, measured from
 * where the bee is FLYING (not where it is drawn, which on a perch is the bloom
 * and would let it creep from flower to flower without moving).
 *
 * A plant out of bloom is still findable; only its pollinating waits. A sign
 * wins when it is closer, the same as between two flowers: a gall sits up a
 * goldenrod stalk, so "flowers first" would hide every gall behind its plant.
 * The trail being followed is not offered again; its end is the target.
 */
export function nearestFind(
  species: SpeciesInstance[],
  signs: SignInstance[],
  at: { x: number; y: number; z: number },
  hour: number,
  month: number,
  weather: Weather,
  followingKey: string | undefined,
): { instance: SpeciesInstance | null; sign: SignInstance | null } {
  let instance: SpeciesInstance | null = null;
  let nearest = DISCOVERY_RADIUS;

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

    if (distance < nearest) {
      nearest = distance;
      instance = candidate;
    }
  }

  let sign: SignInstance | null = null;

  for (const candidate of signs) {
    if (candidate.key === followingKey || !signIsOut(candidate, month, weather)) {
      continue;
    }

    const distance = distanceToSign(candidate, weather, at.x, at.y, at.z);

    if (distance < nearest) {
      nearest = distance;
      sign = candidate;
    }
  }

  return sign ? { instance: null, sign } : { instance, sign: null };
}
