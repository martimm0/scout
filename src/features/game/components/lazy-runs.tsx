"use client";

import { lazy, Suspense, useEffect, useState, type ComponentProps } from "react";
import { PLANTS_BY_ID } from "../data/plants";
import { useGameStore } from "../state/game-store";
import { usePartyStore } from "../state/party-store";
import type { Weather } from "../world/weather";

/**
 * What most flights never open, kept out of the first load: the quiz (and its
 * trivia), the winter question, the sign tasks, the minigames, the party games
 * and Ultra's post-processing. The wrappers here are tiny and eager, and only
 * decide whether to show; the body behind each arrives on its own.
 *
 * `usePrefetchRuns` fetches every body once the park is idle, so the first
 * landing, quiz or round opens as quickly as it always did.
 */
const load = {
  quiz: () => import("./quiz"),
  winterId: () => import("./winter-id"),
  signTask: () => import("./sign-task"),
  minigame: () => import("./pollination-minigame"),
  partyGames: () => import("./party-games"),
  ultra: () => import("./ultra-pipeline"),
};

const QuizRun = lazy(() => load.quiz().then((module) => ({ default: module.QuizRun })));
const WinterIdRun = lazy(() =>
  load.winterId().then((module) => ({ default: module.WinterIdRun })),
);
const SignTaskRun = lazy(() =>
  load.signTask().then((module) => ({ default: module.SignTaskRun })),
);
const MinigameRun = lazy(() =>
  load.minigame().then((module) => ({ default: module.MinigameRun })),
);
const PartyGamesPanel = lazy(() =>
  load.partyGames().then((module) => ({ default: module.PartyGames })),
);
const UltraPipelineBody = lazy(() =>
  load.ultra().then((module) => ({ default: module.UltraPipeline })),
);

export function usePrefetchRuns() {
  useEffect(() => {
    const fetchAll = () => {
      for (const fetchOne of Object.values(load)) {
        void fetchOne();
      }
    };

    // Safari has no requestIdleCallback.
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(fetchAll, { timeout: 4000 });

      return () => window.cancelIdleCallback(id);
    }

    const id = setTimeout(fetchAll, 2000);

    return () => clearTimeout(id);
  }, []);
}

/** Keyed, so every attempt starts from a clean component rather than a pile of reset effects. */
export function Quiz() {
  const ref = useGameStore((state) => state.ui.quiz);

  return ref ? (
    <Suspense fallback={null}>
      <QuizRun key={ref.key} refSpecies={ref} />
    </Suspense>
  ) : null;
}

export function WinterId() {
  const ref = useGameStore((state) => state.ui.winterId);

  return ref ? (
    <Suspense fallback={null}>
      <WinterIdRun key={ref.key} plantId={ref.id} />
    </Suspense>
  ) : null;
}

export function SignTask({
  clockIsReal,
  owlCalling,
  weather,
}: {
  /** The real clock, not `?hour=`: only that earns the night pellet. */
  clockIsReal: boolean;
  owlCalling: boolean;
  weather: Weather;
}) {
  const ref = useGameStore((state) => state.ui.signTask);

  return ref ? (
    <Suspense fallback={null}>
      <SignTaskRun
        clockIsReal={clockIsReal}
        instanceKey={ref.key}
        key={ref.key}
        owlCalling={owlCalling}
        signId={ref.id}
        weather={weather}
      />
    </Suspense>
  ) : null;
}

/** Keyed on the plant, so every attempt starts clean. */
export function PollinationMinigame() {
  const plantId = useGameStore((state) => state.ui.minigamePlantId);
  const instance = useGameStore((state) => state.ui.minigameInstance);
  const plant = plantId ? PLANTS_BY_ID.get(plantId) : undefined;

  return plant ? (
    <Suspense fallback={null}>
      <MinigameRun key={plant.id} instance={instance} plant={plant} />
    </Suspense>
  ) : null;
}

/**
 * Mounted from the first time you are in a party, and kept: the panel hides
 * itself while the connection drops, and must still be open when it comes back.
 */
export function PartyGames() {
  const inParty = usePartyStore((state) => state.status === "in" && Boolean(state.party));
  const [joined, setJoined] = useState(false);

  if (inParty && !joined) {
    setJoined(true);
  }

  return joined ? (
    <Suspense fallback={null}>
      <PartyGamesPanel />
    </Suspense>
  ) : null;
}

/** Ultra's post-processing, only at Ultra. Inside the GL root. */
export function UltraPipeline(props: ComponentProps<typeof UltraPipelineBody>) {
  return (
    <Suspense fallback={null}>
      <UltraPipelineBody {...props} />
    </Suspense>
  );
}
