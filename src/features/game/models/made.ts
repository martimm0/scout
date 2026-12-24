import type { Paint } from "./voxel-grid";

/**
 * What a block is made of, carried per vertex so Ultra can light a trunk under a
 * canopy or a window in a wall differently (`MADE_FRAGMENT` in
 * `world/surface.ts`). `plain` is whatever this kind of model usually is; only
 * exceptions need saying.
 */
export const MADE = { plain: 0, leaf: 1, wood: 2, stone: 3, glass: 4, metal: 5, water: 6 } as const;

export type Made = (typeof MADE)[keyof typeof MADE];

/** A colour, made of something. The grid reads the tag off the end. */
export function made(hex: string, what: Made) {
  return what === MADE.plain ? hex : `${hex}@${what}`;
}

/** A paint whose every block is made of the one thing. Applied last, outermost. */
export function madeOf(paint: Paint, what: Made): Paint {
  return typeof paint === "string" ? made(paint, what) : (x, y, z, h) => made(paint(x, y, z, h), what);
}
