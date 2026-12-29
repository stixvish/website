<script lang="ts">
  import type { Games } from "../../shared/live";

  const { games }: { games: Games } = $props();

  const labels = {
    playing: "playing now",
    recent: "recently played",
    down: "can't reach xbox right now. recently played",
  };
</script>

{#if games.game}
  <section aria-label="games">
    <p>{labels[games.status]}</p>
    {#if games.game.art}
      <img
        src={games.game.art}
        alt=""
        width="160"
        referrerpolicy="no-referrer"
      />
    {/if}
    <h2>{games.game.title}</h2>
    <p>on {games.game.platform}</p>
    {#if games.game.url}
      <a href={games.game.url}>see it on xbox</a>
    {/if}
  </section>
{/if}
