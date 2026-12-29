import * as z from "zod";
import type { Game } from "../../shared/live";
import { check, read, send, ServiceError } from "./service";

const SERVICE = "xbox";
/** OpenXBL, which isn't made by Microsoft. see api.xbl.io/docs */
const API = "https://api.xbl.io/v2";
const STORE = "https://displaycatalog.mp.microsoft.com/v7.0/products/lookup";
const MINUTE = 60 * 1000;
/** Xbox confirms what's open every 5 minutes, so anything older has ended */
const CONFIRMED_FOR = 7 * MINUTE;

/** what's on the screen, as far as this answer knows */
export type Screen =
  { state: "on"; titleId: string } | { state: "off"; lastSeen: number };

export interface Played {
  titleId: string;
  name: string;
  art: string | null;
  playedAt: number;
}

// Xbox sometimes leaves out the "Z" that says a time is in UTC
const time = z.string().transform((text) => {
  const hasZone = /(?:Z|[+-]\d\d:?\d\d)$/i.test(text);
  return Date.parse(hasZone ? text : `${text}Z`) || 0;
});
const id = z.coerce.string().regex(/^\d+$/);

// OpenXBL answers "200 OK" even when Xbox refused, with the real code inside
const envelope = z.object({ content: z.unknown(), code: z.number() });

const presence = z.object({
  devices: z
    .array(
      z.object({
        titles: z.array(
          z.object({
            id,
            placement: z.string(),
            state: z.string(),
            lastModified: time,
          }),
        ),
      }),
    )
    .nullish(),
  lastSeen: z.object({ timestamp: time }).nullish(),
});
const history = z.object({
  titles: z.array(
    z.object({
      titleId: id,
      name: z.string(),
      type: z.string(),
      devices: z.array(z.string()).nullish(),
      displayImage: z.string().nullish(),
      titleHistory: z
        .object({ lastTimePlayed: time, visible: z.boolean().nullish() })
        .nullish(),
    }),
  ),
});
const products = z.object({
  Products: z.array(
    z.object({
      ProductId: z.string().regex(/^\w+$/),
      ProductKind: z.string(),
      LocalizedProperties: z
        .array(
          z.object({
            ProductTitle: z.string(),
            Images: z
              .array(z.object({ ImagePurpose: z.string(), Uri: z.string() }))
              .nullish(),
          }),
        )
        .min(1),
    }),
  ),
});

export async function readScreen(key: string): Promise<Screen> {
  const { devices, lastSeen } = await ask(key, "/presence", presence);
  // things like the home screen and music keep running in the background
  const front = devices
    ?.flatMap(({ titles }) => titles)
    .find(
      ({ placement, state, lastModified }) =>
        placement === "Full" &&
        state === "Active" &&
        lastModified > Date.now() - CONFIRMED_FOR,
    );
  if (front) return { state: "on", titleId: front.id };
  return { state: "off", lastSeen: lastSeen?.timestamp ?? 0 };
}

/** the games on my profile, newest first. leaves out apps and hidden games */
export async function readHistory(key: string): Promise<Played[]> {
  const { titles } = await ask(key, "/titles", history);
  return titles
    .filter(
      ({ type, devices, titleHistory }) =>
        type === "Game" &&
        titleHistory &&
        titleHistory.visible !== false &&
        // the Xbox app on a PC also lists games from other stores this way
        !(devices?.length === 1 && devices[0] === "Win32"),
    )
    .map((title) => ({
      titleId: title.titleId,
      name: title.name,
      art: secure(title.displayImage),
      playedAt: title.titleHistory?.lastTimePlayed ?? 0,
    }))
    .toSorted((a, b) => b.playedAt - a.playedAt);
}

/** looks a title up in Microsoft's store. null if the store doesn't have it */
export async function readStore(
  titleId: string,
): Promise<{ isGame: boolean; game: Game } | null> {
  const query = new URLSearchParams({
    alternateId: "XboxTitleId",
    value: titleId,
    market: "US",
    languages: "en-US",
  });
  const response = await send("the xbox store", `${STORE}?${query}`);
  if (response.status === 404) return null;
  const { Products } = await read("the xbox store", response, products);
  const product =
    Products.find(({ ProductKind }) => ProductKind === "Game") ?? Products[0];
  const page = product?.LocalizedProperties[0];
  if (!product || !page) return null;
  const cover = page.Images?.find(
    ({ ImagePurpose }) => ImagePurpose === "BoxArt",
  );
  const art = secure(cover?.Uri);
  return {
    isGame: product.ProductKind === "Game",
    game: {
      title: page.ProductTitle,
      // the full picture can be over 2000 pixels wide
      art: art && `${art}?w=300`,
      url: `https://www.xbox.com/en-US/games/store/game/${product.ProductId}`,
      platform: "xbox",
    },
  };
}

/** some picture addresses have no "https:", or an old "http:" */
function secure(address: string | null | undefined) {
  if (!address) return null;
  const url = URL.parse(address, "https://xbox.com");
  if (!url) return null;
  url.protocol = "https:";
  return url.href;
}

async function ask<Schema extends z.ZodType>(
  key: string,
  path: string,
  schema: Schema,
): Promise<z.infer<Schema>> {
  const response = await send(SERVICE, API + path, {
    // Xbox refuses some questions that don't name a language
    headers: { "x-authorization": key, "accept-language": "en-US" },
  });
  const { content, code } = await read(SERVICE, response, envelope);
  if (code !== 200) throw new ServiceError(`${SERVICE} answered ${code}`);
  return check(SERVICE, content, schema);
}
