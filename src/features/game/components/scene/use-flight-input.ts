"use client";

import { useEffect, useRef } from "react";
import { useGameStore } from "@/features/game/state/game-store";
import { clamp } from "@/lib/math";
import { PLANTS_BY_ID } from "../../data/plants";
import { coarsePointerNow } from "../../hooks/use-media-query";
import { keyboardIsTaken } from "../../state/keyboard";
import { typingIn } from "../../hooks/use-key";
import { sendMark } from "../../state/party-client";
import { outingFlight } from "../../state/party-store";
import { flightCodes, isKey, keysNow } from "../../state/key-map";
import { MOUSE_SENSITIVITY, PITCH_MAX, PITCH_MIN, REST_PITCH, type GestureState } from "./flight";
import { cycleTarget } from "./nearest-find";

/**
 * A dance beside a flower marks it, for you and for the room: a bee dances to
 * tell the hive where the forage is. Shared by the key and the touch tray so
 * the two cannot drift apart. Plants only; a mushroom is not forage.
 */
export function danceMarksPatch() {
  const store = useGameStore.getState();
  const near = store.ui.nearby;

  // Not for a hider, whose column of light would give the hiding place away.
  if (near?.kind !== "plant" || near.x === undefined || outingFlight.hiding) {
    return;
  }

  const patch = {
    species: near.id,
    commonName: PLANTS_BY_ID.get(near.id)?.commonName ?? near.id,
    x: near.x,
    z: near.z ?? 0,
  };

  store.markPatch(patch);
  sendMark(patch);
}

/**
 * The nearest thing under the pointer that scrolls and has room to, or null
 * over the park. With the pointer locked the target is the canvas, the park.
 */
function scrollerUnder(target: EventTarget | null): Element | null {
  for (
    let node = target instanceof Element ? target : null;
    node && node !== document.body;
    node = node.parentElement
  ) {
    if (node.scrollHeight > node.clientHeight + 1) {
      const overflow = getComputedStyle(node).overflowY;

      if (overflow === "auto" || overflow === "scroll") {
        return node;
      }
    }
  }

  return null;
}

/** True while a card, entry, minigame or quiz is over the park. */
function somethingOpen() {
  const ui = useGameStore.getState().ui;

  return Boolean(
    ui.activeEntry || ui.minigamePlantId || ui.landedOn || ui.quiz || ui.landedSign || ui.signTask,
  );
}

/**
 * The keyboard, mouse and wheel, for flying. Everything it writes is a ref the
 * frame loop reads; nothing here re-renders.
 *
 * One yaw for everything: where you look, where the bee points and where it
 * flies. The mouse and the turn keys both turn it.
 */
