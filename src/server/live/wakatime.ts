import * as z from "zod";
import type { Language } from "../../shared/live";
import { read, send } from "./service";

const SERVICE = "wakatime";
const API = "https://api.wakatime.com/api/v1/users/current";

// WakaTime also sends the names of my projects, files and computers. leaving
// them out here means they're dropped before anything else can see them
const profile = z.object({
  data: z.object({ last_heartbeat_at: z.iso.datetime().nullish() }),
});
const summaries = z.object({
  data: z.array(
    z.object({
      grand_total: z.object({ total_seconds: z.number() }),
      languages: z.array(
        z.object({ name: z.string(), total_seconds: z.number() }),
      ),
    }),
  ),
});

/** when i last typed something in my editor, or 0 if never */
export async function readLastActive(token: string) {
  const { data } = await ask(token, "", profile);
  return data.last_heartbeat_at ? Date.parse(data.last_heartbeat_at) : 0;
}

/** the last 7 days added up, including today */
export async function readWeek(token: string) {
  const { data } = await ask(token, "/summaries?range=last_7_days", summaries);
  const totals = new Map<string, number>();
  for (const { languages } of data) {
    for (const { name, total_seconds } of languages) {
      totals.set(name, (totals.get(name) ?? 0) + total_seconds);
    }
  }
  // files WakaTime didn't recognize
  totals.delete("Other");
  const languages: Language[] = [...totals]
    .map(([name, seconds]) => ({ name, seconds: Math.round(seconds) }))
    .filter(({ seconds }) => seconds >= 60)
    .toSorted((a, b) => b.seconds - a.seconds)
    .slice(0, 5);
  const seconds = data.reduce(
    (total, day) => total + day.grand_total.total_seconds,
    0,
  );
  return { seconds: Math.round(seconds), languages };
}

async function ask<Schema extends z.ZodType>(
  token: string,
  path: string,
  schema: Schema,
) {
  const response = await send(SERVICE, API + path, {
    headers: { authorization: `Bearer ${token}` },
    // it sometimes redirects when it wants us to slow down
    redirect: "manual",
  });
  return read(SERVICE, response, schema);
}
