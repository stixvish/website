<script lang="ts">
  import { onMount } from "svelte";
  import type { AdminPhoto } from "../../server/photos/store";
  import type { SyncResult } from "../../server/photos/sync";
  import CropPreview from "./CropPreview.svelte";
  import { Draft } from "./draft.svelte";
  import PhotoPile from "./PhotoPile.svelte";
  import Queue from "./Queue.svelte";
  import SpotifyLogin from "./SpotifyLogin.svelte";

  let drafts = $state.raw<Draft[]>([]);
  let current = $state(0);
  let message = $state("loading");
  let busy = $state(false);

  const draft = $derived(drafts[current]);
  const live = $derived(
    drafts.filter(({ photo }) => photo.altText && !photo.hidden).length,
  );
  // the photo being worked on, the next two, and the last one at the bottom
  const pile = $derived([
    ...new Set(
      [0, 1, 2, -1].flatMap(
        (step) =>
          drafts[(current + step + drafts.length) % drafts.length] ?? [],
      ),
    ),
  ]);

  async function load() {
    const response = await fetch("/api/admin/photos").catch(() => null);
    if (!response?.ok) {
      message = "couldn't load the photos. reload the page to log in again";
      return false;
    }
    const photos: AdminPhoto[] = await response.json();
    // keeps anything that's typed but not saved, and stays on the same photo
    const unsaved = new Map(
      drafts.filter((old) => old.changed).map((old) => [old.photo.id, old]),
    );
    const open = draft?.photo.id;
    drafts = photos.map((photo) => {
      const next = new Draft(photo);
      const old = unsaved.get(photo.id);
      if (old) {
        next.altText = old.altText;
        next.focalX = old.focalX;
        next.focalY = old.focalY;
      }
      return next;
    });
    current = Math.max(
      drafts.findIndex(({ photo }) => photo.id === open),
      0,
    );
    message = "";
    return true;
  }

  function go(step: number) {
    if (drafts.length === 0) return;
    current = (current + step + drafts.length) % drafts.length;
    message = "";
  }

  async function put(path: string, body: object) {
    if (!draft) return false;
    busy = true;
    const response = await fetch(
      `/api/admin/photos/${encodeURIComponent(draft.photo.id)}/${path}`,
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
    ).catch(() => null);
    busy = false;
    if (!response?.ok) message = "that didn't save. try again";
    return response?.ok ?? false;
  }

  async function saveAndNext() {
    if (!draft || busy) return;
    const saving = draft;
    const { altText, focalX, focalY } = saving;
    if (!(await put("details", { altText, focalX, focalY }))) return;
    saving.photo = {
      ...saving.photo,
      altText: altText.trim() || null,
      focalX,
      focalY,
      focalNeedsReview: false,
    };
    go(1);
    message = "saved";
  }

  async function toggleHidden() {
    if (!draft || busy) return;
    const changing = draft;
    const hidden = !changing.photo.hidden;
    message = hidden ? "hiding" : "putting it back. this takes a few seconds";
    // the color moves right away, and goes back if this fails
    changing.wantsHidden = hidden;
    if (!(await put("visibility", { hidden }))) {
      changing.wantsHidden = !hidden;
      return;
    }
    changing.photo = { ...changing.photo, hidden };
    message = hidden ? "hidden from the site" : "no longer hidden";
  }

  async function sync() {
    busy = true;
    message = "syncing. this can take half a minute";
    const response = await fetch("/api/admin/sync", { method: "POST" }).catch(
      () => null,
    );
    const result: SyncResult | null = response?.ok
      ? await response.json()
      : null;
    const loaded = await load();
    busy = false;
    if (!loaded) return;
    message = result
      ? `${result.saved} new or edited, ${result.removed} removed, ${result.waiting} still to come`
      : "that didn't work. a sync may already be running";
  }

  function onkeydown(event: KeyboardEvent) {
    // the arrow keys move the cursor while typing
    if ((event.target as HTMLElement).closest("textarea, input")) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "ArrowRight") go(1);
    if (event.key === "ArrowLeft") go(-1);
  }

  function onbeforeunload(event: BeforeUnloadEvent) {
    if (drafts.some((item) => item.changed)) event.preventDefault();
  }

  onMount(load);

  function centerPoint() {
    if (!draft) return;
    draft.focalX = 50;
    draft.focalY = 50;
  }
</script>

<svelte:window {onkeydown} {onbeforeunload} />

