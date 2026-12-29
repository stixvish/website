import { DurableObject } from "cloudflare:workers";
import {
  AlbumError,
  downloadPhoto,
  readAlbum,
  type Album,
  type AlbumPhoto,
} from "./album";
import {
  deletePrivateCopy,
  deletePublicFiles,
  restorePublicFiles,
  savePhotoFiles,
} from "./files";
import {
  forgetPhoto,
  markHidden,
  markRemoved,
  savedPhotos,
  savePhoto,
  type SavedPhoto,
} from "./store";

/** how many photos to save in one run. each takes about 5 seconds */
const PER_RUN = 3;
/** how long to keep the details of a photo that left the album */
const KEEP_FOR = 30 * 24 * 60 * 60 * 1000;

export interface SyncResult {
  inAlbum: number;
  saved: number;
  failed: number;
  /** still to do, including any that failed */
  waiting: number;
  /** photos in the album that we can't use */
  skipped: number;
  /** left the album, so they're off the site */
  removed: number;
  /** left the album 30 days ago, so their details are gone too */
  forgotten: number;
}

/** copies photos from the iCloud album. there is only one, named "main" */
export class PhotoSync extends DurableObject<Env> {
  #running = false;
  #lastJob: Promise<unknown> = Promise.resolve();

  /** returns null if a sync is already running, or if there's no album */
  async sync(): Promise<SyncResult | null> {
    if (this.#running || !this.env.ALBUM_LINK) return null;
    this.#running = true;
    try {
      const result = await this.#inTurn(() =>
        this.#run(this.env.ALBUM_LINK ?? ""),
      );
      console.log("photo sync", result);
      return result;
    } catch (error) {
      console.error("photo sync failed:", explain(error));
      return null;
    } finally {
      this.#running = false;
    }
  }

