<script lang="ts">
  import type { Draft } from "./draft.svelte";

  interface Props {
    drafts: Draft[];
    current: number;
    onselect: (index: number) => void;
  }
  const { drafts, current, onselect }: Props = $props();

  /** keeps the photo being worked on in view */
  function follow(active: () => boolean) {
    return (item: HTMLElement) => {
      $effect(() => {
        if (active())
          item.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
    };
  }
</script>

<ol>
  {#each drafts as draft, index (draft.photo.id)}
    <li {@attach follow(() => index === current)}>
      <button
        aria-current={index === current ? "true" : undefined}
        onclick={() => onselect(index)}
      >
        <img
          src={draft.image}
          alt=""
          loading="lazy"
          class={{ hidden: draft.photo.hidden }}
        />
        <span class="text">
          <span class="name">{draft.altText || `photo ${index + 1}`}</span>
          <span class={["status", { live: draft.status === "on the site" }]}>
            {draft.status}
          </span>
        </span>
      </button>
    </li>
  {/each}
</ol>

<style>
  ol {
    display: grid;
    align-content: start;
    gap: 0.25rem;
    margin: 0;
    padding: 0.25rem;
    overflow-y: auto;
    list-style: none;
  }

  button {
    display: grid;
    grid-template-columns: 3rem 1fr;
    gap: 0.75rem;
    align-items: center;
    width: 100%;
    padding: 0.375rem;
    text-align: start;
    background: none;
    border-color: transparent;
  }

  button[aria-current="true"] {
    background: #fff;
    border-color: #17375e;
  }

  img {
    display: block;
    width: 3rem;
    height: 3rem;
    object-fit: cover;
    background: #dfe4ea;
    border-radius: 4px;
    transition: filter 1.8s;
  }

  .hidden {
    filter: grayscale(1) opacity(0.5);
  }

  .text {
    min-width: 0;
  }

  .name {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .status {
    color: #55606e;
    font-size: 0.875rem;
  }

  .live {
    color: #1c6b3a;
  }

  @media (prefers-reduced-motion: reduce) {
    img {
      transition: none;
    }
  }

  @media (width < 64rem) {
    ol {
      display: flex;
      overflow: auto hidden;
    }

    li {
      flex: none;
    }

    button {
      display: block;
      width: 6rem;
      font-size: 0.875rem;
    }

    img {
      width: 100%;
      height: 5rem;
      margin-bottom: 0.25rem;
    }
  }
</style>
