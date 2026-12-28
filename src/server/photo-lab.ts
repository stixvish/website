import { DurableObject } from "cloudflare:workers";
import { burn, resizeAll } from "./api/photo-test";

/** the same work as the photo test, but inside a Durable Object */
export class PhotoLab extends DurableObject<Env> {
  resizeAll(photo: ArrayBuffer) {
    return resizeAll(this.env.IMAGES, photo);
  }

  burn() {
    return burn();
  }
}
