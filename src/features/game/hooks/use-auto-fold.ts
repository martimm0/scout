"use client";

import { useEffect, useState, type FocusEvent, type PointerEvent } from "react";

import { useGameStore, type PanelId } from "../state/game-store";

/** How long a panel stays open, untouched, before it folds itself away. */
const FOLD_AFTER_MS = 8000;

/**
 * A HUD panel that folds to its header a few seconds after opening, unless
 * pinned. It waits while a mouse is over it or keyboard focus is inside (not a
 * tap, whose focus lingers and held phone panels open for good). `defaultOpen`
 * is followed until the player touches the panel, and may change (folded during
 * the first flight).
 */
export function useAutoFold(id: PanelId, defaultOpen: boolean) {
  const pinned = useGameStore((state) => state.settings.pinnedPanels?.[id] === true);
  const updateSettings = useGameStore((state) => state.updateSettings);

  // null until the player (or the timer) decides, then their choice.
  const [choice, setChoice] = useState<boolean | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const held = hovered || focused;
  // Bumped on every open, so reopening restarts the countdown.
  const [openedAt, setOpenedAt] = useState(0);

  const open = pinned || (choice ?? defaultOpen);

  useEffect(() => {
    if (!open || pinned || held) {
      return;
    }

    const timer = window.setTimeout(() => setChoice(false), FOLD_AFTER_MS);

    return () => window.clearTimeout(timer);
  }, [open, pinned, held, openedAt]);

  const setPinned = (next: boolean) => {
    const current = useGameStore.getState().settings.pinnedPanels ?? {};
    updateSettings({ pinnedPanels: { ...current, [id]: next } });
  };

  return {
    open,
    pinned,
    toggle: () => {
      if (open) {
        // Folding a pinned panel is asking it to stay folded.
        if (pinned) {
          setPinned(false);
        }
        setChoice(false);
      } else {
        setChoice(true);
        setOpenedAt(Date.now());
      }
    },
    togglePin: () => {
      // Unpinning leaves it open, with the full count to read it by.
      setChoice(true);
      setOpenedAt(Date.now());
      setPinned(!pinned);
    },
    holdProps: {
      onPointerEnter: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType !== "touch") {
          setHovered(true);
        }
      },
      onPointerLeave: () => setHovered(false),
      onFocus: (event: FocusEvent<HTMLElement>) => {
        if (event.target.matches(":focus-visible")) {
          setFocused(true);
        }
      },
      onBlur: (event: FocusEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setFocused(false);
        }
      },
    },
  };
}
