import type { Plant } from "../../data/plants";

/**
 * The contract between the shell and a game. The shell owns the scrim, panel,
 * name, instruction, clock, timer bar, resolve and outcome; a game owns its
 * playfield, inputs and hint.
 *
 *  - **No `progress` prop**: it would re-render the board every frame. A game
 *    that needs the clock reads `deadline`.
 *  - **`reportScore` writes a ref**, never state, and is stable.
 *  - **`finishEarly` takes the score**, so a click before commit does not
 *    resolve on a stale reported value.
 */
export type MinigameProps = {
  plant: Plant;
  /**
   * Seconds the round runs for.
   *
   * A plain number rather than a `performance.now()` deadline, because a
   * deadline forces every game that wants the duration to call
   * `performance.now()` during render to recover it, which is impure and which
   * the linter rightly refuses. A game that wants a clock starts one in an
   * effect, where reading the time is fine.
   */
  duration: number;
  /**
   * The give-up question is on screen. The game stays mounted under it, so
   * "Keep going" carries on where it was; a game with its own clock or loop
   * stops it while this is true. It used to be unmounted, and coming back
   * dealt a fresh board, which was a free reroll of a round going badly.
   */
  paused?: boolean;
  /** The latest score, 0 to 1. Call whenever it changes. */
  reportScore: (score: number) => void;
  /**
   * Genuine completion: every pair found, every word made. Resolves immediately
   * rather than waiting the clock out. Idempotent.
   */
  finishEarly: (score: number) => void;
  /**
   * Somebody else is working this same flower (absent when solo). `finds` are
   * opaque tokens the room passes around without knowing their meaning. Memory and
   * anagram share progress; the seeds game does not, because pooling a dodge would
   * make your outcome depend on a stranger's reflexes (rule 3).
   */
  shared?: {
    finds: string[];
    found: (token: string) => void;
  };
};
