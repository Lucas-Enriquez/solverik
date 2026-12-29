<script lang="ts">
  import type { Session } from '../app/session.svelte.ts'
  import { PUZZLES, type PuzzleId } from '../cube/puzzles.ts'

  let { session }: { session: Session } = $props()
  let opening = $state(false)
  const kinds = Object.entries(PUZZLES) as [PuzzleId, (typeof PUZZLES)[PuzzleId]][]

  async function open() {
    opening = true
    await session.startCamera()
    opening = false
  }
</script>

<section class="panel">
  <p class="name">Solverik</p>
  <div class="pitch">
    <h1>Mostrale tu cubo a la cámara.</h1>
    <p>
      {#if session.puzzle === 'mirror'}
        Mide cuánto sobresale cada pieza y te marca cada giro con flechas sobre el cubo, en vivo,
        hasta armarlo en 21 movimientos o menos.
      {:else}
        Lee las seis caras y te marca cada giro con flechas sobre el cubo, en vivo, hasta armarlo en
        21 movimientos o menos.
      {/if}
    </p>
  </div>
  <fieldset class="kinds">
    <legend class="sr-only">Qué cubo tenés</legend>
    {#each kinds as [id, { name }]}
      <label>
        <input class="sr-only" type="radio" value={id} bind:group={session.puzzle} />
        {name}
      </label>
    {/each}
  </fieldset>
  <div class="actions">
    <button class="primary" onclick={open} disabled={opening}>Encender la cámara</button>
    <button class="quiet" onclick={() => session.enterByHand()}>Cargarlo a mano</button>
    <button class="quiet" onclick={() => session.newMix()} disabled={session.generating}>
      {session.generating ? 'Preparando la mezcla…' : 'Mezcla para competir'}
    </button>
  </div>
  {#if session.cameraError}
    <p role="alert">{session.cameraError}</p>
  {:else if session.generatorFailed}
    <p role="alert">No pude preparar la mezcla. Revisá la conexión y probá de nuevo.</p>
  {:else}
    <p class="note">El video se analiza en tu navegador. No se graba ni se envía.</p>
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
    font-size: clamp(1.9rem, min(1.4rem + 3.1vw, 10.5dvh), 4.4rem);
  }

  .kinds {
    display: flex;
    gap: 1.4rem;
    margin: 0;
    padding: 0;
    border: 0;
    font-size: 1.35rem;
    font-weight: 720;
    font-stretch: 112%;
  }

  .kinds label {
    padding-block: 0.2rem;
    border-bottom: 4px solid transparent;
    color: var(--ink-soft);
    cursor: pointer;
  }

  .kinds label:hover {
    color: var(--ink);
  }

  .kinds label:has(:checked) {
    border-color: currentColor;
    color: var(--ink);
  }

  .kinds label:has(:focus-visible) {
    outline: 3px solid var(--ink);
    outline-offset: 5px;
  }

  /* Celular apaisado: que los botones entren sin desplazar. */
  @media (max-height: 480px) {
    .panel {
      gap: 0.7rem;
    }
  }

  .note {
    color: var(--ink-soft);
    font-size: 0.88rem;
  }
</style>
