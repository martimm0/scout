"use client";

import { useEffect, useRef } from "react";

import { keyboardIsTaken } from "../state/keyboard";

/**
 * The number keys open and close the folding cards, in the order they sit on
 * screen: down the left side (Field Notes, Parks, Scout Stats), then Controls.
 */
export const PANEL_KEYS = {
  fieldNotes: "1",
  parks: "2",
  stats: "3",
  controls: "4",
} as const;

export type PanelKeyId = keyof typeof PANEL_KEYS;

/** A text box, where a 3 is a 3. */
function typingIn(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.matches("input, textarea, select"))
  );
}

/**
 * Toggle a card from its number key. Not while something else has the keyboard
 * (a popover, the party chat), not with a modifier held, and not on auto-repeat,
 * so holding the key does not flap the card open and shut.
 */
export function usePanelKey(panel: PanelKeyId, toggle: () => void, enabled = true) {
  const toggleRef = useRef(toggle);

  useEffect(() => {
    toggleRef.current = toggle;
  });

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const digit = PANEL_KEYS[panel];

    const onKey = (event: KeyboardEvent) => {
      if (event.code !== `Digit${digit}` && event.code !== `Numpad${digit}`) {
        return;
      }

      if (
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        typingIn(event.target) ||
        keyboardIsTaken()
      ) {
        return;
      }

      event.preventDefault();
      toggleRef.current();
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [panel, enabled]);
}
