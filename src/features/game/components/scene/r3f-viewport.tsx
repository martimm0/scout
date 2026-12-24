"use client";

import { createRoot, extend } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useRef } from "react";
import * as THREE from "three";
import { type PlayerMovementState } from "@/features/game/state/game-store";
import { coarsePointerNow } from "../../hooks/use-media-query";
import { type Daylight } from "../../world/daylight";
import { type Weather } from "../../world/weather";
import styles from "../game-scene.module.css";
import { ScoutScene } from "./scout-scene";

extend(THREE as unknown as Parameters<typeof extend>[0]);

export type DebugState = {
  areaId: string;
  area: string;
  altitude: number;
  heading: number;
  /** How far the camera looks down at the bee, in degrees (negative is up). */
  tilt: number;
  movement: PlayerMovementState;
  speed: number;
  x: number;
  z: number;
  /** Which physical keys the game is currently seeing held. */
  input: string;
  /** The last minigame score, 0 to 1. The only window onto the difficulty. */
  score: number;
};

export function R3FViewport({
  busy,
  canvasRef,
  daylight,
  month,
  onDebugChange,
  weather,
  weatherIsReal,
  clockIsReal,
  calendarIsReal,
}: {
  /** Pins who is on the flowers. Test hook, same as the pinned hour. */
  busy?: "on" | "off";
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  daylight: Daylight;
  month: number;
  onDebugChange: (state: DebugState) => void;
  weather: Weather;
  /** False when `?weather=` pinned the sky. Only a real one earns a moment. */
  weatherIsReal: boolean;
  /** False when `?hour=` pinned the clock. Only a real hour is a phase seen. */
  clockIsReal: boolean;
  /** False when `?month=` pinned the calendar. Same, for the seasons. */
  calendarIsReal: boolean;
}) {
  /**
   * The scene lives in an imperative R3F root, so it does not re-render when the
   * outer component does. When the hour ticks over, the new daylight has to be
   * pushed into the tree by hand, or the sun would be frozen at whatever time
   * the page happened to load.
   */
  const rootRef = useRef<ReturnType<typeof createRoot> | null>(null);
  const disposeTimer = useRef<number | null>(null);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const container = canvas?.parentElement;

    if (!canvas || !container) {
      return;
    }

    /**
     * Survive React's development double invoke. A synchronous `root.unmount()` in
     * the cleanup disposed the WebGL context the remount reused, and every
     * client-side mount (/offline via Begin, /play via a link) showed a blank park.
     * Teardown is deferred a tick; a remount that arrives first reuses the root.
     */
    if (disposeTimer.current !== null) {
      window.clearTimeout(disposeTimer.current);
      disposeTimer.current = null;
    }

    const root = rootRef.current ?? createRoot(canvas);
    rootRef.current = root;
    let mounted = true;

    const configure = async () => {
      const rect = container.getBoundingClientRect();

      if (!mounted || rect.width <= 0 || rect.height <= 0) {
        return;
      }

      // Do NOT touch canvas.width/height here. Those are the drawing buffer, and
      // three sizes it as CSS size x pixel ratio. Forcing it to the CSS size on a
      // retina screen leaves the GL viewport twice the buffer, so you render the
      // bottom-left quadrant blown up 2x, the bee ends up in the top-right
      // corner instead of centred, and only on HiDPI displays.
      /**
       * A phone budget: a DPR of 3 is nine times a laptop's pixels for a screen at
       * arm's length, so cap at 1.5 and drop antialiasing. A starting point, not
       * measured on a real mid-range phone.
       */
      const coarse = coarsePointerNow();

      await root.configure({
        camera: { fov: 52, position: [0, 4.8, 8.2] },
        dpr: Math.min(window.devicePixelRatio, coarse ? 1.5 : 2),
        gl: { antialias: !coarse, preserveDrawingBuffer: true },
        shadows: true,
        size: {
          height: rect.height,
          left: rect.left,
          top: rect.top,
          width: rect.width,
        },
      });

      if (mounted) {
        root.render(
          <ScoutScene
            busy={busy}
            daylight={daylight}
            month={month}
            onDebugChange={onDebugChange}
            weather={weather}
            weatherIsReal={weatherIsReal}
            clockIsReal={clockIsReal}
            calendarIsReal={calendarIsReal}
          />,
        );
      }
    };

    void configure();

    const observer = new ResizeObserver(() => {
      void configure();
    });
    observer.observe(container);

    return () => {
      mounted = false;
      observer.disconnect();

      // Defer the teardown so a StrictMode remount (which runs before this timer
      // fires) can cancel it above and keep the root. On a genuine unmount the
      // timer fires and the root and its GL context are released.
      disposeTimer.current = window.setTimeout(() => {
        disposeTimer.current = null;
        rootRef.current = null;
        root.unmount();
      }, 0);
    };
    // Deliberately NOT depending on daylight: rebuilding the whole WebGL root
    // every minute would regenerate the terrain and every prop in the park.
    // The hour is pushed in separately, below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onDebugChange]);

  // Push the new hour into the existing tree. React reconciles; nothing is torn
  // down, and the scatter and geometry stay memoised across the re-render.
  useEffect(() => {
    rootRef.current?.render(
      <ScoutScene
        busy={busy}
        daylight={daylight}
        month={month}
        onDebugChange={onDebugChange}
        weather={weather}
        weatherIsReal={weatherIsReal}
        clockIsReal={clockIsReal}
        calendarIsReal={calendarIsReal}
      />,
    );
  }, [
    busy,
    calendarIsReal,
    clockIsReal,
    daylight,
    month,
    onDebugChange,
    weather,
    weatherIsReal,
  ]);

  return <canvas className={styles.canvas} ref={canvasRef} />;
}
