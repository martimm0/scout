import { PLANTS_BY_ID } from "../data/plants";
import { seasonWindow } from "./season";
import { PLANT_SCALE, type SpeciesInstance } from "./species-scatter";
import { activePark, terrainHeight, waterLevel, type ParkId } from "./terrain";

/**
 * What your work leaves behind: a flower that takes sets seed, and the seed
 * becomes a plant, so the park carries the marks of what you did there.
 *
 * The timescale is knowingly compressed. A seed set in August germinates next
 * spring; `MATURE_DAYS` is not a claim about milkweed, and the journal says so.
 */

/** A seed set at a spot, in the player's own save. */
export type Seedling = {
  /** The species that set it. Always a plant; nothing else sets seed. */
  plant: string;
  park: ParkId;
  x: number;
  z: number;
  /** When it was set, in milliseconds. */
  at: number;
};

/**
 * How long from seed to full size.
 *
 * Days rather than minutes, so coming back tomorrow is the point of it, and not
 * so long that somebody who plays twice a week never sees one finish.
 */
export const MATURE_DAYS = 8;

/** How big it is the moment it appears, as a fraction of the adult. */
export const SPROUT_SCALE = 0.18;

/**
 * How many seedlings one player can hold. A seedling is an ordinary instance
 * and sets seed of its own (a meadow does), so without a cap a year of play
 * would put thousands of records in a save posted to Postgres. The oldest goes
 * first: losing your first seedling is the least bad cost, and refusing to sow
 * would break the loop.
 */
export const MAX_SEEDLINGS = 120;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How grown a seedling is, from 0 at the moment it is set to 1 when mature.
 *
 * Never returns 0: a seed you just set is a visible sprout, so the thing you
 * did has a result you can look at rather than an eight-day wait before any
 * evidence at all. Clamped at both ends, and safe for a clock that has gone
 * backwards, which happens whenever a save is carried between machines in
 * different time zones.
 */
export function growth(seededAt: number, now: number): number {
  const days = Math.max(0, (now - seededAt) / DAY_MS);

  return Math.min(1, SPROUT_SCALE + (1 - SPROUT_SCALE) * (days / MATURE_DAYS));
}

/** Whether it has grown enough to be worth working. */
export function isMature(seededAt: number, now: number): boolean {
  return growth(seededAt, now) >= 1;
}

/**
 * Where the seed lands, relative to the flower that set it.
 *
 * Close by, because most seeds are. Deterministic from the parent's key so the
 * plant does not wander between visits, which is the same rule the whole scatter
 * follows: a player is supposed to be able to learn where things are.
 */
export function seedSpot(
  parentKey: string,
  x: number,
  z: number,
): { x: number; z: number } {
  let hash = 2166136261;

  for (let i = 0; i < parentKey.length; i += 1) {
    hash = Math.imul(hash ^ parentKey.charCodeAt(i), 16777619);
  }

  hash ^= hash >>> 16;
  hash = Math.imul(hash, 2246822507);
  hash ^= hash >>> 13;

  const angle = ((hash >>> 0) / 4294967296) * Math.PI * 2;
  const distance = 7 + (((hash >>> 8) & 255) / 255) * 8;

  return { x: x + Math.cos(angle) * distance, z: z + Math.sin(angle) * distance };
}

/**
 * Record a seed, dropping the oldest once the cap is reached.
 *
 * Keyed by the park and the flower that set it, so working the same stalk every afternoon
 * replaces its seedling rather than stacking a thicket on one spot. Pure, so
 * the store action stays a one-liner and this can be tested without a browser.
 */
export function addSeedling(
  seedlings: Record<string, Seedling>,
  parent: string,
  seedling: Seedling,
): Record<string, Seedling> {
  const key = seedlingKey(seedling.park, parent);
  const next = { ...seedlings, [key]: seedling };

  // A save from before keys named the park filed this flower's seedling under
  // its bare key. The same flower in the same park replaces it, as it always
  // did, rather than growing a second one on the same spot.
  if (next[parent]?.park === seedling.park) {
    delete next[parent];
  }

  // Oldest first, and never the one just sown: a seed you have this second
  // watched take must not be the one that falls off the end.
  return capSeedlings(next, key);
}

