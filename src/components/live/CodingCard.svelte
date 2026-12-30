<script lang="ts">
  import type { Coding } from "../../shared/live";
  import { duration } from "./duration";

  const { coding }: { coding: Coding } = $props();
</script>

{#if coding.week}
  <section aria-label="coding">
    {#if coding.status === "coding"}
      <p>coding now</p>
    {:else if coding.status === "down"}
      <p>can't reach wakatime right now, so this may be old</p>
    {/if}
    <h2>{duration(coding.week.seconds)} of coding in the last 7 days</h2>
    <ul>
      {#each coding.week.languages as { name, seconds } (name)}
        <li>{name}, {duration(seconds)}</li>
      {/each}
    </ul>
  </section>
{/if}
