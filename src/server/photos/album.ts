import * as z from "zod";

// reads an iCloud shared album through its public link. Apple doesn't document
// this, so every reply is checked before we trust it.

const HOST = "https://ckdatabasews.icloud.com";
const DATABASE = "database/1/com.apple.photos.cloud/production";
const PAGE_SIZE = 100;
const MAX_PAGES = 20;
/** the most Cloudflare Images accepts */
const MAX_BYTES = 20_000_000;

/** the versions of a photo we can use, as Apple names them */
const VERSIONS = ["Original", "JPEGFull", "JPEGMed"];
const FILE_TYPES = [
  "public.heic",
  "public.jpeg",
  "public.png",
  "org.webmproject.webp",
];
// we ask for these and nothing else, so we never receive a photo's location
const FIELDS = [
  "masterRef",
  "assetDate",
  "duration",
  "adjustmentType",
  ...VERSIONS.flatMap((name) =>
    ["Res", "FileType", "Width", "Height"].map((part) => `res${name}${part}`),
  ),
];

/** something about the album went wrong. its message never includes the link */
export class AlbumError extends Error {}

export interface AlbumPhoto {
  id: string;
  /** changes whenever the photo is edited, and is safe to use in an address */
  fingerprint: string;
  takenAt: number;
  /** only works for about 15 minutes */
  url: string;
  bytes: number;
}

export interface Album {
  photos: AlbumPhoto[];
  /** the ID of everything in the album, even what we can't use */
  ids: Set<string>;
  /** photos we couldn't use, such as ones that are still uploading */
  skipped: number;
}

const albumReply = z.object({
  results: z.tuple([
    z.object({
      zoneID: z.looseObject({ zoneName: z.string() }),
      anonymousPublicAccess: z.object({
        token: z.string().min(1),
        databasePartition: z.string().optional(),
      }),
    }),
  ]),
});

const record = z.object({
  recordName: z.string().min(1),
  recordType: z.string(),
  fields: z.record(z.string(), z.object({ value: z.unknown() })).default({}),
});
type AlbumRecord = z.infer<typeof record>;

const pageReply = z.object({ records: z.array(record) });

const details = z.object({
  masterRef: z.object({ recordName: z.string() }),
  assetDate: z.number().int(),
  duration: z.number().default(0),
  adjustmentType: z.string().optional(),
});

const version = z.object({
  type: z.enum(FILE_TYPES),
  width: z.number().positive(),
  height: z.number().positive(),
  file: z.object({
    downloadURL: z.string(),
    fileChecksum: z.string().min(1),
    size: z.number().positive().max(MAX_BYTES),
  }),
});

function albumKey(link: string) {
  const url = URL.parse(link.trim());
  const key = url?.pathname.match(
    /^\/shared\/album\/([0-9A-Za-z_-]{20,40})\/?$/,
  )?.[1];
  if (!key || url.protocol !== "https:" || !isApple(url)) {
    throw new AlbumError("the album link isn't an iCloud shared album");
  }
  return key;
}

function isApple({ hostname }: URL) {
  return [".icloud.com", ".icloud-content.com"].some((end) =>
    hostname.endsWith(end),
  );
}

function appleUrl(address: string) {
  const url = URL.parse(address);
  if (url?.protocol !== "https:" || !isApple(url)) {
    throw new AlbumError("Apple sent an address that isn't Apple's");
  }
  return url;
}

async function ask<Reply extends z.ZodType>(
  url: string,
  body: object,
  reply: Reply,
): Promise<z.output<Reply>> {
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    // the original error could include the address, which holds a token
    throw new AlbumError("couldn't reach iCloud");
  }
  if (!response.ok) {
    throw new AlbumError(`iCloud answered with ${response.status}`);
  }
  const result = reply.safeParse(await response.json().catch(() => null));
  if (!result.success) {
    const where = result.error.issues[0]?.path.join(".") || "the whole reply";
    throw new AlbumError(`iCloud's reply has changed: ${where}`);
  }
  return result.data;
}

