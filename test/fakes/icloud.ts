import { vi } from "vitest";

// a pretend iCloud. every ID, name and address in here is made up

export const LINK =
  "https://photos.icloud.com/shared/album/MADE-UP-ALBUM-KEY-123456";

/** a 60 x 40 photo that's saved sideways, so the right way up is 40 x 60 */
const JPEG =
  "/9j/4AAQSkZJRgABAQAAAQABAAD/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAoADwDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDlKKKK+uMAqW2/16/j/Koqltv9ev4/yrnxf8Cfo/yNsN/Gh6r8y7RRRXxR9eFFFFAFb7J/t/pR9k/2/wBKs0V3/wBqYr+f8F/kcP8AZ2G/l/F/5lb7J/t/pTo7fY4bfnHtU9FTPMcTOLjKWj8l/kVHAYeMlJR1Xm/8woooriOwKKKKACiiigAooooAKKKKACiiigD/2Q==";
const photoFile = Uint8Array.from(atob(JPEG), (char) => char.charCodeAt(0));

export interface FakePhoto {
  id: string;
  /** Apple's checksum for the original */
  original?: string;
  /** Apple's checksum for the edited version, if there is one */
  edit?: string;
  /** says it was edited, even if the edited version isn't there yet */
  adjusted?: boolean;
  takenAt?: number;
  duration?: number;
  broken?: boolean;
}

function version(name: string, checksum: string, broken = false) {
  return {
    [`res${name}FileType`]: { value: "public.jpeg" },
    [`res${name}Width`]: { value: 60 },
    [`res${name}Height`]: { value: 40 },
    [`res${name}Res`]: {
      value: {
        downloadURL: `https://cdn.icloud-content.com/${broken ? "broken" : checksum}/${"${f}"}`,
        fileChecksum: checksum,
        size: photoFile.length,
      },
    },
  };
}

function recordsFor(photo: FakePhoto) {
  return [
    {
      recordName: photo.id,
      recordType: "CPLAsset",
      fields: {
        masterRef: { value: { recordName: `${photo.id}-original` } },
        assetDate: { value: photo.takenAt ?? 0 },
        duration: { value: photo.duration ?? 0 },
        ...(photo.edit || photo.adjusted
          ? { adjustmentType: { value: "made.up.edit" } }
          : {}),
        ...(photo.edit ? version("JPEGFull", photo.edit) : {}),
      },
    },
    {
      recordName: `${photo.id}-original`,
      recordType: "CPLMaster",
      fields: version("Original", photo.original ?? photo.id, photo.broken),
    },
  ];
}

/** answers every request the album reader makes, and records them */
export function fakeICloud(photos: FakePhoto[]) {
  const downloads: string[] = [];
  const queries: { desiredKeys: string[] }[] = [];

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname === "cdn.icloud-content.com") {
      downloads.push(url.pathname.split("/")[1] ?? "");
      return url.pathname.startsWith("/broken")
        ? new Response("not found", { status: 404 })
        : new Response(photoFile);
    }
    if (url.pathname.endsWith("/records/resolve")) {
      return Response.json({
        results: [
          {
            zoneID: { zoneName: "made-up" },
            anonymousPublicAccess: { token: "made-up-token" },
          },
        ],
      });
    }
    const body = JSON.parse(String(init?.body));
    queries.push(body);
    const start: number = body.query.filterBy[0].fieldValue.value;
    const page = photos.slice(start, start + body.resultsLimit);
    return Response.json({ records: page.flatMap(recordsFor) });
  });
  return { downloads, queries };
}
