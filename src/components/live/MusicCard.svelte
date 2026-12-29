<script lang="ts">
  import type { Music, Playlist } from "../../shared/live";
  import { clock, positionAt } from "./progress";

  const { music, clockAhead }: { music: Music; clockAhead: number } = $props();

  let now = $state(Date.now());
  const song = $derived(music.song);
  const progress = $derived(music.progress);
  const position = $derived(progress && positionAt(progress, now - clockAhead));

  const labels = {
    playing: "listening to",
    recent: "last listened to",
    down: "can't reach spotify right now. last listened to",
  };

  /** the last picture that didn't load, so it's left out instead of broken */
  let missing = $state<string | null>(null);

  $effect(() => {
    if (!progress) return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });
</script>

{#if song}
  <section aria-label="music">
    <p>{labels[music.status]}</p>
    {#if song.art}
      <!-- spotify's rules: never crop it or put anything on top of it -->
      <img src={song.art} alt="" width="160" referrerpolicy="no-referrer" />
    {/if}
    <h2>{song.title}</h2>
    <ul>
      {#each song.artists as artist, index (index)}
        <li>
          {#if artist.picture}
            <img
              src={artist.picture}
              alt=""
              width="48"
              referrerpolicy="no-referrer"
            />
          {/if}
          {#if artist.url}
            <a href={artist.url}>{artist.name}</a>
          {:else}
            {artist.name}
          {/if}
        </li>
      {/each}
    </ul>
    <p>on {song.album}</p>
    {#if song.playlist}
      {@render playlist(song.playlist)}
    {/if}
    {#if progress && position !== null}
      <progress aria-label="how far in" value={position} max={progress.length}
      ></progress>
      <p>{clock(position)} of {clock(progress.length)}</p>
    {/if}
    <a href={song.url}>listen on spotify</a>
  </section>
{/if}

{#snippet playlist({ name, url, picture }: Playlist)}
  <p>
    from
    {#if picture && picture !== missing}
      <img
        src={picture}
        alt=""
        width="48"
        referrerpolicy="no-referrer"
        onerror={() => (missing = picture)}
      />
    {/if}
    <a href={url}>{name}</a>
  </p>
{/snippet}
