<!--
  Mezcla para competir: los mismos giros para dos cubos. Se puede aplicar con la cámara, que
  además acepta un cubo desarmado, o paso a paso en 3D.
-->
<script lang="ts">
  import type { Session } from '../app/session.svelte.ts'
  import { formatMove } from '../cube/cube.ts'
  import ShareMix from './ShareMix.svelte'

  let { session }: { session: Session } = $props()
  let opening = $state(false)

  async function useCamera() {
    opening = true
    await session.startCamera()
    opening = false
  }
</script>

<section class="panel">
  <p class="name">Mezcla para competir</p>
  <div class="pitch">
    <h1>Dos cubos, la misma mezcla.</h1>
    <p>
      Mostrame tu cubo, armado o no, y te marco los giros que lo dejan así. Tu compa abre el link y
      hace lo mismo con el suyo.
    </p>
  </div>
  <ol class="scramble" aria-label="Mezcla, {session.scramble.length} giros">
    {#each session.scramble as move}
      <li
        style:background="var(--c{move.face})"
        style:color="var(--on{move.face})"
      >
        {formatMove(move)}
      </li>
    {/each}
  </ol>
  <div class="actions">
    <button class="primary" onclick={useCamera} disabled={opening}>Mezclar con la cámara</button>
    <ShareMix moves={session.scramble} puzzle={session.puzzle} />
    <button class="quiet" onclick={() => session.mixByHand()}>Seguirla en 3D</button>
    <button class="quiet" onclick={() => session.newMix()} disabled={session.generating}>
      {session.generating ? 'Preparando…' : 'Otra mezcla'}
    </button>
    <button class="quiet" onclick={() => session.restart()}>Inicio</button>
  </div>
  {#if session.cameraError}
    <p role="alert">{session.cameraError}</p>
  {:else if session.generatorFailed}
    <p role="alert">No pude preparar otra mezcla. Probá de nuevo.</p>
  {/if}
</section>

<style>
  .name {
    font-weight: 800;
    font-stretch: 125%;
    letter-spacing: -0.02em;
  }

  .pitch {
    display: grid;
    gap: 1rem;
    margin-top: auto;
  }

  h1 {
    font-size: clamp(1.9rem, min(1.4rem + 2.6vw, 9dvh), 3.8rem);
  }

  /* Los mismos colores que la cinta de giros: la cara de cada giro se reconoce de un vistazo. */
  .scramble {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    padding: 5px;
    border-radius: 9px;
    background: var(--ink);
    list-style: none;
  }

  .scramble li {
    display: grid;
    place-items: center;
    min-width: 2.6rem;
    height: 2.4rem;
    padding-inline: 0.3rem;
    border-radius: 6px;
    font-size: 1.05rem;
    font-weight: 760;
    font-stretch: 110%;
  }
</style>
