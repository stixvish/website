import { vi } from "vitest";

// a pretend Xbox and its store. every game, time and ID in here is made up

const MINUTE = 60 * 1000;

/** Xbox writes times like this, without saying they're in UTC */
const stamp = (time: number) =>
  new Date(time).toISOString().replace("Z", "0000");

export const HOME = "1";
export const RACING = "100";
export const PUZZLE = "200";
export const MOVIES = "300";
/** too old for the store to have */
export const CLASSIC = "400";

const store: Record<string, { kind: string; name: string }> = {
  [HOME]: { kind: "Application", name: "Home" },
  [RACING]: { kind: "Game", name: "Made Up Racing" },
  [PUZZLE]: { kind: "Game", name: "Made Up Puzzles" },
  [MOVIES]: { kind: "Application", name: "Made Up Movies" },
};

export interface FakePast {
  id: string;
  playedAt: number;
  type?: string;
  visible?: boolean;
  devices?: string[];
}

/** answers like Xbox would. change its fields to change what it says */
export class FakeXbox {
  /** what's full screen. null means the console is off */
  screen: string | null = null;
  /** when Xbox last confirmed that, or last saw me */
  confirmed = 0;
  /** old answers to hand out before the true one */
  oldAnswers = 0;
  history: FakePast[] = [];
  /** Xbox's own error code, which arrives inside a "200 OK" */
  errors: Record<string, number> = {};
  requests: string[] = [];
  languages = new Set<string | null>();

  constructor() {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      this.requests.push(url.pathname);
      if (url.hostname === "displaycatalog.mp.microsoft.com") {
        return this.#store(url.searchParams.get("value") ?? "");
      }
      const headers = new Headers(init?.headers);
      this.languages.add(headers.get("accept-language"));
      const code = this.errors[url.pathname];
      if (code) return Response.json({ content: ["made-up-key"], code });
      const content =
        url.pathname === "/v2/presence" ? this.#presence() : this.#titles();
      return Response.json({ content, code: 200 });
    });
  }

  #presence() {
    const me = { xuid: "2533270000000000" };
    if (this.oldAnswers > 0) {
      this.oldAnswers--;
      const timestamp = stamp(Date.now() - 11 * 24 * 60 * MINUTE);
      return { ...me, state: "Offline", lastSeen: { timestamp } };
    }
    if (!this.screen) {
      const timestamp = stamp(this.confirmed);
      return { ...me, state: "Offline", lastSeen: { timestamp } };
    }
    const lastModified = stamp(this.confirmed || Date.now());
    const title = (id: string, placement: string) => ({
      id,
      name: "",
      placement,
      state: "Active",
      lastModified,
    });
    return {
      ...me,
      state: "Online",
      devices: [
        {
          type: "Scarlett",
          titles: [title(HOME, "Background"), title(this.screen, "Full")],
        },
      ],
    };
  }

  #titles() {
    return {
      titles: this.history.map(({ id, playedAt, ...rest }) => ({
        titleId: id,
        name: store[id]?.name ?? "Made Up Classic",
        type: "Game",
        devices: ["XboxSeries"],
        displayImage: `http://store-images.s-microsoft.com/image/${id}`,
        titleHistory: {
          lastTimePlayed: new Date(playedAt).toISOString(),
          visible: rest.visible ?? true,
        },
        ...rest,
      })),
    };
  }

  #store(id: string) {
    const found = store[id];
    const Products = found
      ? [
          {
            ProductId: `PRODUCT${id}`,
            ProductKind: found.kind,
            LocalizedProperties: [
              {
                ProductTitle: found.name,
                Images: [
                  { ImagePurpose: "Poster", Uri: "//images.example/poster" },
                  { ImagePurpose: "BoxArt", Uri: `//images.example/${id}` },
                ],
              },
            ],
          },
        ]
      : [];
    return Response.json({ Products });
  }
}
