"use client";

import { useGameStore, type Settings } from "./game-store";

/**
 * The keyboard, in one table. The flight loop, the Controls list, the key
 * hints, the first flight and the "Land" prompt all read it, so what the
 * screen says can never disagree with what the keys do.
 *
 * Standard is the default for everybody: Space climbs and E lands, the way
 * most browser and PC games put "up" and "use". Classic is the layout the game
 * started with, kept for anyone who learned it.
 */
export type ControlScheme = "standard" | "classic";

export type KeyAction =
  | "forward"
  | "back"
  | "left"
  | "right"
  | "climb"
  | "dive"
  | "boost"
  | "land"
  | "read"
  | "greet"
  | "dance"
  | "raincoat"
  | "photo"
  | "tiltUp"
  | "tiltDown"
  | "resetView"
  | "cycle"
  | "steer";

export type KeyMap = Record<KeyAction, readonly string[]>;

const SHARED = {
  forward: ["ArrowUp", "KeyW"],
  back: ["ArrowDown", "KeyS"],
  left: ["ArrowLeft", "KeyA"],
  right: ["ArrowRight", "KeyD"],
  boost: ["ShiftLeft", "ShiftRight"],
  read: ["KeyR"],
  greet: ["KeyF"],
  dance: ["KeyG"],
  photo: ["KeyP"],
  tiltUp: ["PageUp"],
  tiltDown: ["PageDown"],
  resetView: ["Home"],
  cycle: ["Tab"],
  steer: ["Enter", "NumpadEnter"],
} as const;

export const KEY_MAPS: Record<ControlScheme, KeyMap> = {
  standard: { ...SHARED, climb: ["Space"], dive: ["KeyC"], land: ["KeyE"], raincoat: ["KeyL"] },
  classic: {
    ...SHARED,
    climb: ["KeyE"],
    dive: ["KeyQ"],
    land: ["Space"],
    raincoat: ["KeyL", "KeyC"],
  },
};

export const CONTROL_SCHEMES: Record<ControlScheme, string> = {
  standard: "Standard",
  classic: "Classic",
};

export function schemeOf(settings: Pick<Settings, "controls">): ControlScheme {
  return settings.controls === "classic" ? "classic" : "standard";
}

/** The map in force right now, for handlers and the frame loop. */
export function keysNow(): KeyMap {
  return KEY_MAPS[schemeOf(useGameStore.getState().settings)];
}

export function useKeyMap(): KeyMap {
  return KEY_MAPS[useGameStore((state) => schemeOf(state.settings))];
}

const NAMES: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  ShiftLeft: "Shift",
  ShiftRight: "Shift",
  PageUp: "Page Up",
  PageDown: "Page Down",
  NumpadEnter: "Enter",
};

/** "KeyE" reads as "E", "Space" as "Space", "ArrowUp" as "↑". */
export function keyName(code: string) {
  return NAMES[code] ?? code.replace(/^(Key|Digit)/, "");
}

/** The first key for an action, as a person would name it. */
export function keyFor(map: KeyMap, action: KeyAction) {
  return keyName(map[action][0]);
}

export function isKey(map: KeyMap, action: KeyAction, code: string) {
  return map[action].includes(code);
}

/** Every code the park flies on, so the page does not scroll or jump on them. */
export function flightCodes(map: KeyMap) {
  return new Set(
    (Object.keys(map) as KeyAction[])
      .filter((action) => action !== "cycle" && action !== "steer")
      .flatMap((action) => map[action]),
  );
}
