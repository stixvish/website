<script lang="ts">
  import { cropPosition } from "../../shared/crop";
  import type { Draft } from "./draft.svelte";
  import { parseRatio } from "./ratio";

  const { draft }: { draft: Draft } = $props();
  const shapes = ["16:9", "4:3", "1:1", "3:4"];

  let shape = $state("1:1");
  let ratio = $state(1);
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
  const wrong = $derived(parseRatio(shape) === null);

  function choose(text: string) {
    shape = text;
    // keeps the last shape that made sense while a new one is being typed
    ratio = parseRatio(text) ?? ratio;
  }
</script>

<section aria-labelledby="crop-title">
  <h2 id="crop-title">crop preview</h2>
  <div class="shapes">
    {#each shapes as option (option)}
      <button aria-pressed={shape === option} onclick={() => choose(option)}>
        {option}
      </button>
    {/each}
    <input
      aria-label="another shape, such as 21:9"
      aria-invalid={wrong}
      aria-describedby="crop-help"
      placeholder="21:9"
      autocomplete="off"
      bind:value={() => shape, choose}
    />
  </div>
  <p id="crop-help" class={{ wrong }}>
    {wrong ? "try something like 21:9 or 1200x630" : "or type your own shape"}
  </p>
  <div class="frame">
    <img
      src={draft.image}
      alt="cropped to this shape"
      style:--ratio={ratio}
      style:object-position={position}
    />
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
</section>

<style>
  h2 {
    margin: 0 0 0.75rem;
    font-size: 1rem;
  }

  .shapes {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr)) 5rem;
    gap: 0.375rem;
  }

  input {
    box-sizing: border-box;
    width: 100%;
    min-height: 2.25rem;
    padding: 0 0.5rem;
    color: inherit;
    font: inherit;
    text-align: center;
    background: #fff;
    border: 1px solid #a9b3bf;
    border-radius: 6px;
  }

  input[aria-invalid="true"] {
    border-color: #b3261e;
  }

  button {
    padding: 0;
  }

  button[aria-pressed="true"] {
    color: #fff;
    background: #17375e;
    border-color: #17375e;
  }

  p {
    margin: 0.5rem 0 1rem;
    color: #55606e;
    font-size: 0.875rem;
  }

  .center {
    margin-top: 1rem;
    padding: 0 0.875rem;
  }

  .wrong {
    color: #b3261e;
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