/**
 * Where a seedling is filed: the park, then the flower that set it.
 *
 * Instance keys are numbered within a park, so Frick's first goldenrod and
 * Highland's first goldenrod are both `plant-canada-goldenrod-0`. Filed under
 * that alone, seeding one replaced the other's seedling in another park.
 */
export function seedlingKey(park: ParkId, parent: string) {
  return `${park}:${parent}`;
}

/**
 * Two saves of seedlings, folded into one, here so the cap and tie-break are
 * stated once (an inline merge let two devices at the cap sync to twice it).
 * The EARLIER timestamp wins: progress only goes up, and a later copy would
 * shrink a week-old plant back to a sprout.
 */
export function mergeSeedlings(
  local: Record<string, Seedling>,
  remote: Record<string, Seedling> | undefined,
): Record<string, Seedling> {
  const merged = { ...local };

  for (const [key, value] of Object.entries(remote ?? {})) {
    const mine = merged[key];

    merged[key] = mine && mine.at <= value.at ? mine : value;
  }

  return capSeedlings(merged);
}

/** Trim to the cap, oldest first. */
function capSeedlings(
  seedlings: Record<string, Seedling>,
  keep?: string,
): Record<string, Seedling> {
  const keys = Object.keys(seedlings);

  if (keys.length <= MAX_SEEDLINGS) {
    return seedlings;
  }

  const next = { ...seedlings };
  const doomed = keys
    .filter((id) => id !== keep)
    .sort((a, b) => next[a].at - next[b].at)
    .slice(0, keys.length - MAX_SEEDLINGS);

  for (const id of doomed) {
    delete next[id];
  }

  return next;
}

/**
 * The active park's seedlings, as ordinary `SpeciesInstance`s, so the field,
 * discovery, landing and tag need no branch for them. Keys are namespaced
 * `seed-`; unlocks and badges count species, never instances, and a seedling's
 * species is always one you have already met.
 */
export function seedlingInstances(
  seedlings: Record<string, Seedling>,
  park: ParkId,
  now: number,
): SpeciesInstance[] {
  const out: SpeciesInstance[] = [];

  /**
   * Only ever the park that is actually built.
   *
   * `terrainHeight` is a facade over the ACTIVE park, not a function of the park
   * you name, so asking for Schenley's seedlings while Frick is loaded would
   * have planted them at Frick's ground heights: every one of them buried in a
   * hillside or hanging in the air above the hollow, with nothing anywhere
   * reporting a problem. The caller passes `currentPark`, which is the active
   * park by construction, and this refuses rather than guesses if that ever
   * stops being true.
   */
  if (park !== activePark().id) {
    return out;
  }

  for (const [key, seedling] of Object.entries(seedlings)) {
    if (seedling.park !== park) {
      continue;
    }

    const plant = PLANTS_BY_ID.get(seedling.plant);

    if (!plant) {
      // A species that has been removed from the data since. Skipping rather
      // than crashing: a save is allowed to be older than the code.
      continue;
    }

    const ground = terrainHeight(seedling.x, seedling.z);

    // Never in the water. The scatter refuses to plant below the waterline and
    // a seed that blew into the creek did not grow into anything.
    if (ground < waterLevel() + 6) {
      continue;
    }

    const grown = growth(seedling.at, now);

    out.push({
      key: `seed-${key}`,
      species: { kind: "plant", plant },
      id: plant.id,
      commonName: plant.commonName,
      hook: plant.hook,
      window: plant.window,
      season: seasonWindow(plant.bloom),
      height: plant.height,
      position: [seedling.x, ground - 0.6, seedling.z],
      rotation: ((seedling.at % 360) * Math.PI) / 180,
      scale: PLANT_SCALE * grown,
      flushAt: 0,
    });
  }

  return out;
}
