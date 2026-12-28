import { DurableObject } from "cloudflare:workers";

export interface LiveState {
  updatedAt: number | null;
}

/** holds the latest state of every live card. there is only one, named "main". */
export class LiveHub extends DurableObject<Env> {
  async getState(): Promise<LiveState> {
    const updatedAt = await this.ctx.storage.get<number>("updatedAt");
    return { updatedAt: updatedAt ?? null };
  }
}
