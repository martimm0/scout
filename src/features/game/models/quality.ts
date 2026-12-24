/**
 * How finely the park is drawn, and how it is lit. One description of every
 * model compiles at two voxel sizes: High is the authored look; Low is blocks
 * twice the size, one tree variant, coarse ground and no tree shadows, held to
 * the cost a phone already ran. Ultra is High photographed (`components/ultra`),
 * never a default.
 */
export type Quality = "low" | "high" | "ultra";

export function parseQuality(value: string): Quality | undefined {
  return value === "low" || value === "high" || value === "ultra" ? value : undefined;
}

/**
 * The quality a model is BUILT at, for everything Ultra draws exactly as High
 * does: the ground, the trees, the buildings. Asking for those "at ultra" would
 * rebuild the whole park for an identical result every time the switch moved.
 * The flowers, the fungi and the bee are finer on Ultra and do not use this.
 */
export function sharedDetail(quality: Quality): Quality {
  return quality === "ultra" ? "high" : quality;
}

/**
 * A quality pinned by the address bar, for the page's whole life.
 *
 * `?quality=low` is a test hook in the same family as `?hour=`. It lives here
 * as plain module state rather than in the store because the geometry is built
 * on the first render, before any effect could have set a store field, and
 * building the whole park twice to honour a pin would defeat the point of it.
 */
let pinned: Quality | null = null;

export function pinQuality(quality: Quality | null) {
  pinned = quality;
}

export function pinnedQuality() {
  return pinned;
}