<div class="admin">
  <header>
    <h1>photos</h1>
    <p>{live} of {drafts.length} on the site</p>
    <p role="status">{message}</p>
    <SpotifyLogin />
    <button onclick={sync} disabled={busy}>sync now</button>
  </header>

  <nav aria-label="photos">
    <Queue
      {drafts}
      {current}
      onselect={(index) => {
        current = index;
        message = "";
      }}
    />
  </nav>

  <main>
    {#if draft}
      <PhotoPile {pile} onsave={saveAndNext} />
    {:else if !message}
      <p>no photos yet. try syncing</p>
    {/if}
  </main>

  <aside>
    {#if draft}
      <div class="details">
        <section>
          <h2>this photo</h2>
          <p>{draft.status}</p>
          <button onclick={toggleHidden} disabled={busy}>
            {draft.photo.hidden ? "show on the site" : "hide from the site"}
          </button>
        </section>
        <CropPreview {draft} />
      </div>
      <section class="keys">
        <h2>shortcuts</h2>
        <dl>
          <dt><kbd>⌘ enter</kbd></dt>
          <dd>save and next</dd>
          <dt><kbd>←</kbd> <kbd>→</kbd></dt>
          <dd>change photo</dd>
        </dl>
      </section>
    {/if}
  </aside>

  <footer>
    <button class="center" onclick={centerPoint} disabled={!draft}>
      center <span>the</span> point
    </button>
    <button onclick={() => go(-1)} disabled={!draft}>back</button>
    <button class="main" onclick={saveAndNext} disabled={!draft || busy}>
      save and next
    </button>
  </footer>
</div>

<style>
  .admin {
    --tallest: max(14rem, 100dvh - 22rem);
    display: grid;
    grid-template:
      "header header header" auto
      "nav main aside" 1fr
      "nav footer aside" auto / 17rem minmax(0, 1fr) 21rem;
    height: 100dvh;
    color: #1b2430;
    font:
      1rem/1.5 system-ui,
      sans-serif;
    background: #e9edf2;
  }

  /* :where lets any component restyle its own buttons */
  :global(:where(.admin button)) {
    box-sizing: border-box;
    min-height: 2.25rem;
    padding: 0 0.875rem;
    color: inherit;
    font: inherit;
    background: #fff;
    border: 1px solid #a9b3bf;
    border-radius: 6px;
    cursor: pointer;
  }

  :global(:where(.admin button:disabled)) {
    opacity: 0.5;
    cursor: default;
  }

  :global(:where(.admin :focus-visible)) {
    outline: 3px solid #2f7de1;
    outline-offset: 2px;
  }

  header {
    display: flex;
    grid-area: header;
    gap: 0.25rem 1.25rem;
    align-items: center;
    padding: 0.75rem 1.25rem;
    background: #fff;
    border-bottom: 1px solid #cfd6de;
  }

  h1 {
    margin: 0;
    font-size: 1.25rem;
  }

  header p {
    margin: 0;
    color: #55606e;
  }

  header [role="status"] {
    flex: 1;
    text-align: end;
  }

  nav {
    display: grid;
    grid-area: nav;
    min-height: 0;
    padding: 0.5rem;
    border-inline-end: 1px solid #cfd6de;
  }

  main {
    display: grid;
    grid-area: main;
    min-height: 0;
    overflow: hidden auto;
  }

  aside {
    display: grid;
    grid-area: aside;
    grid-template-rows: minmax(0, 1fr) auto;
    min-height: 0;
    border-inline-start: 1px solid #cfd6de;
  }

  .details {
    min-height: 0;
    padding: 1.25rem;
    overflow-y: auto;
    /* a scroll bar appearing would squeeze the controls */
    scrollbar-gutter: stable;
  }

  .details > :global(section + section) {
    margin-top: 1.5rem;
    padding-top: 1.5rem;
    border-top: 1px solid #cfd6de;
  }

  h2 {
    margin: 0 0 0.25rem;
    font-size: 1rem;
  }

  section p {
    margin: 0 0 0.75rem;
    color: #55606e;
  }

  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.375rem 0.75rem;
    margin: 0.5rem 0 0;
    color: #55606e;
  }

  dd {
    margin: 0;
  }

  kbd {
    padding: 0.125rem 0.375rem;
    color: #1b2430;
    font: inherit;
    font-size: 0.875rem;
    background: #fff;
    border: 1px solid #cfd6de;
    border-radius: 4px;
  }

  /* always in the corner, whatever the crop preview does */
  .keys {
    padding: 1rem 1.25rem;
    border-top: 1px solid #cfd6de;
  }

  /* a phone has no keyboard to use them with */
  @media (hover: none) {
    .keys {
      display: none;
    }
  }

  footer {
    display: flex;
    grid-area: footer;
    gap: 0.5rem;
    padding: 0.75rem 1.25rem;
    background: #fff;
    border-top: 1px solid #cfd6de;
  }

  /* a tight bar shrinks "save and next" first, and never splits a label */
  footer button {
    min-width: max-content;
  }

  /* pushes the other two to the right */
  .center {
    margin-inline-end: auto;
  }

  .main {
    flex: 0 1 14rem;
    color: #fff;
    background: #17375e;
    border-color: #17375e;
  }

  @media (width < 64rem) {
    .admin {
      --tallest: 55dvh;
      display: block;
      height: auto;
      min-height: 100dvh;
      padding-bottom: 5rem;
    }

    header {
      flex-wrap: wrap;
    }

    header [role="status"] {
      flex-basis: 100%;
      order: 1;
      text-align: start;
    }

    header button {
      margin-inline-start: auto;
    }

    nav {
      border: 0;
      border-bottom: 1px solid #cfd6de;
    }

    aside {
      display: block;
      max-width: 30rem;
      margin: auto;
      border: 0;
    }

    footer {
      position: fixed;
      inset: auto 0 0;
    }
  }

  /* a phone only has room for three short buttons */
  @media (width < 34rem) {
    footer {
      flex-wrap: wrap;
      gap: 0.375rem;
      padding-inline: 0.75rem;
    }

    .center span {
      display: none;
    }

    .main {
      flex: 1;
    }
  }
</style>