export function useFlightInput(canvas: HTMLCanvasElement | undefined, raining: boolean) {
  const keys = useRef(new Set<string>());
  const gesture = useRef<GestureState>({ kind: "none", time: 0 });
  const yaw = useRef(0);
  const pitch = useRef(REST_PITCH);
  const scrollAltitude = useRef(0);
  // Read by a handler registered once.
  const rainingRef = useRef(raining);

  useEffect(() => {
    rainingRef.current = raining;
  }, [raining]);

  useEffect(() => {
    /** Last pointer position: WebKit only fills movementX while the pointer is locked. */
    let lastPointer: { x: number; y: number } | null = null;

    const handleKeyDown = (event: KeyboardEvent) => {
      // `event.code`, the physical key, so other layouts and modifiers work.
      const code = event.code;

      // Escape first and always: it is how the popovers close.
      if (code === "Escape") {
        const store = useGameStore.getState();

        store.closeEntry();

        // Following a trail is flying, so nothing else hears the Escape that means "stop".
        if (store.ui.followingTrail && !store.ui.landedSign && !store.ui.signTask) {
          store.stopFollowing();
        }

        return;
      }

      // A popover or a text box owns the keyboard: typing must type, and P must
      // not photograph a quiz.
      if (keyboardIsTaken() || typingIn(event.target)) {
        return;
      }

      const map = keysNow();

      if (flightCodes(map).has(code)) {
        event.preventDefault();
      }

      // Tab picks the next find in reach, but only over the park and only when
      // there is a choice: otherwise it moves focus through the page, as it should.
      if (isKey(map, "cycle", code) && !event.shiftKey) {
        const overPark = event.target === document.body || event.target === canvas;

        if (overPark && cycleTarget()) {
          event.preventDefault();
        }
      }

      if (isKey(map, "resetView", code)) {
        pitch.current = REST_PITCH;
      }

      // Gestures: not on auto-repeat, and not over one already running.
      const greet = isKey(map, "greet", code);

      if ((greet || isKey(map, "dance", code)) && !event.repeat && gesture.current.kind === "none") {
        gesture.current = { kind: greet ? "greet" : "dance", time: 0 };

        if (!greet) {
          danceMarksPatch();
        }
      }

      // The raincoat, only while there is rain to wear it in.
      if (isKey(map, "raincoat", code) && !event.repeat && rainingRef.current) {
        useGameStore.getState().toggleRaincoat();
      }

      // Landing on whatever you are beside, and the card asks what to do.
      if (isKey(map, "land", code) && !event.repeat) {
        const store = useGameStore.getState();
        const { landedOn, minigamePlantId, nearby, quiz, activeEntry } = store.ui;

        if (nearby && !landedOn && !minigamePlantId && !quiz && !activeEntry) {
          document.exitPointerLock();
          store.land(nearby);
        } else if (!nearby && store.ui.nearbySign && !landedOn && !activeEntry) {
          document.exitPointerLock();
          store.landSign(store.ui.nearbySign);
        }
      }

      // Reading opens the entry without landing.
      if (isKey(map, "read", code) && !event.repeat) {
        const store = useGameStore.getState();
        const nearby = store.ui.nearby;

        if (nearby && !store.ui.activeEntry) {
          document.exitPointerLock();
          store.openEntry(nearby);
        }
      }

      keys.current.add(code);
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      keys.current.delete(event.code);
    };

    // Losing focus mid-press would strand the key held forever.
    const releaseAll = () => {
      keys.current.clear();
    };

    const handleMouseMove = (event: MouseEvent) => {
      // Plain movement over the park looks; movement over the HUD does not.
      const locked = document.pointerLockElement === canvas;

      if (!locked && event.target !== canvas) {
        lastPointer = null;

        return;
      }

      if (somethingOpen()) {
        return;
      }

      let deltaX: number;
      let deltaY: number;

      if (locked) {
        deltaX = event.movementX;
        deltaY = event.movementY;
      } else {
        deltaX = lastPointer ? event.clientX - lastPointer.x : 0;
        deltaY = lastPointer ? event.clientY - lastPointer.y : 0;
        lastPointer = { x: event.clientX, y: event.clientY };
      }

      // Forward is (sin y, 0, -cos y), so moving right must ADD to yaw. Positive
      // pitch tips the view down, so pushing the mouse forward looks up.
      yaw.current += deltaX * MOUSE_SENSITIVITY;
      pitch.current = clamp(pitch.current + deltaY * MOUSE_SENSITIVITY, PITCH_MIN, PITCH_MAX);
    };

    const handleWheel = (event: WheelEvent) => {
      if (keyboardIsTaken()) {
        return;
      }

      // A wheel over a list scrolls the list, and is swallowed at its end so
      // the page under the park does not scroll instead.
      const list = scrollerUnder(event.target);

      if (list) {
        const room =
          event.deltaY > 0
            ? list.scrollHeight - list.clientHeight - list.scrollTop
            : list.scrollTop;

        if (room < 1) {
          event.preventDefault();
        }

        return;
      }

      event.preventDefault();
      scrollAltitude.current += clamp(-event.deltaY * 0.006, -1, 1);
    };

    const handleCanvasClick = () => {
      // Pointer lock is a mouse idea, and not while landed: the card needs a cursor.
      if (coarsePointerNow()) {
        return;
      }

      const ui = useGameStore.getState().ui;

      if (ui.landedOn || ui.landedSign || ui.signTask) {
        return;
      }

      // Chrome refuses a lock asked for too soon after Esc, or in a frame, by
      // rejecting; Safari returns nothing. Either way the mouse still looks.
      if (document.pointerLockElement === null && canvas) {
        Promise.resolve(canvas.requestPointerLock()).catch(() => {});
      }
    };

    // Switching delta source: drop the anchor, or the next move jumps.
    const handlePointerLockChange = () => {
      lastPointer = null;
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", releaseAll);
    document.addEventListener("visibilitychange", releaseAll);
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("wheel", handleWheel, { passive: false });
    document.addEventListener("pointerlockchange", handlePointerLockChange);
    canvas?.addEventListener("click", handleCanvasClick);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", releaseAll);
      document.removeEventListener("visibilitychange", releaseAll);
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("wheel", handleWheel);
      document.removeEventListener("pointerlockchange", handlePointerLockChange);
      canvas?.removeEventListener("click", handleCanvasClick);
    };
  }, [canvas]);

  return { keys, gesture, yaw, pitch, scrollAltitude };
}
