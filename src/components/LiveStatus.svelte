<script lang="ts">
  import { onMount } from "svelte";

  let text = $state("connecting");

  onMount(async () => {
    const response = await fetch("/api/live");
    text = response.ok ? "connected" : "unavailable";
  });
</script>

<p>live data: {text}</p>
