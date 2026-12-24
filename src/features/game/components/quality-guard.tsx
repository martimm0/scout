"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";

import { coarsePointerNow } from "../hooks/use-media-query";
import { useQuality } from "../hooks/use-quality";
import { pinnedQuality } from "../models/quality";
import { useGameStore } from "../state/game-store";
import { announce } from "../state/moments";
import { ENOUGH_FRAMES, typicalRate } from "../world/pace";

/**
 * If this machine cannot hold about thirty frames a second for the first few
 * seconds after the park sharpens, drop to Low and say so. Once, only when
 * nobody chose, and never under automation. Ultra is watched even when chosen,
 * for longer (after `UltraPipeline` has shed pixels), and falls back to High,
 * because its off switch is hard to reach at four frames a second.
 */
const HIDDEN_SECONDS = 0.9;
const RULES = {
  /** Nobody chose: High, on a mouse. */
  high: { settle: 1.2, watch: 4, floor: 28, fall: "low", title: "Keeping it smooth", label: "Detail set to low" },
  ultra: { settle: 5, watch: 6, floor: 24, fall: "high", title: "Ultra switched off", label: "Detail set to high" },
} as const;

export function QualityGuard() {
  const quality = useQuality();
  const watch = useRef({ waited: 0, time: 0, frames: [] as number[], done: false });

  // A new setting is a new question.
  useEffect(() => {
    watch.current = { waited: 0, time: 0, frames: [], done: false };
  }, [quality]);

  useFrame((_state, delta) => {
    const state = watch.current;

    if (state.done) {
      return;
    }

    const chosen = useGameStore.getState().settings.quality;

    if (
      navigator.webdriver ||
      coarsePointerNow() ||
      pinnedQuality() !== null ||
      (chosen !== undefined && chosen !== "ultra")
    ) {
      state.done = true;

      return;
    }

    const rule = chosen === "ultra" ? RULES.ultra : RULES.high;

    // Not until the park is whole: the sharpening itself drops frames.
    if (document.documentElement.dataset.scoutBuilding !== "0") {
      return;
    }

    // A frame that took the best part of a second is a page that is not being
    // shown, not a slow machine: a browser hands a page it has put in the
    // background exactly one frame a second, and that is the cadence to
    // refuse. The line has to stay well above a slow frame, though. At a
    // quarter of a second it threw away every frame of a machine drawing four
    // a second, which is the one this guard most needs to catch.
    if (delta > HIDDEN_SECONDS) {
      return;
    }

    if (state.waited < rule.settle) {
      state.waited += delta;

      return;
    }

    state.time += delta;
    state.frames.push(delta);

    // Long enough, and enough of them. Judged by the typical frame and not by
    // how many arrived: a window that is not in front is drawn in bursts, and
    // counting those per second called a fast machine slow. See `world/pace.ts`.
    if (state.time >= rule.watch && state.frames.length >= ENOUGH_FRAMES) {
      state.done = true;

      if (typicalRate(state.frames) < rule.floor) {
        useGameStore.getState().updateSettings({ quality: rule.fall });
        announce({
          label: rule.label,
          title: rule.title,
          detail: "Change it back in Controls.",
        });
      }
    }
  });

  return null;
}
