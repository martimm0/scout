import type { Gesture } from "../pollinator-model";

/**
 * Tuned for a bee under a unit long among seventy-unit trees: it flies fast
 * because the park is enormous, and the camera sits close because at this scale
 * a few units back is already a long way.
 */
export const BASE_SPEED = 26;
export const BOOST_MULTIPLIER = 2.2;
export const ALTITUDE_SPEED = 17;
export const MOUSE_SENSITIVITY = 0.0024;
/** Radians per second when steering with the arrow keys. */
export const TURN_SPEED = 2;
/** Radians per second of held thumb on the right stick (the mouse's is per pixel). */
export const TOUCH_PITCH_SPEED = 1.1;
export const CAMERA_DISTANCE = 4.4;
export const CAMERA_HEIGHT = 1.5;
export const PITCH_MIN = -0.55;
export const PITCH_MAX = 1.05;

/** The Blue Slide: how close to the top catches you, how long the ride lasts,
 *  how far the bee tips nose-down, and the pause so the run-out does not throw
 *  you straight back on. */
export const SLIDE_CATCH_XZ = 12;
export const SLIDE_CATCH_Y = 10;
export const SLIDE_SECONDS = 3.6;
export const SLIDE_PITCH = 0.34;
export const SLIDE_COOLDOWN = 1.5;

/** How hard you have to fly into something for it to count as a bump. */
export const BUMP_SPEED = 12;
/** The lens, a little wider when the bee hurries. */
export const BASE_FOV = 52;
export const BOOST_FOV = 58;

/** Where the view rests, and how fast Page Up and Page Down tilt it. */
export const REST_PITCH = 0.18;
export const TILT_SPEED = 1.2;
/** How far climbing or diving tips the view, at full rate. */
export const AUTO_TILT = 0.22;

/** How long each gesture holds the bee facing you. */
export const GESTURE_DURATION: Record<Gesture, number> = {
  none: 0,
  greet: 1.7,
  dance: 3.4,
  // The hop and roll when a flower takes: short, so it never holds you up.
  celebrate: 1.6,
};

export type GestureState = { kind: Gesture; time: number };

/** True if any of these physical keys is held. */
export function held(keys: Set<string>, codes: readonly string[]) {
  return codes.some((code) => keys.has(code));
}

/** -1, 0 or 1 from an opposing pair of keys. */
export function axis(keys: Set<string>, negative: readonly string[], positive: readonly string[]) {
  return (held(keys, positive) ? 1 : 0) - (held(keys, negative) ? 1 : 0);
}
