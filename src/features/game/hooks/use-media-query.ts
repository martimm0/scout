"use client";

import { useEffect, useRef, useState } from "react";

const COARSE = "(pointer: coarse)";
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

/** Calls `onChange` now and on every change; returns the unsubscribe. */
function watchMedia(query: string, onChange: (matches: boolean) => void) {
  const media = window.matchMedia(query);
  const sync = () => onChange(media.matches);

  sync();
  media.addEventListener("change", sync);

  return () => media.removeEventListener("change", sync);
}

/**
 * A media query as React state. Starts `false` on the server and settles on the
 * first effect, so the server markup never guesses at the device.
 */
function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);

  useEffect(() => watchMedia(query, setMatches), [query]);

  return matches;
}

/** The same, as a ref, for frame loops that must not re-render to read it. */
function useMediaRef(query: string) {
  const ref = useRef(false);

  useEffect(
    () =>
      watchMedia(query, (matches) => {
        ref.current = matches;
      }),
    [query],
  );

  return ref;
}

/** Asked once, outside React. False on the server and where `matchMedia` is missing. */
function matchesNow(query: string): boolean {
  return typeof window !== "undefined" && window.matchMedia?.(query).matches === true;
}

/**
 * A touch device. `pointer: coarse` asks about the input, not the screen size:
 * a narrow desktop window should not sprout thumbsticks, and a large tablet should.
 */
export function useCoarsePointer(): boolean {
  return useMediaQuery(COARSE);
}

/** For code configured before any effect runs: the renderer, the shadow map. */
export function coarsePointerNow(): boolean {
  return matchesNow(COARSE);
}

export function useReducedMotion(): boolean {
  return useMediaQuery(REDUCED_MOTION);
}

export function useReducedMotionRef() {
  return useMediaRef(REDUCED_MOTION);
}

export function reducedMotionNow(): boolean {
  return matchesNow(REDUCED_MOTION);
}

/** Coarse, portrait and small; the size test keeps portrait tablets playable. */
export function usePortraitPhone(): boolean {
  return useMediaQuery(`${COARSE} and (orientation: portrait) and (max-width: 560px)`);
}
