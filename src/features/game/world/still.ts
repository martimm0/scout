/**
 * A photograph is one frame, so it can afford everything: full resolution, the
 * shading sampled several times, the lens at full size. The pipeline sets `take`
 * while mounted; `takePhoto` calls it if present, copies the canvas out, then
 * calls the returned function to restore the settings.
 */
export const still: { take: (() => () => void) | null } = { take: null };
