"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { SignInButton } from "@/features/auth/components/sign-in-button";

import { useCoarsePointer } from "../hooks/use-media-query";
import { DEFAULT_POLLINATOR, useGameStore } from "../state/game-store";
import { answerFor, factOfTheDay, vocabulary, type Answer } from "../world/answers";
import { pittsburghDate, pittsburghHour } from "../world/daylight";
import { pittsburghMonth } from "../world/season";
import { ArCamera } from "./ar-camera";
import { CloudSyncBadge } from "./cloud-sync-badge";
import { PollinatorPreview } from "./pollinator-preview";
import styles from "./pocket.module.css";

/**
 * The bee you carry when you are not flying: one true thing a day about
 * something you found, a box to ask questions in, and a camera that stands your
 * pollinator on the table. Nothing decays (rule 3: a companion that is sad while
 * you work punishes work). Signed out it is the camera alone with the default
 * bee, as `/offline` asks nothing because it saves nothing.
 */

type Said = { id: number; question: string; answer: Answer };

/** Asks again once a minute, and whenever the page comes back to the screen. */
function subscribeToDay(onChange: () => void) {
  const timer = window.setInterval(onChange, 60_000);

  document.addEventListener("visibilitychange", onChange);

  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onChange);
  };
}

export function Pocket({
  authConfigured,
  signedIn,
}: {
  authConfigured: boolean;
  signedIn: boolean;
}) {
  // Pinch needs two fingers, so promising it to a laptop is a false line in
  // player copy. Same reason the save hint under a photo is gated.
  const touch = useCoarsePointer();
  const pollinator = useGameStore((state) => state.pollinator);
  const discoveredPlants = useGameStore((state) => state.discoveredPlants);
  const discoveredFungi = useGameStore((state) => state.discoveredFungi);
  const quizPassed = useGameStore((state) => state.quizPassed);
  const unlockedParks = useGameStore((state) => state.unlockedParks);
  const unlockedMapAreas = useGameStore((state) => state.unlockedMapAreas);

  const [asked, setAsked] = useState<Said[]>([]);
  const [question, setQuestion] = useState("");
  /**
   * The date is a client fact: the server's today can differ by a day around
   * midnight, so the card renders on hydration only (`getServerSnapshot` is
   * null). It subscribes, checking each minute and on return to the screen,
   * because an installed Pocket resumed next morning kept yesterday's fact.
   */
  const today = useSyncExternalStore(
    subscribeToDay,
    () => pittsburghDate(),
    () => null,
  );
  const nextId = useRef(0);

  const found = useMemo(
    () => ({ plants: discoveredPlants, fungi: discoveredFungi }),
    [discoveredPlants, discoveredFungi],
  );

  const knows = useMemo(
    () => vocabulary({ found, unlockedParks }),
    [found, unlockedParks],
  );

  const fact = useMemo(
    () =>
      today
        ? factOfTheDay({ date: today, found, quizPassed, unlockedParks, unlockedMapAreas })
        : null,
    [today, found, quizPassed, unlockedParks, unlockedMapAreas],
  );

  /**
   * Whose bee this is, not who is signed in. In local mode there is no sign-in and
   * the save in this browser is real, so keying on `signedIn` alone showed a lock
   * with no key anywhere on the site.
   */
  const yours = signedIn || !authConfigured;

  if (!yours) {
    return (
      <div className={styles.pocket}>
        <ArCamera badge pollinator={DEFAULT_POLLINATOR} />
        <p className={styles.note}>
          This is the bee the game comes with. Sign in and it will be yours, and
          it will answer questions about everything you have found.
        </p>
        <SignInButton />
      </div>
    );
  }

  const ask = (event: React.FormEvent) => {
    event.preventDefault();

    const text = question.trim();

    if (!text) {
      return;
    }

    nextId.current += 1;

    setAsked((was) => [
      {
        id: nextId.current,
        question: text,
        answer: answerFor({
          question: text,
          found,
          quizPassed,
          unlockedParks,
          unlockedMapAreas,
          pollinator,
          month: pittsburghMonth(),
          hour: pittsburghHour(),
        }),
      },
      ...was,
    ]);
    setQuestion("");
  };

  return (
    <div className={styles.pocket}>
      <section className={styles.bee}>
        <div className={styles.preview}>
          <PollinatorPreview pollinator={pollinator} />
        </div>
        <p className={styles.name}>{pollinator.name}</p>
        <Link className={styles.change} href="/customize">
          Change how it looks
        </Link>
        {/* Signed in, the save on this browser has to be checked against the
            account before it is talked about, as everywhere else that reads
            it. Signed out with accounts on, this page never reads it. */}
        {signedIn ? <CloudSyncBadge /> : null}
      </section>

      {fact ? (
        <section className={styles.fact}>
          <h2>Today</h2>
          <p data-fact={fact.id}>{fact.text}</p>
          {fact.wikipedia ? (
            <a href={fact.wikipedia} rel="noreferrer" target="_blank">
              Read more
            </a>
          ) : null}
        </section>
      ) : null}

      <section className={styles.asking}>
        <h2>Ask it something</h2>
        <form className={styles.form} onSubmit={ask}>
          <label className={styles.label} htmlFor="pocket-question">
            Your question
          </label>
          <input
            autoComplete="off"
            className={styles.input}
            id="pocket-question"
            onChange={(event) => setQuestion(event.target.value)}
            /**
             * A question it can always answer.
             *
             * This was "When does milkweed bloom?", which is a refusal for
             * anybody who has not met a milkweed and a request to disambiguate
             * for anybody who has met both. A placeholder that models a
             * question the box usually cannot answer teaches the wrong thing on
             * a first visit. Concepts are never gated, so this one works from
             * the first second of a new save.
             */
            placeholder="What is mutualism?"
            value={question}
          />
          <Button type="submit">Ask</Button>
        </form>

        {/*
          The scope, said out loud.

          It refuses questions about anything you have not found, and refuses
          them in the same words as a question it could not parse, because
          naming a species you have not met gives away that it is out there.
          That trade only works if the boundary is visible, so here it is.
        */}
        <p className={styles.knows}>
          It knows {knows.plants} {knows.plants === 1 ? "flower" : "flowers"},{" "}
          {knows.fungi} {knows.fungi === 1 ? "fungus" : "fungi"} and {knows.parks}{" "}
          {knows.parks === 1 ? "park" : "parks"} so far.
        </p>

        <ol aria-label="What you asked" className={styles.log} role="log">
          {asked.map((said) => (
            <li key={said.id}>
              <p className={styles.question}>{said.question}</p>
              <p className={styles.answer} data-answer={said.answer.id}>
                {said.answer.text}
              </p>
              {said.answer.wikipedia ? (
                <a href={said.answer.wikipedia} rel="noreferrer" target="_blank">
                  Read more
                </a>
              ) : null}
            </li>
          ))}
        </ol>
      </section>

      <section className={styles.camera}>
        <h2>Take it outside</h2>
        <p className={styles.lead}>
          Point the camera at something and your pollinator will stand in the
          frame. Drag to turn it{touch ? ", pinch to change its size" : ""}. The
          photo stays on this device.
        </p>
        <ArCamera badge={false} pollinator={pollinator} />
      </section>
    </div>
  );
}
