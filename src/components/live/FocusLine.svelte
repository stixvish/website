<script lang="ts">
  import type { FocusStatus } from "../../shared/live";

  const { focus }: { focus: FocusStatus | null } = $props();
</script>

{#if focus}
  <p>{focus} right now</p>
{/if}
