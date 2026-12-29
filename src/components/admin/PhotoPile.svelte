<script lang="ts">
  import { prefersReducedMotion } from "svelte/motion";
  import { fade } from "svelte/transition";
  import type { Draft } from "./draft.svelte";

  interface Props {
    /** the photo being worked on, then the ones underneath it */
    pile: Draft[];
    onsave: () => void;
  }
  const { pile, onsave }: Props = $props();

  // drawn in a fixed order, because moving a card in the page would cut its
  // animation short. z-index decides which one is on top
  const cards = $derived(
    pile
      .map((draft, depth) => ({ draft, depth, top: depth === 0 }))
      .sort((a, b) => (a.draft.photo.id < b.draft.photo.id ? -1 : 1)),
  );

  const elements: Record<string, HTMLElement | undefined> = {};
  let before: string[] = [];
  let typing = false;

  function remember(id: string) {
    return (element: HTMLElement) => {
      elements[id] = element;
      return () => (elements[id] = undefined);
    };
  }

  $effect(() => {
    const now = pile.map((draft) => draft.photo.id);
    const top = now[0] ?? "";
    const oldTop = before[0];
    const wasNext = before.indexOf(top) === 1;
    before = now;
    if (oldTop === undefined || top === oldTop) return;

    if (typing) elements[top]?.querySelector("textarea")?.focus();
    typing = false;
    if (prefersReducedMotion.current) return;
    // the old photo goes under the pile, or the new one comes out from under it
    if (wasNext) swap(oldTop, "normal");
    else swap(top, "reverse");
  });

  /** slides a photo out to the side, then back in underneath the others */
  function swap(id: string, direction: "normal" | "reverse") {
    const outside = "translate(104%, -3%) rotate(7deg)";
    elements[id]?.animate(
      [
        { transform: "none", zIndex: 9, easing: "ease-in-out" },
        { transform: outside, zIndex: 9, offset: 0.5 },
        { transform: outside, zIndex: 0, offset: 0.501, easing: "ease-in-out" },
        {
          transform: "translate(var(--x), var(--y)) rotate(var(--turn))",
          zIndex: 0,
        },
      ],
      { duration: 700, direction },
    );
  }

  /** how messily a photo lies in the pile. always the same for the same photo */
  function mess(id: string) {
    let seed = 0;
    for (const char of id) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
    const between = (low: number, high: number, slot: number) =>
      low + (((seed >>> slot) % 100) / 99) * (high - low);
    const side = seed % 2 ? 1 : -1;
    return `--turn:${side * between(2, 6, 3)}deg;--x:${side * between(1, 5, 9)}%;--y:${between(-3, 3, 15)}%`;
  }

  // a tenth of a percent is under a pixel, so dragging looks smooth
  const percent = (part: number, whole: number) =>
    Math.round(Math.min(Math.max(part / whole, 0), 1) * 1000) / 10;

  function place(event: PointerEvent, draft: Draft) {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    draft.focalX = percent(event.clientX - box.left, box.width);
    draft.focalY = percent(event.clientY - box.top, box.height);
  }

  function press(event: PointerEvent, draft: Draft) {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    place(event, draft);
  }

  function drag(event: PointerEvent, draft: Draft) {
    if (event.buttons) place(event, draft);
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

  const pointLabel = ({ focalX, focalY }: Draft) =>
    `focal point, ${Math.round(focalX)}% across and ${Math.round(focalY)}% down. move it with the arrow keys`;

  function saveWithKeyboard(event: KeyboardEvent) {
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    typing = true;
    onsave();
  }

  /** makes the box as tall as its text, so it never needs to scroll */
  function fitText(text: () => string) {
    return (box: HTMLTextAreaElement) => {
      const fit = () => {
        box.style.height = "auto";
        box.style.height = `${box.scrollHeight}px`;
      };
      $effect(() => {
        text();
        fit();
      });
      let width = 0;
      const observer = new ResizeObserver(() => {
        // its own height changing isn't a reason to measure again
        if (box.clientWidth === width) return;
        width = box.clientWidth;
        fit();
      });
      observer.observe(box);
      return () => observer.disconnect();
    };
  }
</script>

<div class="pile">
  {#each cards as { draft, depth, top } (draft.photo.id)}
    <div
      class={["polaroid", { top }]}
      style={mess(draft.photo.id)}
      style:--ratio={draft.photo.width / draft.photo.height}
      style:z-index={pile.length - depth}
      inert={!top}
      transition:fade={{ duration: prefersReducedMotion.current ? 0 : 200 }}
      {@attach remember(draft.photo.id)}
    >
      <!-- the button inside does the same thing for a keyboard -->
      <div
        class="photo"
        role="presentation"
        onpointerdown={(event) => press(event, draft)}
        onpointermove={(event) => drag(event, draft)}
      >
        <img class="gray" src={draft.image} alt="" draggable="false" />
        <img
          class={["color", { drained: draft.wantsHidden }]}
          src={draft.image}
          alt={draft.altText}
          draggable="false"
        />
        {#if top}
          <button
            class="point"
            style:left={`${draft.focalX}%`}
            style:top={`${draft.focalY}%`}
            aria-label={pointLabel(draft)}
            onkeydown={(event) => nudge(event, draft)}
          ></button>
        {/if}
      </div>
      <textarea
        aria-label="alt text"
        placeholder={top ? "describe this photo" : ""}
        rows="2"
        maxlength="1000"
        bind:value={draft.altText}
        onkeydown={saveWithKeyboard}
        {@attach fitText(() => draft.altText)}></textarea>
    </div>
  {/each}
</div>

<style>
  .pile {
    display: grid;
    isolation: isolate;
    place-items: center;
    padding: 3.5rem 0;
    /* the tilted corners would count as extra height and add a scroll bar */
    overflow: clip;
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
    transition: transform 0.45s ease-in-out;
  }

  /* lies straight, so it's easy to work on */
  .top {
    transform: none;
  }

  .photo {
    position: relative;
    aspect-ratio: var(--ratio);
    background: #dfe4ea;
    cursor: pointer;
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

  .gray {
    opacity: 0.45;
    filter: grayscale(1);
  }

  /* when a photo is hidden, its color drains out and leaves the gray one. this
     mask is three photos tall and see-through at the top, so sliding it down
     over the photo makes the color sink */
  .color {
    position: absolute;
    inset: 0;
    mask: linear-gradient(transparent 42%, #000 66%) 0 100% / 100% 300%;
    transition: mask-position 1.8s cubic-bezier(0.35, 0.2, 0.6, 1);
  }

  .drained {
    mask-position: 0 0;
  }

  .point {
    position: absolute;
    width: 2.25rem;
    height: 2.25rem;
    padding: 0;
    background: rgb(217 107 0 / 0.25);
    border: 2px solid #fff;
    border-radius: 50%;
    box-shadow: 0 0 0 2px #d96b00;
    translate: -50% -50%;
    cursor: grab;
  }

  /* the dot. drawn as its own shape, because a gradient has jagged edges */
  .point::after {
    position: absolute;
    inset: 0;
    width: 0.625rem;
    height: 0.625rem;
    margin: auto;
    background: #d96b00;
    border: 2px solid #fff;
    border-radius: 50%;
    content: "";
  }

  .photo:active,
  .photo:active .point {
    cursor: grabbing;
  }

  textarea {
    display: block;
    box-sizing: border-box;
    width: 100%;
    margin-top: var(--edge);
    padding: 0.375rem 0.5rem;
    overflow: hidden;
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
    .polaroid,
    .color {
      transition: none;
    }
  }
</style>
