"use client";

import { useEffect } from "react";

import { SIGNS_BY_ID } from "../data/signs";
import { useGameStore } from "../state/game-store";
import type { Weather } from "../world/weather";
import styles from "./landing-menu.module.css";
import own from "./sign-card.module.css";

/**
 * Landed on a winter sign: what it is, and the one thing to do with it.
 *
 * The flower's landing card, cut down. A sign has no quiz, no entry and no
 * season to explain; it has a task, and you either do it or take off.
 */
export function SignCard({ weather }: { weather: Weather }) {
  const landed = useGameStore((state) => state.ui.landedSign);
  const takeOff = useGameStore((state) => state.takeOffSign);
  const start = useGameStore((state) => state.startSignTask);
  const done = useGameStore((state) =>
    landed ? Boolean(state.signsDone[landed.id]) : false,
  );

  useEffect(() => {
    if (!landed) {
      return;
    }

    const onKey = (event: KeyboardEvent) => {
      if (event.code === "Escape") {
        event.preventDefault();
        takeOff();
      }
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [landed, takeOff]);

  const sign = landed ? SIGNS_BY_ID.get(landed.id) : undefined;

  if (!landed || !sign) {
    return null;
  }

  const snowing = sign.id === "tracks" && weather.falling === "snow";

  return (
    <div className={styles.scrim} onClick={takeOff} role="presentation">
      <section
        aria-label={`Landed on ${sign.name}`}
        aria-modal="true"
        className={`${styles.card} ${own.card}`}
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <p className={`${styles.eyebrow} ${own.eyebrow}`}>Winter sign</p>
        <h2 className={styles.name}>{sign.name}</h2>
        <p className={styles.scientific}>
          {sign.scientificName
            ? `${sign.commonName}, ${sign.scientificName}`
            : sign.hook}
        </p>

        <div className={styles.actions}>
          <button
            autoFocus
            className={`${styles.primary} ${own.primary}`}
            onClick={() => start(landed)}
            type="button"
          >
            <span className={styles.actionTitle}>{sign.action.title}</span>
            <span className={styles.actionNote}>
              {snowing
                ? "It is still snowing, and the far end of the trail may already have filled in."
                : sign.action.note}
            </span>
          </button>

          {done ? (
            <p className={own.done}>
              You have read one of these before. The next one may say something
              different.
            </p>
          ) : null}
        </div>

        <footer className={styles.footer}>
          <button className={styles.leave} onClick={takeOff} type="button">
            Take off
          </button>
          <span className={styles.hint}>
            <kbd>Esc</kbd>
          </span>
        </footer>
      </section>
    </div>
  );
}

/**
 * Following a trail. Not a popover: you are flying, and this says what you are
 * doing and how to stop, the way a status line would.
 */
export function TrailPrompt() {
  const following = useGameStore((state) => state.ui.followingTrail);
  const stop = useGameStore((state) => state.stopFollowing);

  if (!following) {
    return null;
  }

  return (
    <div className={own.trail} role="status">
      <p>Follow the prints to where they end.</p>
      <button onClick={stop} type="button">
        Stop <kbd>Esc</kbd>
      </button>
    </div>
  );
}
