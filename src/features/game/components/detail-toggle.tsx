"use client";

import { useSyncExternalStore } from "react";

import { coarsePointerNow } from "../hooks/use-media-query";
import { useQuality } from "../hooks/use-quality";
import { useGameStore } from "../state/game-store";
import soundStyles from "./sound-toggle.module.css";

/**
 * How finely the park is drawn: High or Low (see `models/quality.ts`). A phone
 * starts on Low and a desktop on High. Ultra has its own toggle, so finding Low
 * never passes through the heaviest setting; under Ultra this reads High and
 * goes to Low. `className` lets the touch tray style it.
 */
export function DetailToggle({ className }: { className?: string }) {
  const quality = useQuality();
  const updateSettings = useGameStore((state) => state.updateSettings);
  // The device's default is only knowable in the browser, so the label waits
  // for it rather than have the server guess and the page correct itself.
  const ready = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  if (!ready) {
    return null;
  }

  const next = quality === "low" ? "high" : "low";

  return (
    <button
      // Ultra draws High's park, and that is what this switch reads.
      aria-label={`Detail: ${quality === "low" ? "low" : "high"}. Switch to ${next}.`}
      className={className ?? soundStyles.button}
      data-quality={quality}
      onClick={() => updateSettings({ quality: next })}
      type="button"
    >
      Detail: {quality === "low" ? "Low" : "High"}
    </button>
  );
}

/**
 * Ultra: High's park, lit like a photograph of a model.
 *
 * Its own switch, off until somebody asks. Not offered to a touch device at
 * all: it wants a desktop graphics card, and a thumb that found it by accident
 * would find out why. Turning it off goes back to High.
 */
export function UltraToggle({ className }: { className?: string }) {
  const quality = useQuality();
  const updateSettings = useGameStore((state) => state.updateSettings);
  const ready = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  if (!ready || coarsePointerNow()) {
    return null;
  }

  const on = quality === "ultra";

  return (
    <button
      aria-label={`Ultra: ${on ? "on" : "off"}. Realistic light, for a fast graphics card.`}
      aria-pressed={on}
      className={className ?? soundStyles.button}
      data-ultra={on ? "on" : "off"}
      onClick={() => updateSettings({ quality: on ? "high" : "ultra" })}
      type="button"
    >
      Ultra: {on ? "On" : "Off"}
    </button>
  );
}
