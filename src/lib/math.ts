export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function clamp01(value: number) {
  return Math.min(1, Math.max(0, value));
}

export function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

/** Hermite ease on an already clamped `t`. */
export function smoothstep(t: number) {
  return t * t * (3 - 2 * t);
}
