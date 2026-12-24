"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Fullscreen, where the browser has it. iPhone Safari supports it only on
 * `<video>` (iPad and Android do), so this reports `supported` and the caller
 * hides the control where it cannot work; on iPhone the answer is Add to Home
 * Screen.
 */

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type FullscreenDocument = Document & {
  webkitExitFullscreen?: () => Promise<void> | void;
  webkitFullscreenElement?: Element | null;
};

export function useFullscreen() {
  const [supported, setSupported] = useState(false);
  const [active, setActive] = useState(false);

  useEffect(() => {
    const element = document.documentElement as FullscreenElement;
    const doc = document as FullscreenDocument;

    // One subscribe-and-sync, the same shape the media query hook and the
    // particle systems use. Both values are read from the browser rather than
    // remembered, so leaving fullscreen by a system gesture or the Escape key
    // does not leave the button lying about the state.
    const sync = () => {
      setSupported(
        typeof element.requestFullscreen === "function" ||
          typeof element.webkitRequestFullscreen === "function",
      );
      setActive(Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement));
    };

    sync();
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);

    return () => {
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("webkitfullscreenchange", sync);
    };
  }, []);

  /**
   * Must be called from a user gesture; browsers refuse otherwise.
   *
   * It deliberately does NOT lock the orientation. Locking is only permitted while
   * fullscreen and never works on iOS anyway, so it could not replace the rotate
   * card, and it would have applied on a tablet too, where holding the thing
   * upright is a perfectly good way to play. A lock that solves nothing on phones
   * and takes something away on tablets is not worth having.
   */
  const toggle = useCallback(async () => {
    const element = document.documentElement as FullscreenElement;
    const doc = document as FullscreenDocument;
    const isActive = Boolean(
      doc.fullscreenElement ?? doc.webkitFullscreenElement,
    );

    try {
      if (isActive) {
        await (doc.exitFullscreen?.() ?? doc.webkitExitFullscreen?.());
        return;
      }

      await (element.requestFullscreen?.() ??
        element.webkitRequestFullscreen?.());
    } catch {
      // A refused fullscreen request is not worth breaking the game over.
    }
  }, []);

  return { supported, active, toggle };
}
