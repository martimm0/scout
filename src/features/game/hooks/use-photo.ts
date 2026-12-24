"use client";

import { useCallback, useState, type RefObject } from "react";
import { playSound } from "../audio/sound";
import { keyboardIsTaken } from "../state/keyboard";
import { useKeyMap } from "../state/key-map";
import { MAX_PHOTOS, usePhotoStore } from "../state/photo-store";
import type { Daylight } from "../world/daylight";
import { still } from "../world/still";
import { useKey } from "./use-key";

const NOTICE_MS = 5200;

/**
 * The shutter, on P and the buttons. The canvas comes by ref (the preview modal
 * is a second canvas, so a query would grab the wrong one), and a capture works
 * only because the GL context keeps its drawing buffer.
 *
 * The flash is a promise that the picture was kept, so it waits for the album.
 */
export function usePhoto(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  area: string,
  daylight: Daylight,
) {
  const capturePhoto = usePhotoStore((state) => state.capture);
  const keyMap = useKeyMap();
  const [flashing, setFlashing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const takePhoto = useCallback(() => {
    const canvas = canvasRef.current;

    if (!canvas) {
      return;
    }

    // Downscaled: a full retina JPEG is most of a megabyte of base64.
    const width = 720;
    const ratio = canvas.clientHeight / (canvas.clientWidth || 1);
    const height = Math.max(1, Math.round(width * (ratio || 0.5625)));

    const scaled = document.createElement("canvas");
    scaled.width = width;
    scaled.height = height;

    const context = scaled.getContext("2d");

    if (!context) {
      return;
    }

    // On Ultra the kept picture is better than the frame on screen (`world/still.ts`).
    const restore = still.take?.();

    context.drawImage(canvas, 0, 0, width, height);
    restore?.();

    const say = (text: string) => {
      playSound("pollinateFail");
      setNotice(text);
      window.setTimeout(() => setNotice(null), NOTICE_MS);
    };

    void capturePhoto({
      src: scaled.toDataURL("image/jpeg", 0.72),
      area,
      clock: daylight.clock,
      phase: daylight.label,
    }).then((result) => {
      if (result === "album-full") {
        say(
          `Your album is full at ${MAX_PHOTOS}. Delete one in your journal to make room, and download it first if you want to keep it.`,
        );

        return;
      }

      if (result === "signed-out" || result === "not-kept" || result === "no-room") {
        say(
          result === "signed-out"
            ? "That photograph was not kept. Photographs live in your account, and you are not signed in."
            : result === "no-room"
              ? "That photograph was not kept. This browser has no room left for it, so delete one in your journal to make some."
              : "That photograph was not kept. The album could not be reached, so try again in a moment.",
        );

        return;
      }

      playSound("ui");
      setFlashing(true);
      window.setTimeout(() => setFlashing(false), 240);
    });
  }, [area, canvasRef, capturePhoto, daylight.clock, daylight.label]);

  // Not while a popover has the keyboard: P during a quiz photographed the quiz.
  useKey(keyMap.photo, (event) => {
    if (event.repeat || keyboardIsTaken()) {
      return false;
    }

    takePhoto();
  });

  return { takePhoto, flashing, notice };
}
