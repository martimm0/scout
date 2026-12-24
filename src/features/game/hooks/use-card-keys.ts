"use client";

import { useEffect, type RefObject } from "react";
import { typingIn } from "./use-key";

const PRESS = new Set(["Space", "Enter", "NumpadEnter"]);

/**
 * A card worked from the keyboard. It opens with its main (first) button
 * selected; ↑ and ↓ move between its buttons, a number presses the button with
 * that number, and Enter presses the selected one, as it does any button. Esc
 * stays the card's own. A new `step` (the next question) selects the first
 * button again.
 *
 * A Space or Enter still held from before the card opened presses nothing:
 * landing is a key, and the same press must not also choose for you.
 */
export function useCardKeys(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean,
  step?: string | number,
) {
  useEffect(() => {
    const card = ref.current;

    if (!enabled || !card) {
      return;
    }

    const buttons = () => [...card.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];

    if (!card.contains(document.activeElement)) {
      buttons()[0]?.focus({ preventScroll: true });
    }

    const fresh = new Set<string>();

    const onDown = (event: KeyboardEvent) => {
      if (PRESS.has(event.code)) {
        if (event.repeat) {
          event.preventDefault();

          return;
        }

        fresh.add(event.code);
      }

      if (event.altKey || event.ctrlKey || event.metaKey || typingIn(event.target)) {
        return;
      }

      const list = buttons();
      const at = list.indexOf(document.activeElement as HTMLButtonElement);

      if (event.code === "ArrowDown" || event.code === "ArrowUp") {
        event.preventDefault();

        const step = event.code === "ArrowDown" ? 1 : -1;

        list[(at + step + list.length) % list.length]?.focus();

        return;
      }

      const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code);
      const button = digit && !event.shiftKey ? list[Number(digit[1]) - 1] : undefined;

      if (button) {
        event.preventDefault();
        button.click();
      }
    };

    const onUp = (event: KeyboardEvent) => {
      if (PRESS.has(event.code) && !fresh.has(event.code)) {
        event.preventDefault();
      }

      fresh.delete(event.code);
    };

    window.addEventListener("keydown", onDown, true);
    window.addEventListener("keyup", onUp, true);

    return () => {
      window.removeEventListener("keydown", onDown, true);
      window.removeEventListener("keyup", onUp, true);
    };
  }, [enabled, ref, step]);
}
