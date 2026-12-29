<script lang="ts">
  import { prefersReducedMotion } from "svelte/motion";
  import { fly } from "svelte/transition";
  import type { Draft } from "./draft.svelte";

  interface Props {
    /** the photo being worked on, then the ones after it */
    pile: Draft[];
    onsave: () => void;
  }
  const { pile, onsave }: Props = $props();

  // the last one is drawn on top
  const cards = $derived(
    pile.map((draft, depth) => ({ draft, top: depth === 0 })).toReversed(),
  );

  /** how messily a photo lies in the pile. always the same for the same photo */
  function mess(id: string) {
    let seed = 0;
    for (const char of id) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
    const between = (low: number, high: number, slot: number) =>
      low + (((seed >>> slot) % 100) / 99) * (high - low);
    const side = seed % 2 ? 1 : -1;
    return `--turn:${side * between(3, 9, 3)}deg;--x:${side * between(1, 5, 9)}%;--y:${between(-3, 3, 15)}%`;
  }

  const percent = (part: number, whole: number) =>
    Math.round(Math.min(Math.max(part / whole, 0), 1) * 100);

  function place(event: PointerEvent, draft: Draft) {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    draft.focalX = percent(event.clientX - box.left, box.width);
    draft.focalY = percent(event.clientY - box.top, box.height);
  }

  function drag(event: PointerEvent, draft: Draft) {
    if (event.buttons) place(event, draft);
  }

  function press(event: PointerEvent, draft: Draft) {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    place(event, draft);
  }

  function nudge(event: KeyboardEvent, draft: Draft) {
    const step = event.shiftKey ? 10 : 1;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = moves[event.key];
    if (!move) return;
    // otherwise the page would go to another photo
    event.stopPropagation();
    event.preventDefault();
    draft.focalX = percent(draft.focalX + move[0], 100);
    draft.focalY = percent(draft.focalY + move[1], 100);
  }

  function saveWithKeyboard(event: KeyboardEvent) {
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    onsave();
  }
</script>

<div class="pile">
  {#each cards as { draft, top } (draft.photo.id)}
    <div
      class={["polaroid", { top }]}
      style={mess(draft.photo.id)}
      style:--ratio={draft.photo.width / draft.photo.height}
      inert={!top}
      out:fly={{
        x: 240,
        y: -40,
        duration: prefersReducedMotion.current ? 0 : 280,
      }}
    >
      {#if top}
        <!-- the button inside does the same thing for a keyboard -->
        <div
          class="photo"
          role="presentation"
          onpointerdown={(event) => press(event, draft)}
          onpointermove={(event) => drag(event, draft)}
        >
          <img
            src={draft.image}
            alt={draft.altText}
            class={{ faded: draft.photo.hidden }}
            draggable="false"
          />
          <button
            class="point"
            style:left={`${draft.focalX}%`}
            style:top={`${draft.focalY}%`}
            aria-label={`focal point, ${draft.focalX}% across and ${draft.focalY}% down. move it with the arrow keys`}
            onkeydown={(event) => nudge(event, draft)}
          ></button>
        </div>
      {:else}
        <div class="photo"><img src={draft.image} alt="" /></div>
      {/if}
      <textarea
        aria-label="alt text"
        placeholder={top ? "describe this photo" : ""}
        rows="3"
        maxlength="1000"
        bind:value={draft.altText}
        onkeydown={saveWithKeyboard}></textarea>
    </div>
  {/each}
</div>

<style>
  .pile {
    display: grid;
    isolation: isolate;
    place-items: center;
    padding: 2rem 0;
  }

  .polaroid {
    --edge: 0.875rem;
    grid-area: 1 / 1;
    box-sizing: border-box;
    width: min(86%, var(--tallest) * var(--ratio) + 2 * var(--edge));
    padding: var(--edge);
    background: #fff;
    border-radius: 2px;
    box-shadow:
      0 1px 2px rgb(20 30 45 / 0.2),
      0 10px 24px rgb(20 30 45 / 0.16);
    transform: translate(var(--x), var(--y)) rotate(var(--turn));
    transition: transform 0.3s ease-out;
  }

  /* lies straight, so it's easy to work on */
  .top {
    z-index: 1;
    transform: none;
  }

  .photo {
    position: relative;
    aspect-ratio: var(--ratio);
    background: #dfe4ea;
  }

  .top .photo {
    cursor: crosshair;
    /* lets a finger move the point instead of scrolling the page */
    touch-action: none;
  }

  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    user-select: none;
  }

  .faded {
    opacity: 0.35;
  }

  .point {
    position: absolute;
    width: 2.25rem;
    height: 2.25rem;
    padding: 0;
    background: radial-gradient(
      circle,
      #d96b00 0 4px,
      #fff 4.5px 6.5px,
      rgb(217 107 0 / 0.25) 7px
    );
    border: 2px solid #fff;
    border-radius: 50%;
    box-shadow: 0 0 0 2px #d96b00;
    translate: -50% -50%;
    cursor: inherit;
  }

  textarea {
    display: block;
    box-sizing: border-box;
    width: 100%;
    margin-top: var(--edge);
    padding: 0.375rem 0.5rem;
    color: inherit;
    font: inherit;
    line-height: 1.45;
    background: none;
    border: 0;
    border-radius: 4px;
    resize: none;
  }

  textarea::placeholder {
    color: #66717f;
  }

  .top textarea {
    background: #f4f6f8;
  }

  @media (prefers-reduced-motion: reduce) {
    .polaroid {
      transition: none;
    }
  }
</style>
