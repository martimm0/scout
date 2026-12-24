"use client";

import { useMemo, useRef, useState } from "react";

import { playSound } from "../audio/sound";
import { PLANTS_BY_ID } from "../data/plants";
import { useGameStore } from "../state/game-store";
import { activePark } from "../world/terrain";
import { winterEvidence, winterOptions } from "../world/winter";
import styles from "./quiz.module.css";
import { useKey } from "../hooks/use-key";
import { useCardKeys } from "../hooks/use-card-keys";

/**
 * Name it from its winter form: the shape, height and place left once flowers
 * and leaves are gone, which is how winter identification really works.
 * `winterEvidence` says out loud what is standing in front of you. Uses the
 * quiz's stylesheet: the same shape of thing.
 */
export function WinterIdRun({ plantId }: { plantId: string }) {
  const endWinterId = useGameStore((state) => state.endWinterId);
  const recordWinterId = useGameStore((state) => state.recordWinterId);
  // The park being flown, which a party or `?park=` can make a different one
  // from the save's. Asking with the save's offered a Schenley plant among
  // Frick ones, and dropped its "Standing in the" clue.
  const park = activePark().id;

  const plant = PLANTS_BY_ID.get(plantId);

  const options = useMemo(
    () => (plant ? winterOptions(plant, park) : []),
    [plant, park],
  );
  const evidence = useMemo(
    () => (plant ? winterEvidence(plant, park) : []),
    [plant, park],
  );

  const [picked, setPicked] = useState<string | null>(null);

  /**
   * Escape leaves, the way it leaves every other popover in the game.
   *
   * Without this the only way out of the question was to answer it. The panel has
   * no close button until it has been answered and `inputSuspended` counts it, so
   * a player who opened it meaning to go and look the plant up first was held in a
   * frozen park until they guessed. Leaving records nothing; the stalk is still
   * standing there and will ask again.
   */
  useKey("Escape", endWinterId);

  const cardRef = useRef<HTMLElement>(null);

  useCardKeys(cardRef, Boolean(plant), picked === null ? "asking" : "answered");

  if (!plant) {
    return null;
  }

  const answered = picked !== null;
  const right = picked === plant.id;

  const choose = (id: string) => {
    if (answered) {
      return;
    }

    setPicked(id);

    if (id === plant.id) {
      recordWinterId(plant.id);
      playSound("discover");
    } else {
      playSound("pollinateFail");
    }
  };

  return (
    <div className={styles.scrim} role="presentation">
      <section
        aria-label="Name it from its winter form"
        aria-modal="true"
        className={styles.card}
        ref={cardRef}
        role="dialog"
      >
        <p className={styles.eyebrow}>Winter form</p>
        <p className={styles.question}>
          Nothing in flower, nothing in leaf. What is standing here?
        </p>

        <div className={styles.because}>
          {evidence.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>

        <div className={styles.options}>
          {options.map((option) => (
            <button
              className={styles.option}
              data-state={
                !answered
                  ? undefined
                  : option.id === plant.id
                    ? "right"
                    : option.id === picked
                      ? "wrong"
                      : "muted"
              }
              disabled={answered}
              key={option.id}
              onClick={() => choose(option.id)}
              type="button"
            >
              {option.commonName}
            </button>
          ))}
        </div>

        {answered ? (
          <>
            <div className={styles.result} data-passed={String(right)}>
              <p className={styles.name}>
                {right ? "That is the one." : plant.commonName}
              </p>
              <p className={styles.resultNote}>
                {right
                  ? "Named from a bare stalk, which is the harder half of knowing a plant."
                  : "Not this time. It keeps standing there all winter, so you can come back and try it again."}
              </p>
            </div>
            <button
              className={styles.primary}
              onClick={endWinterId}
              type="button"
            >
              Done
            </button>
          </>
        ) : null}
      </section>
    </div>
  );
}
