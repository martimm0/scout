/**
 * How fast a machine draws, from the TYPICAL (median) frame time, not frames per
 * second: a hidden page gets quick frames in bursts with long gaps, and counting
 * frames dropped a fast computer to Low. The gaps do not get a vote.
 */
export function typicalRate(deltas: readonly number[]): number {
  if (deltas.length === 0) {
    return Infinity;
  }

  const sorted = [...deltas].sort((a, b) => a - b);
  const middle = sorted[Math.floor(sorted.length / 2)];

  return middle > 0 ? 1 / middle : Infinity;
}

/**
 * The share of frames that took well over the typical one: what reads as a
 * stutter even when the rate looks fine, such as 60 a second that keeps
 * dropping to 40 on a 120 Hz screen.
 */
export function missedShare(deltas: readonly number[]): number {
  if (deltas.length === 0) {
    return 0;
  }

  const sorted = [...deltas].sort((a, b) => a - b);
  const middle = sorted[Math.floor(sorted.length / 2)];

  return deltas.filter((delta) => delta > middle * 1.4).length / deltas.length;
}

/** Fewer frames than this say nothing reliable about anything. */
export const ENOUGH_FRAMES = 8;
