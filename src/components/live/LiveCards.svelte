<script lang="ts">
  import { onMount } from "svelte";
  import { LiveFeed } from "./feed.svelte";
  import MusicCard from "./MusicCard.svelte";

  const feed = new LiveFeed();
  onMount(() => feed.start());
</script>

{#if feed.state}
  <MusicCard music={feed.state.music} clockAhead={feed.clockAhead} />
{/if}
