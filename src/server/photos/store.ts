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
