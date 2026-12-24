import type { GameState } from "./game-store";
import { mergeMarks, type Mark } from "../world/marks";
import { mergeSeedlings } from "../world/seedlings";

/**
 * The part of the game state that is the save: what the client pushes, what
 * the route stores, and what the merge folds together.
 *
 * Its own module, with no "use client" and nothing that touches the browser,
 * because the route merges with it too.
 */
export type SaveFields = Pick<
  GameState,
  | "pollinator"
  | "discoveredPlants"
  | "discoveredFungi"
  | "unlockedParks"
  | "quizPassed"
  | "seenPhases"
  | "seenSeasons"
  | "seenWeather"
  | "winterKnown"
  | "signsFound"
  | "signsDone"
  | "pollinatedPlants"
  | "seedlings"
  | "marks"
  | "unlockedMapAreas"
  | "unlockedBadges"
  | "unlockedJournalEntries"
  | "stats"
  | "tutorialSeen"
>;

const RECORDS = [
  "discoveredPlants",
  "discoveredFungi",
  "unlockedParks",
  "quizPassed",
  "seenPhases",
  "seenSeasons",
  "seenWeather",
  "winterKnown",
  "signsFound",
  "signsDone",
  "pollinatedPlants",
  "unlockedMapAreas",
  "unlockedBadges",
  "unlockedJournalEntries",
] as const;

const MAX_STAT = 1_000_000_000;

const STATS = [
  "pollinationAttempts",
  "pollinationSuccesses",
  "streak",
  "bestStreak",
  "quizzesTaken",
  "quizzesPassed",
  "questionsCorrect",
] as const;

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/**
 * Any stored or posted save, made whole.
 *
 * The client's own state is always complete; a row is not. Rows from before a
 * field existed lack it, and the route takes JSON from the network, where a
 * `marks` of `"x"` or a `null` inside it would throw out of the merge as a 500.
 * Every field comes back the right shape, empty where it was missing or wrong,
 * and an empty field is exactly what a union ignores.
 */
export function completeSave(raw: unknown): SaveFields {
  const save = isObject(raw) ? raw : {};
  const stats = isObject(save.stats) ? save.stats : {};
  const records = Object.fromEntries(
    RECORDS.map((field) => [field, isObject(save[field]) ? save[field] : {}]),
  ) as Pick<SaveFields, (typeof RECORDS)[number]>;

  return {
    ...records,
    pollinator: (isObject(save.pollinator)
      ? save.pollinator
      : {}) as SaveFields["pollinator"],
    seedlings: (isObject(save.seedlings)
      ? Object.fromEntries(
          Object.entries(save.seedlings).filter(
            ([, seedling]) =>
              isObject(seedling) && typeof seedling.at === "number",
          ),
        )
      : {}) as SaveFields["seedlings"],
    marks: (Array.isArray(save.marks)
      ? save.marks.filter(
          (mark): mark is Mark =>
            isObject(mark) &&
            typeof mark.at === "number" &&
            typeof mark.x === "number" &&
            typeof mark.z === "number",
        )
      : []) as Mark[],
    stats: Object.fromEntries(
      STATS.map((field) => {
        const value = Number(stats[field]);

        // Counts: whole, not negative, and nowhere near the limits of the
        // database columns and sums that read them.
        return [
          field,
          Number.isFinite(value) ? Math.min(Math.max(Math.floor(value), 0), MAX_STAT) : 0,
        ];
      }),
    ) as SaveFields["stats"],
    tutorialSeen: save.tutorialSeen === true,
  };
}

/**
 * Merge a cloud save into the local store. Progress only goes up, so it is a
 * union. It runs on the client at sign-in and on the route for every incoming
 * save, so an older device cannot write over the account. Exported so the suite
 * can hand the real function a hostile save (driving the UI never ran it).
 */
function newerBee(
  local: GameState["pollinator"],
  remote: Partial<GameState["pollinator"]> | undefined,
): GameState["pollinator"] {
  const localAt = Number(local?.chosenAt) || 0;
  const remoteAt = Number(remote?.chosenAt) || 0;

  return localAt > remoteAt
    ? { ...remote, ...local }
    : ({ ...local, ...remote } as GameState["pollinator"]);
}

