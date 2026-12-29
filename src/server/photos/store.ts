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
 * ones I've hidden, and ones that are no longer in the album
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
      WHERE alt_text IS NOT NULL AND removed_at IS NULL AND hidden = 0
      ORDER BY taken_at DESC, id`,
    )
    .all<Photo>();
  return results;
}

export interface SavedPhoto {
  id: string;
  fingerprint: string;
  /** when it left the album, or null if it's still there */
  removedAt: number | null;
  hidden: boolean;
}

/** every photo we've saved, including ones that recently left the album */
export async function savedPhotos(db: D1Database) {
  const { results } = await db
    .prepare(
      "SELECT id, fingerprint, removed_at AS removedAt, hidden FROM photos",
    )
    .all<Omit<SavedPhoto, "hidden"> & { hidden: number }>();
  return results.map((row) => ({ ...row, hidden: row.hidden === 1 }));
}

interface SyncedPhoto {
  id: string;
  fingerprint: string;
  width: number;
  height: number;
  takenAt: number;
}

/**
 * adds a photo, or updates one that was edited or has come back. it keeps its alt
 * text, but an edited photo's focal point needs another look in case it was cropped
 */
export async function savePhoto(db: D1Database, photo: SyncedPhoto) {
  // a photo that was taken out and added again gets a new ID, so look for one
  // with the same contents
  const comeBack = db
    .prepare(
      `UPDATE photos SET id = ?1
      WHERE id = (
        SELECT id FROM photos
        WHERE fingerprint = ?2 AND removed_at IS NOT NULL
        ORDER BY removed_at DESC LIMIT 1
      ) AND NOT EXISTS (SELECT 1 FROM photos WHERE id = ?1)`,
    )
    .bind(photo.id, photo.fingerprint);
  const save = db
    .prepare(
      `INSERT INTO photos (id, fingerprint, width, height, taken_at, synced_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET
        focal_needs_review =
          focal_needs_review OR photos.fingerprint <> excluded.fingerprint,
        fingerprint = excluded.fingerprint,
        width = excluded.width,
        height = excluded.height,
        taken_at = excluded.taken_at,
        synced_at = excluded.synced_at,
        removed_at = NULL`,
    )
    .bind(
      photo.id,
      photo.fingerprint,
      photo.width,
      photo.height,
      photo.takenAt,
      Date.now(),
    );
  await db.batch([comeBack, save]);
}

export async function markRemoved(db: D1Database, id: string) {
  await db
    .prepare("UPDATE photos SET removed_at = ? WHERE id = ?")
    .bind(Date.now(), id)
    .run();
}

export async function markHidden(db: D1Database, id: string, hidden: boolean) {
  await db
    .prepare("UPDATE photos SET hidden = ? WHERE id = ?")
    .bind(Number(hidden), id)
    .run();
}

export async function forgetPhoto(db: D1Database, id: string) {
  await db.prepare("DELETE FROM photos WHERE id = ?").bind(id).run();
}

/** a photo as the admin page sees it */
export interface AdminPhoto {
  id: string;
  fingerprint: string;
  width: number;
  height: number;
  altText: string | null;
  focalX: number;
  focalY: number;
  focalNeedsReview: boolean;
  hidden: boolean;
}

/** everything in the album. photos that still need alt text come first */
export async function listForAdmin(db: D1Database): Promise<AdminPhoto[]> {
  const { results } = await db
    .prepare(
      `SELECT
        id,
        fingerprint,
        width,
        height,
        alt_text AS altText,
        focal_x AS focalX,
        focal_y AS focalY,
        focal_needs_review AS focalNeedsReview,
        hidden
      FROM photos
      WHERE removed_at IS NULL
      ORDER BY alt_text IS NOT NULL, taken_at DESC, id`,
    )
    .all<
      Omit<AdminPhoto, "focalNeedsReview" | "hidden"> & {
        focalNeedsReview: number;
        hidden: number;
      }
    >();
  return results.map((row) => ({
    ...row,
    focalNeedsReview: row.focalNeedsReview === 1,
    hidden: row.hidden === 1,
  }));
}

export interface PhotoDetails {
  altText: string | null;
  focalX: number;
  focalY: number;
}

/** returns false if there's no such photo */
export async function saveDetails(
  db: D1Database,
  id: string,
  { altText, focalX, focalY }: PhotoDetails,
) {
  const { meta } = await db
    .prepare(
      `UPDATE photos
      SET alt_text = ?, focal_x = ?, focal_y = ?, focal_needs_review = 0
      WHERE id = ? AND removed_at IS NULL`,
    )
    .bind(altText, focalX, focalY, id)
    .run();
  return meta.changes > 0;
}
