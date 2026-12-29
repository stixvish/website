export interface Photo {
  /** names the photo's files in storage */
  fingerprint: string;
  width: number;
  height: number;
  altText: string;
  focalX: number;
  focalY: number;
}

/**
 * the photos visitors can see, newest first. leaves out ones without alt text,
 * and ones that are no longer in the album
 */
export async function listPhotos(db: D1Database): Promise<Photo[]> {
  const { results } = await db
    .prepare(
      `SELECT
        fingerprint,
        width,
        height,
        alt_text AS altText,
        focal_x AS focalX,
        focal_y AS focalY
      FROM photos
      WHERE alt_text IS NOT NULL AND removed_at IS NULL
      ORDER BY taken_at DESC, id`,
    )
    .all<Photo>();
  return results;
}

/** the fingerprint of every photo we've saved, by its iCloud ID */
export async function savedFingerprints(db: D1Database) {
  const { results } = await db
    .prepare("SELECT id, fingerprint FROM photos")
    .all<{ id: string; fingerprint: string }>();
  return new Map(results.map((row) => [row.id, row.fingerprint]));
}

interface SyncedPhoto {
  id: string;
  fingerprint: string;
  width: number;
  height: number;
  takenAt: number;
}

/**
 * adds a photo, or updates one that was edited. an edit keeps its alt text, but
 * its focal point needs another look because the photo may have been cropped
 */
export async function savePhoto(db: D1Database, photo: SyncedPhoto) {
  await db
    .prepare(
      `INSERT INTO photos (id, fingerprint, width, height, taken_at, synced_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET
        fingerprint = excluded.fingerprint,
        width = excluded.width,
        height = excluded.height,
        taken_at = excluded.taken_at,
        synced_at = excluded.synced_at,
        focal_needs_review = 1`,
    )
    .bind(
      photo.id,
      photo.fingerprint,
      photo.width,
      photo.height,
      photo.takenAt,
      Date.now(),
    )
    .run();
}
