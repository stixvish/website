import { vi } from "vitest";

// a pretend WakaTime. every number and name in here is made up

interface FakeDay {
  [language: string]: number;
}

/** answers like WakaTime would. change its fields to change what it says */
export class FakeWakaTime {
  lastActive: number | null = null;
  /** seconds for each language, one entry per day */
  days: FakeDay[] = [];
  /** answers everything with an error like this instead */
  broken: ResponseInit | null = null;
  requests: string[] = [];

  constructor() {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      this.requests.push(url.pathname.split("/").at(-1) ?? "");
      const token = new Headers(init?.headers).get("authorization");
      if (token !== "Bearer made-up-token") {
        return new Response(null, { status: 401 });
      }
      if (this.broken) return new Response("secret-project", this.broken);
      return Response.json(
        url.pathname.endsWith("/summaries") ? this.#week() : this.#profile(),
      );
    });
  }

  #profile() {
    const time = this.lastActive;
    return {
      data: {
        email: "secret@example.com",
        last_project: "secret-project",
        last_branch: "secret-branch",
        last_heartbeat_at:
          time && new Date(time).toISOString().replace(/\.\d+Z$/, "Z"),
      },
    };
  }

  #week() {
    return {
      data: this.days.map((day) => ({
        grand_total: {
          total_seconds: Object.values(day).reduce((a, b) => a + b, 0),
        },
        languages: Object.entries(day).map(([name, total_seconds]) => ({
          name,
          total_seconds,
        })),
        projects: [{ name: "secret-project" }],
        machines: [{ name: "secret-computer" }],
      })),
    };
  }
}
