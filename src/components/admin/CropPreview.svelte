<script lang="ts">
  import { cropPosition } from "../../shared/crop";
  import type { Draft } from "./draft.svelte";
  import { parseRatio } from "./ratio";

  const { draft }: { draft: Draft } = $props();
  const presets = ["16:9", "4:3", "1:1", "3:4"];

  let preset = $state("1:1");
  let custom = $state("");
  let ratio = $state(1);
  const typed = $derived(custom.trim() !== "");
  const wrong = $derived(typed && parseRatio(custom) === null);
  const position = $derived(
    cropPosition(
      {
        width: draft.photo.width,
        height: draft.photo.height,
        focalX: draft.focalX,
        focalY: draft.focalY,
      },
      ratio,
    ),
  );

  function pick(shape: string) {
    preset = shape;
    custom = "";
    ratio = parseRatio(shape) ?? ratio;
  }

  function type(text: string) {
    custom = text;
    // an empty box goes back to the preset. a half-typed shape changes nothing
    ratio = parseRatio(text.trim() || preset) ?? ratio;
  }
</script>

<section aria-labelledby="crop-title">
  <h2 id="crop-title">crop preview</h2>
  <div class="presets" role="group" aria-label="common shapes">
    {#each presets as shape (shape)}
      <button
        aria-pressed={!typed && preset === shape}
        onclick={() => pick(shape)}
      >
        {shape}
      </button>
    {/each}
  </div>
  <div class="custom">
    <label for="crop-custom">or type one:</label>
    <input
      id="crop-custom"
      aria-invalid={wrong}
      aria-describedby="crop-help"
      autocomplete="off"
      spellcheck="false"
      bind:value={() => custom, type}
    />
    <p id="crop-help" class={{ wrong }}>like 21:9 or 1200x630</p>
  </div>
  <button
    class="center"
    onclick={() => {
      draft.focalX = 50;
      draft.focalY = 50;
    }}
  >
    center the point
  </button>
  <!-- goes last, because its height changes and would move anything below it -->
  <div class="frame">
    <img
      src={draft.image}
      alt="cropped to this shape"
      style:--ratio={ratio}
      style:object-position={position}
    />
  </div>
</section>

<style>
  h2 {
    margin: 0 0 0.75rem;
    font-size: 1rem;
  }

  /* one joined strip, so it reads as a choice between four */
  .presets {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  .presets button {
    position: relative;
    padding: 0;
    border-radius: 0;
  }

  .presets button + button {
    margin-inline-start: -1px;
  }

  .presets button:first-child {
    border-radius: 6px 0 0 6px;
  }

  .presets button:last-child {
    border-radius: 0 6px 6px 0;
  }

  .presets button[aria-pressed="true"] {
    z-index: 1;
    color: #fff;
    background: #17375e;
    border-color: #17375e;
  }

  /* above its neighbors, so they don't cover the outline */
  .presets button:focus-visible {
    z-index: 2;
  }

  /* looks like somewhere to write, not something to press */
  .custom {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0.25rem 0.75rem;
    align-items: baseline;
    margin: 1rem 0;
  }

  input {
    box-sizing: border-box;
    width: 100%;
    padding: 0.25rem 0;
    color: inherit;
    font: inherit;
    background: none;
    border: 0;
    border-bottom: 1px solid #66717f;
    border-radius: 0;
  }

  input[aria-invalid="true"] {
    border-color: #b3261e;
  }

  p {
    grid-column: 2;
    margin: 0;
    color: #55606e;
    font-size: 0.875rem;
  }

  .wrong {
    color: #b3261e;
  }

  .center {
    margin-bottom: 1rem;
  }

  .frame {
    display: grid;
    place-items: center;
  }

  img {
    display: block;
    width: min(100%, 20rem * var(--ratio));
    aspect-ratio: var(--ratio);
    object-fit: cover;
    border-radius: 4px;
  }
</style>
