"use client";

import { keyboardIsTaken } from "../state/keyboard";
import { typingIn, useKey } from "./use-key";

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

/**
 * Toggle a card from its number key. Not while something else has the keyboard
 * (a popover, the party chat), not with a modifier held, and not on auto-repeat,
 * so holding the key does not flap the card open and shut. Not when a card's
 * own number key already took the press: its button may have just closed it.
 */
export function usePanelKey(panel: PanelKeyId, toggle: () => void, enabled = true) {
  const digit = PANEL_KEYS[panel];

  useKey(
    [`Digit${digit}`, `Numpad${digit}`],
    (event) => {
      if (
        event.repeat ||
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        typingIn(event.target) ||
        keyboardIsTaken()
      ) {
        return false;
      }

      toggle();
    },
    enabled,
  );
}
