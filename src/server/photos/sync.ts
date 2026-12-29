import { DurableObject } from "cloudflare:workers";
import { AlbumError, downloadPhoto, readAlbum, type AlbumPhoto } from "./album";
import { deletePhotoFiles, savePhotoFiles } from "./files";
import { savedFingerprints, savePhoto } from "./store";

/** how many photos to save in one run. each takes about 5 seconds */
const PER_RUN = 3;

export interface SyncResult {
  inAlbum: number;
  saved: number;
  failed: number;
  /** still to do, including any that failed */
  waiting: number;
  /** photos in the album that we can't use */
  skipped: number;
}

/** copies photos from the iCloud album. there is only one, named "main" */
export class PhotoSync extends DurableObject<Env> {
  #running = false;

  /** returns null if a sync is already running, or if there's no album */
  async sync(): Promise<SyncResult | null> {
    if (this.#running || !this.env.ALBUM_LINK) return null;
    this.#running = true;
    try {
      const result = await this.#run(this.env.ALBUM_LINK);
      console.log("photo sync", result);
      return result;
    } catch (error) {
      console.error("photo sync failed:", explain(error));
      return null;
    } finally {
      this.#running = false;
    }
  }

  async #run(link: string): Promise<SyncResult> {
    const { photos, skipped } = await readAlbum(link);
    const saved = await savedFingerprints(this.env.DB);
    const changed = photos.filter(
      (photo) => saved.get(photo.id) !== photo.fingerprint,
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
        await this.#save(photo, saved);
        done++;
      } catch (error) {
        console.error("couldn't save a photo:", explain(error));
        failures[photo.fingerprint] = (failures[photo.fingerprint] ?? 0) + 1;
        await this.ctx.storage.put("failures", failures);
      }
    }
    return {
      inAlbum: photos.length,
      saved: done,
      failed: Math.min(queue.length, PER_RUN) - done,
      waiting: queue.length - done,
      skipped,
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

  async #save(photo: AlbumPhoto, saved: Map<string, string>) {
    const { id, fingerprint, takenAt } = photo;
    const size = await savePhotoFiles(
      this.env,
      fingerprint,
      await downloadPhoto(photo),
    );
    // goes after the files, so a photo is never listed without them
    await savePhoto(this.env.DB, { id, fingerprint, takenAt, ...size });

    // the old files of an edited photo could show what was cropped out. two
    // copies of the same photo share their files, so check nothing else uses them
    const old = saved.get(id);
    saved.set(id, fingerprint);
    if (old && ![...saved.values()].includes(old)) {
      await deletePhotoFiles(this.env, old);
    }
  }
}

/** our own messages are safe to log. others could include a private address */
function explain(error: unknown) {
  if (error instanceof AlbumError) return error.message;
  if (!(error instanceof Error)) return "unknown error";
  return "code" in error ? `${error.name} ${String(error.code)}` : error.name;
}