async function openAlbum(link: string) {
  const { results } = await ask(
    `${HOST}/${DATABASE}/public/records/resolve?remapEnums=true`,
    { shortGUIDs: [{ value: albumKey(link) }] },
    albumReply,
  );
  const [{ zoneID, anonymousPublicAccess: access }] = results;
  const { origin } = appleUrl(access.databasePartition ?? HOST);
  const token = encodeURIComponent(access.token);
  return {
    zoneID,
    url: `${origin}/${DATABASE}/shared/records/query?remapEnums=true&publicAccessAuthToken=${token}`,
  };
}

/** every record in the album. fails rather than return only part of it */
async function readRecords(link: string) {
  const { url, zoneID } = await openAlbum(link);
  const records = new Map<string, AlbumRecord>();
  let start = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const reply = await ask(
      url,
      {
        query: {
          recordType: "CPLAssetAndMasterByAssetDateWithoutHiddenOrDeleted",
          filterBy: [
            {
              fieldName: "startRank",
              comparator: "EQUALS",
              fieldValue: { type: "INT64", value: start },
            },
            {
              fieldName: "direction",
              comparator: "EQUALS",
              fieldValue: { type: "STRING", value: "ASCENDING" },
            },
          ],
        },
        resultsLimit: PAGE_SIZE,
        zoneID,
        desiredKeys: FIELDS,
      },
      pageReply,
    );
    const photos = reply.records.filter(isPhoto);
    if (photos.length === 0) return records;
    if (photos.some((photo) => records.has(photo.recordName))) {
      throw new AlbumError("iCloud sent the same photos twice");
    }
    for (const item of reply.records) records.set(item.recordName, item);
    start += photos.length;
  }
  throw new AlbumError("the album is too big to read");
}

function isPhoto({ recordType }: AlbumRecord) {
  return recordType === "CPLAsset";
}

function valuesOf({ fields }: AlbumRecord) {
  return Object.fromEntries(
    Object.entries(fields).map(([name, field]) => [name, field.value]),
  );
}

/** the versions of a photo that are there and that we can use */
function versionsIn(item: AlbumRecord) {
  const values = valuesOf(item);
  return VERSIONS.flatMap((name) => {
    const result = version.safeParse({
      type: values[`res${name}FileType`],
      width: values[`res${name}Width`],
      height: values[`res${name}Height`],
      file: values[`res${name}Res`],
    });
    return result.success ? [result.data] : [];
  });
}

/** Apple's checksums can contain "/", "+" and "=", which break addresses */
function safeName(checksum: string) {
  return checksum.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export async function readAlbum(link: string): Promise<Album> {
  const records = await readRecords(link);
  const items = [...records.values()].filter(isPhoto);
  const photos: AlbumPhoto[] = [];
  let skipped = 0;

  for (const item of items) {
    const info = details.safeParse(valuesOf(item));
    const original = records.get(info.data?.masterRef.recordName ?? "");
    if (!info.success || !original) {
      skipped++;
      continue;
    }
    // the site doesn't show videos. a Live Photo counts as a photo
    if (info.data.duration > 0) continue;

    // edits are saved next to the original. an edited photo must never fall
    // back to its original, because that would show what was cropped out
    const edits = versionsIn(item);
    const edited = edits.length > 0 || info.data.adjustmentType !== undefined;
    const [best] = (edited ? edits : versionsIn(original)).sort(
      (a, b) => b.width * b.height - a.width * a.height,
    );
    if (!best) {
      skipped++;
      continue;
    }
    photos.push({
      id: item.recordName,
      fingerprint: safeName(best.file.fileChecksum),
      takenAt: info.data.assetDate,
      url: best.file.downloadURL.replace("${f}", encodeURIComponent(best.type)),
      bytes: best.file.size,
    });
  }
  if (photos.length === 0 && skipped > 0) {
    throw new AlbumError("none of the album's photos could be read");
  }
  return {
    photos,
    ids: new Set(items.map((item) => item.recordName)),
    skipped,
  };
}

export async function downloadPhoto({ url, bytes }: AlbumPhoto) {
  const address = appleUrl(url);
  let photo;
  try {
    const response = await fetch(address, {
      signal: AbortSignal.timeout(60_000),
    });
    photo = response.ok ? await response.arrayBuffer() : undefined;
  } catch {
    photo = undefined;
  }
  if (photo?.byteLength !== bytes) {
    throw new AlbumError("a photo didn't download properly");
  }
  return photo;
}
