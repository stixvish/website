// checks that the album can still be read, without saving anything:
// node scripts/check-album.ts
import process from "node:process";
import { createInterface } from "node:readline/promises";
import { downloadPhoto, readAlbum } from "../src/server/photos/album.ts";

const prompt = createInterface({
  input: process.stdin,
  output: process.stdout,
});
const link = await prompt.question("album link: ");
prompt.close();

try {
  const { photos, skipped } = await readAlbum(link);
  console.log(`${photos.length} photos can be used, ${skipped} can't`);
  const newest = photos.toSorted((a, b) => b.takenAt - a.takenAt)[0];
  if (newest) {
    await downloadPhoto(newest);
    console.log("the newest one downloads properly");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "unknown error");
  process.exitCode = 1;
}
