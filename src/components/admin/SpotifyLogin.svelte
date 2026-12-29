<script lang="ts">
  import { onMount } from "svelte";

  interface Status {
    available: boolean;
    endsAt: number | null;
  }

  const MONTH = 30 * 24 * 60 * 60 * 1000;

  let status = $state<Status | null>(null);
  let failed = $state(false);
  const endsAt = $derived(status?.endsAt ?? null);
  const needed = $derived(endsAt === null || endsAt < Date.now() + MONTH);
  const day = $derived(
    endsAt &&
      new Date(endsAt)
        .toLocaleDateString("en-US", { month: "long", day: "numeric" })
        .toLowerCase(),
  );

  onMount(async () => {
    // where the login sends me if it didn't work
    failed = new URLSearchParams(location.search).get("spotify") === "failed";
    const response = await fetch("/api/admin/spotify").catch(() => null);
    if (response?.ok) status = await response.json();
  });
</script>

{#if status?.available}
  <p class="spotify">
    {#if day}spotify login ends {day}{:else if failed}that didn't work{/if}
    {#if needed}
      <a href="/api/admin/spotify/login">
        {day ? "log in again" : "connect spotify"}
      </a>
    {/if}
  </p>
{/if}

<style>
  .spotify {
    margin: 0;
    color: #55606e;
  }

  a {
    color: #17375e;
  }
</style>
