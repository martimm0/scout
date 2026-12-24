"use client";

import { useEffect, useState, type ReactNode } from "react";

import { useGameStore } from "../state/game-store";
import { keyFor, useKeyMap, type KeyMap } from "../state/key-map";
import styles from "./key-hints.module.css";

type HintId = "read" | "esc" | "photo" | "rain" | "dance";

/** In the order they are offered when more than one is due. */
const ORDER: HintId[] = ["read", "esc", "photo", "rain", "dance"];

function copy(id: HintId, map: KeyMap): ReactNode {
  const key = (action: Parameters<typeof keyFor>[1]) => <kbd>{keyFor(map, action)}</kbd>;

  switch (id) {
    case "read":
      return <>{key("read")} reads this one&apos;s full entry.</>;
    case "esc":
      return (
        <>
          <kbd>Esc</kbd> gives you the mouse back.
        </>
      );
    case "photo":
      return <>{key("photo")} takes a photograph for your journal.</>;
    case "rain":
      return <>Rain slows a bare bee. {key("raincoat")} puts the raincoat on or off.</>;
    case "dance":
      return (
        <>
          {key("dance")} dances. {key("greet")} turns the bee to look at you.
        </>
      );
  }
}

const STORAGE_KEY = "scout-key-hints";
const SHOW_MS = 6000;
/** A breath between two hints, so they read as two things and not a stream. */
const REST_MS = 4000;
/** Enough finds that the player has the hang of it and can be shown a flourish. */
const DANCE_AFTER = 3;

function readSeen(): HintId[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];

    return Array.isArray(parsed) ? parsed.filter((id): id is HintId => ORDER.includes(id)) : [];
  } catch {
    return [];
  }
}

function writeSeen(seen: HintId[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seen));
  } catch {
    // No storage: the hint may come round again, which is harmless.
  }
}

/**
 * A key, taught the first time it matters.
 *
 * The Controls panel used to list twelve keys to somebody who had not yet found
 * a flower. Now it lists the five a first flight needs, and each of the others
 * is said once, at the moment it is useful: R on the first landing, Esc the
 * first time the park takes the mouse, P after the first pollination, C in the
 * first rain, and the dance once flying has stopped being the hard part.
 *
 * Kept per device rather than in the save, because it is about the keyboard in
 * front of you. Not on touch, where the pad's buttons say what they do, and not
 * during the first flight, whose card is the only thing talking.
 */
export function KeyHints({
  busy,
  coaching,
  raining,
}: {
  /** Something has the screen: a landing menu, a minigame, a quiz. */
  busy: boolean;
  coaching: boolean;
  raining: boolean;
}) {
  const landed = useGameStore((state) => state.ui.landedOn !== null);
  const keyMap = useKeyMap();
  const pollinated = useGameStore((state) =>
    Object.values(state.pollinatedPlants).some(Boolean),
  );
  const discovered = useGameStore(
    (state) => Object.values(state.discoveredPlants).filter(Boolean).length,
  );

  // Read once, on the client. The first render never shows a hint (nothing
  // is due before the park is up), so the server's empty answer matches it.
  const [seen, setSeen] = useState<HintId[] | null>(() =>
    typeof window === "undefined" ? null : readSeen(),
  );
  const [locked, setLocked] = useState(false);
  const [current, setCurrent] = useState<HintId | null>(null);
  const [resting, setResting] = useState(false);

  useEffect(() => {
    const onLock = () => setLocked(document.pointerLockElement !== null);

    document.addEventListener("pointerlockchange", onLock);

    return () => document.removeEventListener("pointerlockchange", onLock);
  }, []);

  useEffect(() => {
    if (seen) {
      writeSeen(seen);
    }
  }, [seen]);

  if (seen && !current && !resting && !coaching) {
    const due: Record<HintId, boolean> = {
      // Said over the landing menu, which is when R is any use.
      read: landed,
      esc: locked && !busy,
      photo: pollinated && !busy,
      rain: raining && !busy,
      dance: discovered >= DANCE_AFTER && !busy,
    };
    const next = ORDER.find((id) => due[id] && !seen.includes(id));

    // Adjusting state while rendering, the documented way: React re-runs this
    // render with it before anything is committed.
    if (next) {
      setSeen([...seen, next]);
      setCurrent(next);
    }
  }

  useEffect(() => {
    if (!current) {
      return;
    }

    const hide = window.setTimeout(() => {
      setCurrent(null);
      setResting(true);
    }, SHOW_MS);

    return () => window.clearTimeout(hide);
  }, [current]);

  useEffect(() => {
    if (!resting) {
      return;
    }

    const rest = window.setTimeout(() => setResting(false), REST_MS);

    return () => window.clearTimeout(rest);
  }, [resting]);

  // A read hint outlives its landing by no more than the landing.
  const shown = current === "read" && !landed ? null : current;

  return (
    <div aria-live="polite" className={styles.wrap}>
      {shown ? (
        <p className={styles.hint} data-hint={shown}>
          {copy(shown, keyMap)}
        </p>
      ) : null}
    </div>
  );
}
