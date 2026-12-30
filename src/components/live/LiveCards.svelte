<script lang="ts">
  import { onMount } from "svelte";
  import { LiveFeed } from "./feed.svelte";
  import CodingCard from "./CodingCard.svelte";
  import FocusLine from "./FocusLine.svelte";
  import GameCard from "./GameCard.svelte";
  import MusicCard from "./MusicCard.svelte";

  const feed = new LiveFeed();
  onMount(() => feed.start());
</script>

{#if feed.state}
  <FocusLine
    focus={feed.state.focus}
    isCoding={feed.state.coding.status === "coding"}
  />
  <MusicCard music={feed.state.music} clockAhead={feed.clockAhead} />
  <GameCard games={feed.state.games} />
  <CodingCard coding={feed.state.coding} />
{/if}
