import { sql } from "@vercel/postgres";

import { databaseConfigured } from "./env";

/**
 * The album, in Postgres beside everything else but in its own table: the save
 * is one JSONB row written whole on every autosave, and an album in it would
 * ship both ways each time. A capped album is under a megabyte, and `bytea` is
 * TOASTed out of line, so blob storage buys nothing here.
 *
 *  - **`bytea`, not base64 text**, which is a third larger forever.
 *  - **Its own endpoint**, so the browser can cache each image.
 *
 * Bytes go to Postgres as hex and come back as base64 via `decode()`/`encode()`,
 * because the serverless driver speaks HTTP and binary parameters are not worth
 * trusting with an album.
 */

/**
 * The album is full at fifty, and a full album REFUSES the photograph rather
 * than silently dropping the oldest: the player decides what to lose, after a
 * chance to download it.
 */
export const MAX_PHOTOS = 50;

/** A generous ceiling for a 720px JPEG, which really lands around 50KB. */
export const MAX_PHOTO_BYTES = 400_000;

export type PhotoMeta = {
  id: string;
  area: string;
  /** The park's clock at the moment of the shutter, e.g. "7:12 am". */
  clock: string;
  phase: string;
  takenAt: number;
};

let schemaReady = false;

async function ensureSchema() {
  if (schemaReady) {
    return;
  }

  await sql`
    CREATE TABLE IF NOT EXISTS player_photos (
      id       TEXT PRIMARY KEY,
      user_id  TEXT NOT NULL,
      area     TEXT NOT NULL,
      clock    TEXT NOT NULL,
      phase    TEXT NOT NULL,
      image    BYTEA NOT NULL,
      taken_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;

  // Every query here is "this player's photos, newest first".
  await sql`
    CREATE INDEX IF NOT EXISTS player_photos_by_owner
      ON player_photos (user_id, taken_at DESC)
  `;

  schemaReady = true;
}

export async function listPhotos(userId: string): Promise<PhotoMeta[]> {
  if (!databaseConfigured) {
    return [];
  }

  await ensureSchema();

  // Note what is NOT selected: the image. Listing the album must not drag a
  // megabyte of JPEG through the database and into a JSON response that only
  // needed the captions.
  const { rows } = await sql<{
    id: string;
    area: string;
    clock: string;
    phase: string;
    taken_at: Date;
  }>`
    SELECT id, area, clock, phase, taken_at
    FROM player_photos
    WHERE user_id = ${userId}
    ORDER BY taken_at DESC
  `;

  return rows.map((row) => ({
    id: row.id,
    area: row.area,
    clock: row.clock,
    phase: row.phase,
    takenAt: new Date(row.taken_at).getTime(),
  }));
}

export type SaveResult =
  | { ok: true }
  | { ok: false; reason: "album-full" | "gone" };

export async function savePhoto(
  userId: string,
  photo: Omit<PhotoMeta, "takenAt"> & { image: Buffer },
): Promise<SaveResult> {
  if (!databaseConfigured) {
    return { ok: true };
  }

  await ensureSchema();

  /**
   * The cap is checked in the insert, and again after it.
   *
   * In the insert, so the ordinary case is one statement. But each insert
   * counts only rows already committed, so two tabs, or two quick presses of P,
   * on forty-nine both saw room and both went in. So an insert that finds the
   * album over the cap once it is in takes itself back out. Two that land
   * together may both do that, which tells the player the album is full when
   * it has one place left: the safe way to be wrong.
   */
  const { rowCount } = await sql`
    INSERT INTO player_photos (id, user_id, area, clock, phase, image)
    SELECT
      ${photo.id},
      ${userId},
      ${photo.area},
      ${photo.clock},
      ${photo.phase},
      decode(${photo.image.toString("hex")}, 'hex')
    WHERE (
      SELECT count(*) FROM player_photos WHERE user_id = ${userId}
    ) < ${MAX_PHOTOS}
      AND NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE user_id = ${userId})
  `;

  if (rowCount === 1) {
    const { rows: count } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM player_photos WHERE user_id = ${userId}
    `;

    if ((count[0]?.n ?? 0) <= MAX_PHOTOS) {
      return { ok: true };
    }

    await sql`DELETE FROM player_photos WHERE id = ${photo.id}`;

    return { ok: false, reason: "album-full" };
  }

  const { rows } = await sql`
    SELECT 1 FROM deleted_accounts WHERE user_id = ${userId}
  `;

  return { ok: false, reason: rows.length ? "gone" : "album-full" };
}

/** The bytes, but only if they belong to the person asking. */
export async function getPhoto(
  userId: string,
  id: string,
): Promise<Buffer | null> {
  if (!databaseConfigured) {
    return null;
  }

  await ensureSchema();

  const { rows } = await sql<{ image: string }>`
    SELECT encode(image, 'base64') AS image
    FROM player_photos
    WHERE id = ${id} AND user_id = ${userId}
  `;

  if (!rows[0]) {
    return null;
  }

  return Buffer.from(rows[0].image, "base64");
}

export async function deletePhoto(userId: string, id: string) {
  if (!databaseConfigured) {
    return;
  }

  await ensureSchema();

  await sql`
    DELETE FROM player_photos WHERE id = ${id} AND user_id = ${userId}
  `;
}