export function mergeInto(local: SaveFields, remote: Partial<SaveFields>): SaveFields {
  /**
   * A real union: OR, not spread. `{ ...a, ...b }` is "b wins", and the route
   * stores any object under its ceiling, so a row with `{ trillium: false }` would
   * have un-found a trillium.
   */
  const union = (
    a: Record<string, boolean>,
    b: Record<string, boolean> | undefined,
  ) => {
    const merged: Record<string, boolean> = { ...a };

    for (const [key, value] of Object.entries(b ?? {})) {
      merged[key] = Boolean(value) || Boolean(merged[key]);
    }

    return merged;
  };

  return {
    // MERGED over local, not `remote ?? local`: an empty object is truthy, and a
    // partial row once replaced the whole bee and crashed the voxel builder. And the
    // newer CHOICE wins by `chosenAt` (incoming if neither is stamped), or a device
    // open since before a rename put the old name back.
    pollinator: newerBee(
      local.pollinator,
      remote.pollinator as Partial<GameState["pollinator"]> | undefined,
    ),
    discoveredPlants: union(local.discoveredPlants, remote.discoveredPlants),
    discoveredFungi: union(local.discoveredFungi, remote.discoveredFungi),
    // A park you have earned on any device is earned. Union, never intersect.
    unlockedParks: union(local.unlockedParks, remote.unlockedParks),
    quizPassed: union(local.quizPassed, remote.quizPassed),
    seenPhases: union(local.seenPhases, remote.seenPhases),
    seenSeasons: union(local.seenSeasons, remote.seenSeasons),
    seenWeather: union(local.seenWeather, remote.seenWeather),
    winterKnown: union(local.winterKnown, remote.winterKnown),
    signsFound: union(local.signsFound, remote.signsFound),
    signsDone: union(local.signsDone, remote.signsDone),
    pollinatedPlants: union(local.pollinatedPlants, remote.pollinatedPlants),
    /**
     * Seed set on any device is seed set, and it keeps the EARLIER date.
     *
     * The rules live in `mergeSeedlings` rather than here, and they used to
     * live here, inline, which is how the cap got lost: this spread local over
     * remote and returned it, so two devices each sitting at the limit merged
     * to twice the limit and syncing was itself the way around the bound.
     */
    seedlings: mergeSeedlings(local.seedlings, remote.seedlings),
    /**
     * Marks are merged by spot and kept newest-first, then capped.
     *
     * Not monotonic like everything else here, and deliberately: a mark is
     * about where the forage is NOW, so it expires, and a union that never
     * dropped anything would hand a player back every pin they had ever
     * dropped on two devices. `mergeMarks` sorts by when each was danced
     * before it dedupes and caps; see it for why folding through `addMark`,
     * which this used to do, turned the record upside down.
     */
    // Both sides guarded: the suite hands this a half-built save on purpose,
    // and a spread of anything that is not an array throws.
    marks: mergeMarks(
      Array.isArray(local.marks) ? local.marks : [],
      Array.isArray(remote.marks) ? remote.marks : [],
      Date.now(),
    ),
    unlockedMapAreas: union(local.unlockedMapAreas, remote.unlockedMapAreas),
    unlockedBadges: union(local.unlockedBadges, remote.unlockedBadges),
    unlockedJournalEntries: union(
      local.unlockedJournalEntries,
      remote.unlockedJournalEntries,
    ),
    stats: {
      pollinationAttempts: Math.max(
        local.stats.pollinationAttempts,
        remote.stats?.pollinationAttempts ?? 0,
      ),
      pollinationSuccesses: Math.max(
        local.stats.pollinationSuccesses,
        remote.stats?.pollinationSuccesses ?? 0,
      ),
      streak: local.stats.streak,
      bestStreak: Math.max(local.stats.bestStreak, remote.stats?.bestStreak ?? 0),
      quizzesTaken: Math.max(
        local.stats.quizzesTaken,
        remote.stats?.quizzesTaken ?? 0,
      ),
      quizzesPassed: Math.max(
        local.stats.quizzesPassed,
        remote.stats?.quizzesPassed ?? 0,
      ),
      questionsCorrect: Math.max(
        local.stats.questionsCorrect,
        remote.stats?.questionsCorrect ?? 0,
      ),
    },
    tutorialSeen: local.tutorialSeen || Boolean(remote.tutorialSeen),
  };
}
