<script lang="ts">
  import { untrack } from "svelte";
  import type { AdminPhoto } from "../server/photos/store";

  interface Props {
    photo: AdminPhoto;
    onsave: (altText: string | null) => void;
  }
  const { photo, onsave }: Props = $props();

  // what's being typed. only the first value matters, so later ones are ignored
  const start = untrack(() => photo);
  let altText = $state(start.altText ?? "");
  let focalX = $state(start.focalX);
  let focalY = $state(start.focalY);
  let hidden = $state(start.hidden);
  let needsReview = $state(start.focalNeedsReview);
  let status = $state("");
  let busy = $state(false);

  async function send(path: string, body: object) {
    busy = true;
    status = "saving";
    const response = await fetch(
      `/api/admin/photos/${encodeURIComponent(photo.id)}/${path}`,
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
    ).catch(() => null);
    busy = false;
    status = response?.ok ? "saved" : "that didn't save. try again";
    return response?.ok ?? false;
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (await send("details", { altText, focalX, focalY })) {
      needsReview = false;
      onsave(altText.trim() || null);
    }
  }

  async function toggleHidden() {
    if (await send("visibility", { hidden: !hidden })) hidden = !hidden;
  }

  function setFocalPoint(event: MouseEvent) {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    focalX = Math.round(((event.clientX - box.left) / box.width) * 100);
    focalY = Math.round(((event.clientY - box.top) / box.height) * 100);
  }
</script>

<form onsubmit={save}>
  <!-- the sliders below do the same thing for a keyboard -->
  <button
    type="button"
    class="photo"
    tabindex="-1"
    aria-hidden="true"
    onclick={setFocalPoint}
  >
    <img
      src={`/api/admin/images/${photo.fingerprint}`}
      alt=""
      loading="lazy"
      class={{ hidden }}
    />
    <span class="point" style:left={`${focalX}%`} style:top={`${focalY}%`}
    ></span>
  </button>

  <label>
    alt text
    <textarea bind:value={altText} rows="3" maxlength="1000"></textarea>
  </label>
  <label>
    focal point, across
    <input type="range" min="0" max="100" bind:value={focalX} />
  </label>
  <label>
    focal point, down
    <input type="range" min="0" max="100" bind:value={focalY} />
  </label>
  {#if needsReview}
    <p>this photo was edited, so check its focal point</p>
  {/if}

  <button disabled={busy}>save</button>
  <button type="button" disabled={busy} onclick={toggleHidden}>
    {hidden ? "show on the site" : "hide from the site"}
  </button>
  <span role="status">{status}</span>
</form>

<style>
  .photo {
    position: relative;
    display: block;
    padding: 0;
    border: 0;
    cursor: crosshair;
  }

  img {
    display: block;
    width: 100%;
    min-height: 8rem;
  }

  img.hidden {
    opacity: 0.4;
  }

  .point {
    position: absolute;
    width: 1rem;
    height: 1rem;
    border: 2px solid white;
    border-radius: 50%;
    outline: 2px solid black;
    translate: -50% -50%;
    pointer-events: none;
  }

  label,
  textarea,
  input {
    display: block;
    box-sizing: border-box;
    width: 100%;
  }
</style>
