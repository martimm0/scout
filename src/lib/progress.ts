import { sql } from "@vercel/postgres";

import { completeSave, mergeInto } from "@/features/game/state/merge";

import { databaseConfigured } from "./env";

/**
 * The save file: booleans keyed by id and small counters, a few hundred bytes
 * of JSON with nothing to migrate when a plant or badge is added. One JSONB
 * column, not tables: we never query across players and always read and write
 * the whole document.
 */

/**
 * The largest save worth accepting, in bytes. Measured: a save with every field
 * at its limit is about 31.5 KB (two thirds seedlings), and this is eight times
 * that. Without it any account could store megabytes in its row.
 */
export const MAX_PROGRESS_BYTES = 256_000;

export type SavedProgress = {
  pollinator: Record<string, unknown>;
  discoveredPlants: Record<string, boolean>;
  discoveredFungi: Record<string, boolean>;
  unlockedParks: Record<string, boolean>;
  quizPassed: Record<string, boolean>;
  seenPhases: Record<string, boolean>;
  seenSeasons: Record<string, boolean>;
  seenWeather: Record<string, boolean>;
  winterKnown: Record<string, boolean>;
  signsFound: Record<string, boolean>;
  signsDone: Record<string, boolean>;
  pollinatedPlants: Record<string, boolean>;
  unlockedMapAreas: Record<string, boolean>;
  unlockedBadges: Record<string, boolean>;
  unlockedJournalEntries: Record<string, boolean>;
  stats: {
    pollinationAttempts: number;
    pollinationSuccesses: number;
    streak: number;
    bestStreak: number;
    quizzesTaken: number;
    quizzesPassed: number;
    questionsCorrect: number;
  };
  tutorialSeen: boolean;
  /**
   * The account the save belongs to. Stamped by the route from the session,
   * never taken from the payload; optional because every row written before
   * owners existed has none.
   */
  owner?: string;
  /**
   * The account's last admin reset that this save knows about. Sent by the
   * client, compared by the route, never stored: the account holds the truth.
   */
  resetAt?: number;
  /** Wall-clock of the last write. Not used to settle anything any more. */
  savedAt: number;
};

let schemaReady = false;

/**
 * Create the table on first use.
 *
 * One table, one row per player. Doing this lazily rather than in a migration
 * step keeps a fresh deploy to "set the env vars and go", and `IF NOT EXISTS`
 * makes it safe to run on every cold start.
 */
async function ensureSchema() {
  if (schemaReady) {
    return;
  }

  await sql`
    CREATE TABLE IF NOT EXISTS player_progress (
      user_id    TEXT PRIMARY KEY,
      progress   JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;

  schemaReady = true;
}

export async function loadProgress(
  userId: string,
): Promise<SavedProgress | null> {
  if (!databaseConfigured) {
    return null;
  }

  await ensureSchema();

  const { rows } = await sql<{ progress: SavedProgress }>`
    SELECT progress FROM player_progress WHERE user_id = ${userId}
  `;

  return rows[0]?.progress ?? null;
}

/**
 * Fold a save into the row, never over it. Last write wins let a phone open
 * since before the laptop's find write its older copy over the account; progress
 * only goes up, so the server keeps the union through the client's `mergeInto`.
 * The bee is replaced, not unioned (the incoming choice is newer), and the
 * streak is the sender's.
 *
 * Read, merge, and write only if `updated_at` has not moved, else go round
 * again, or two saves landing together drop one's find. The size ceiling applies
 * to the stored union, not just each request.
 */
export async function saveProgress(
  userId: string,
  incoming: unknown,
  stamp: { owner: string; savedAt: number },
  declaredResetAt = 0,
): Promise<"ok" | "too-big" | "gone" | "reset-since"> {
  if (!databaseConfigured) {
    return "ok";
  }

  await ensureSchema();

  const next = completeSave(incoming);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { rows } = await sql<{ progress: unknown; version: string }>`
      SELECT progress, updated_at::text AS version
      FROM player_progress WHERE user_id = ${userId}
    `;
    const current = rows[0];

    const merged = current
      ? mergeInto(completeSave(current.progress), next)
      : next;
    const document = JSON.stringify({
      ...merged,
      stats: { ...merged.stats, streak: next.stats.streak },
      ...stamp,
    });

    if (new TextEncoder().encode(document).length > MAX_PROGRESS_BYTES) {
      return "too-big";
    }

    const { rowCount } = current
      ? await sql`
          UPDATE player_progress
          SET progress = ${document}::jsonb, updated_at = clock_timestamp()
          WHERE user_id = ${userId} AND updated_at::text = ${current.version}
        `
      : /**
         * A new row only for an account that is still there and has not been
         * reset since this save was made, decided in the same statement.
         *
         * The route checks both first, for a clear answer, but a check and a
         * write are two round trips: a reset or a delete landing between them
         * removed the row, and this insert put the whole old save back.
         */
        await sql`
          INSERT INTO player_progress (user_id, progress, updated_at)
          SELECT ${userId}, ${document}::jsonb, clock_timestamp()
          WHERE NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE user_id = ${userId})
            AND COALESCE(
              (SELECT progress_reset_at FROM accounts WHERE user_id = ${userId}),
              0
            ) <= ${declaredResetAt}
          ON CONFLICT (user_id) DO NOTHING
        `;

    if (rowCount) {
      return "ok";
    }

    if (!current) {
      const { rows: why } = await sql<{ gone: boolean; reset: boolean }>`
        SELECT
          EXISTS (SELECT 1 FROM deleted_accounts WHERE user_id = ${userId}) AS gone,
          COALESCE(
            (SELECT progress_reset_at FROM accounts WHERE user_id = ${userId}),
            0
          ) > ${declaredResetAt} AS reset
      `;

      if (why[0]?.gone) {
        return "gone";
      }

      if (why[0]?.reset) {
        return "reset-since";
      }
    }
  }

  throw new Error("save-contended");
}
