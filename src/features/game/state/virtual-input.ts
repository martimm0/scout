/**
 * The bridge between the touch controls and the flight loop. The scene is its
 * own R3F root, so context does not cross to the HUD; a module singleton does,
 * as `activePark` does. Not Zustand: these are per-frame values (see
 * ARCHITECTURE section 8).
 *
 * Every field is a RATE held by whichever thumb is on it; the loop multiplies by
 * `delta`. With no touch layer mounted every field is zero, so the desktop is
 * untouched.
 */

export type VirtualInput = {
  /** Left stick X. Feeds the same `turnInput` the arrow keys produce. */
  turn: number;
  /** Left stick Y. Feeds the same `throttle` the arrow keys produce. */
  throttle: number;
  /** Right stick Y. Pitches the camera, as the mouse's vertical axis does. */
  lookPitch: number;
  /** The climb and dive buttons. Adds to the E/Q axis. */
  altitude: number;
  boost: boolean;
  /**
   * A one-shot gesture, waiting to be picked up.
   *
   * The gesture ref is private to the scene like the flight refs, but unlike them
   * a gesture is an event rather than a rate: the loop takes it and puts this back
   * to null. Typed as a bare union rather than importing `Gesture` from the model,
   * so state does not have to depend on a component.
   */
  pendingGesture: "greet" | "dance" | null;
};

export const virtualInput: VirtualInput = {
  turn: 0,
  throttle: 0,
  lookPitch: 0,
  altitude: 0,
  boost: false,
  pendingGesture: null,
};

/**
 * Drop everything, at once.
 *
 * Needed whenever a popover takes over, because a touch control does not send a
 * "release" when it is unmounted or covered: a thumb on the throttle when a modal
 * opens would otherwise leave the bee flying forever. This is the touch twin of
 * the frame loop clearing `keysRef` on blur.
 */
export function resetVirtualInput() {
  virtualInput.turn = 0;
  virtualInput.throttle = 0;
  virtualInput.lookPitch = 0;
  virtualInput.altitude = 0;
  virtualInput.boost = false;
  virtualInput.pendingGesture = null;
}

/**
 * A stick axis, from raw travel to something a thumb can steer with.
 *
 * The dead zone stops a resting thumb from drifting the bee, and the curve gives
 * fine control near the middle while still reaching full tilt at the edge. A
 * mouse needs neither, which is why this lives with the touch input and not in
 * the loop.
 */
export function stickAxis(offset: number, radius: number): number {
  const raw = Math.max(-1, Math.min(1, offset / radius));
  const magnitude = Math.abs(raw);
  const DEAD_ZONE = 0.14;

  if (magnitude < DEAD_ZONE) {
    return 0;
  }

  const scaled = (magnitude - DEAD_ZONE) / (1 - DEAD_ZONE);

  return Math.sign(raw) * scaled * scaled;
}
