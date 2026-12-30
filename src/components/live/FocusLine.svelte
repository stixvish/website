<script lang="ts">
  import type { FocusStatus } from "../../shared/live";

  interface Props {
    focus: FocusStatus | null;
    isCoding: boolean;
  }

  const { focus, isCoding }: Props = $props();
  // my phone only knows i'm working. my editor knows what on
  const word = $derived(focus === "working" && isCoding ? "coding" : focus);
</script>

{#if word}
  <p>{word} right now</p>
{/if}
