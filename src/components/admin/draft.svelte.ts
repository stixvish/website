import type { AdminPhoto } from "../../server/photos/store";

/** a photo and the changes to it that haven't been saved yet */
export class Draft {
  photo: AdminPhoto = $state()!;
  altText = $state("");
  focalX = $state(50);
  focalY = $state(50);
  /** what was asked for. `photo.hidden` only changes once the server agrees */
  wantsHidden = $state(false);

  constructor(photo: AdminPhoto) {
    this.photo = photo;
    this.altText = photo.altText ?? "";
    this.focalX = photo.focalX;
    this.focalY = photo.focalY;
    this.wantsHidden = photo.hidden;
  }

  get changed() {
    return (
      this.altText.trim() !== (this.photo.altText ?? "") ||
      this.focalX !== this.photo.focalX ||
      this.focalY !== this.photo.focalY
    );
  }

  get status() {
    if (this.changed) return "not saved yet";
    if (this.photo.hidden) return "hidden";
    if (!this.photo.altText) return "needs alt text";
    if (this.photo.focalNeedsReview) return "check the crop";
    return "on the site";
  }

  get image() {
    return `/api/admin/images/${this.photo.fingerprint}`;
  }
}