  /** hides a photo or shows it again. returns false if there's no such photo */
  async setHidden(id: string, hidden: boolean): Promise<boolean> {
    return this.#inTurn(async () => {
      const saved = await savedPhotos(this.env.DB);
      const photo = saved.find((row) => row.id === id && !row.removedAt);
      if (!photo) return false;
      if (hidden) {
        // off the site first, then the files. if this fails halfway, hiding it
        // again finishes the job
        await markHidden(this.env.DB, id, true);
        const others = saved.filter((row) => row.id !== id);
        if (!isUsed(photo.fingerprint, others.filter(isPublic))) {
          await deletePublicFiles(this.env, photo.fingerprint);
        }
      } else if (photo.hidden) {
        await restorePublicFiles(this.env, photo.fingerprint);
        await markHidden(this.env.DB, id, false);
      }
      return true;
    });
  }

  /** runs jobs one at a time, so hiding a photo can't collide with a sync */
  #inTurn<Result>(job: () => Promise<Result>): Promise<Result> {
    const result = this.#lastJob.then(job, job);
    this.#lastJob = result.catch(() => undefined);
    return result;
  }

  async #run(link: string): Promise<SyncResult> {
    // fails unless it reads the whole album, so nothing below can mistake a bad
    // connection for a deleted photo
    const album = await readAlbum(link);
    // goes first, so a photo that was taken out and added again is recognised
    const deleted = await this.#deleteMissing(album);
    const added = await this.#addChanged(album);
    return {
      inAlbum: album.photos.length,
      skipped: album.skipped,
      ...added,
      ...deleted,
    };
  }

  async #deleteMissing({ ids }: Album) {
    const saved = await savedPhotos(this.env.DB);
    const showing = saved.filter((photo) => photo.removedAt === null);
    const missing = showing.filter((photo) => !ids.has(photo.id));

    if (missing.length * 2 > showing.length) {
      console.error(
        `photo sync paused deleting: ${missing.length} of ${showing.length} photos are missing`,
      );
      return { removed: 0, forgotten: 0 };
    }

    // files always go before the row that names them. if something fails halfway,
    // the row is still there and the next run tries again
    let remaining = showing;
    for (const photo of missing) {
      remaining = remaining.filter(({ id }) => id !== photo.id);
      if (!isUsed(photo.fingerprint, remaining.filter(isPublic))) {
        await deletePublicFiles(this.env, photo.fingerprint);
      }
      await markRemoved(this.env.DB, photo.id);
    }

    const expired = saved.filter(
      ({ id, removedAt }) =>
        removedAt !== null && removedAt < Date.now() - KEEP_FOR && !ids.has(id),
    );
    let kept = saved;
    for (const photo of expired) {
      kept = kept.filter(({ id }) => id !== photo.id);
      if (!isUsed(photo.fingerprint, kept)) {
        await deletePrivateCopy(this.env, photo.fingerprint);
      }
      await forgetPhoto(this.env.DB, photo.id);
    }
    return { removed: missing.length, forgotten: expired.length };
  }

  async #addChanged({ photos }: Album) {
    const saved = await savedPhotos(this.env.DB);
    const showing = new Map(
      saved
        .filter((photo) => photo.removedAt === null)
        .map((photo) => [photo.id, photo.fingerprint]),
    );
    const changed = photos.filter(
      (photo) => showing.get(photo.id) !== photo.fingerprint,
    );

    // photos that keep failing go last, so they can't hold up the others
    const failures = await this.#failures(changed);
    const queue = changed.toSorted(
      (a, b) =>
        (failures[a.fingerprint] ?? 0) - (failures[b.fingerprint] ?? 0) ||
        b.takenAt - a.takenAt,
    );

    let done = 0;
    for (const photo of queue.slice(0, PER_RUN)) {
      try {
        await this.#save(photo);
        done++;
      } catch (error) {
        console.error("couldn't save a photo:", explain(error));
        failures[photo.fingerprint] = (failures[photo.fingerprint] ?? 0) + 1;
        await this.ctx.storage.put("failures", failures);
      }
    }
    return {
      saved: done,
      failed: Math.min(queue.length, PER_RUN) - done,
      waiting: queue.length - done,
    };
  }

  /** how often each waiting photo has failed. forgets ones that are done */
  async #failures(waiting: AlbumPhoto[]) {
    const failures =
      (await this.ctx.storage.get<Record<string, number>>("failures")) ?? {};
    const names = new Set(waiting.map((photo) => photo.fingerprint));
    return Object.fromEntries(
      Object.entries(failures).filter(([name]) => names.has(name)),
    );
  }

  async #save(photo: AlbumPhoto) {
    const { id, fingerprint, takenAt } = photo;
    const before = await savedPhotos(this.env.DB);
    // a photo that comes back with a new ID stays hidden if it was hidden before
    const known =
      before.find((row) => row.id === id) ??
      before.find((row) => row.fingerprint === fingerprint && row.removedAt);
    const size = await savePhotoFiles(
      this.env,
      fingerprint,
      await downloadPhoto(photo),
      known?.hidden ?? false,
    );
    // goes after the files, so a photo is never listed without them
    await savePhoto(this.env.DB, { id, fingerprint, takenAt, ...size });

    // the old files of an edited photo could show what was cropped out
    const old = before.find((row) => row.id === id)?.fingerprint;
    if (old && old !== fingerprint) {
      const others = before.filter((row) => row.id !== id);
      if (!isUsed(old, others.filter(isPublic))) {
        await deletePublicFiles(this.env, old);
      }
      if (!isUsed(old, others)) await deletePrivateCopy(this.env, old);
    }
  }
}

/** whether a photo's files should be public */
function isPublic({ removedAt, hidden }: SavedPhoto) {
  return removedAt === null && !hidden;
}

/** two copies of the same photo share their files */
function isUsed(fingerprint: string, photos: SavedPhoto[]) {
  return photos.some((photo) => photo.fingerprint === fingerprint);
}

/** our own messages are safe to log. others could include a private address */
function explain(error: unknown) {
  if (error instanceof AlbumError) return error.message;
  if (!(error instanceof Error)) return "unknown error";
  return "code" in error ? `${error.name} ${String(error.code)}` : error.name;
}
