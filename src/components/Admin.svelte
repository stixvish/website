<script lang="ts">
  import { onMount } from "svelte";
  import type { AdminPhoto } from "../server/photos/store";
  import type { SyncResult } from "../server/photos/sync";
  import AdminPhotoCard from "./AdminPhotoCard.svelte";

  let photos = $state<AdminPhoto[]>([]);
  let status = $state("loading");
  let syncing = $state(false);

  const waiting = $derived(photos.filter((photo) => !photo.altText).length);

  async function load() {
    const response = await fetch("/api/admin/photos").catch(() => null);
    if (!response?.ok) {
      status = "couldn't load the photos. reload the page to log in again";
      return;
    }
    photos = await response.json();
    status = "";
  }

  async function sync() {
    syncing = true;
    status = "syncing. this can take half a minute";
    const response = await fetch("/api/admin/sync", { method: "POST" }).catch(
      () => null,
    );
    const result: SyncResult | null = response?.ok
      ? await response.json()
      : null;
    await load();
    status = result
      ? `added or updated ${result.saved}, removed ${result.removed}, ${result.waiting} still to come`
      : "that didn't work. a sync may already be running";
    syncing = false;
  }

  onMount(load);
</script>

<p>
  {photos.length} photos, {waiting} waiting for alt text
  <button onclick={sync} disabled={syncing}>sync now</button>
</p>
<p role="status">{status}</p>

<ul>
  {#each photos as photo (photo.id)}
    <li>
      <AdminPhotoCard {photo} onsave={(altText) => (photo.altText = altText)} />
    </li>
  {/each}
</ul>

<style>
  ul {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(18rem, 1fr));
    gap: 2rem;
    padding: 0;
    list-style: none;
  }
</style>
