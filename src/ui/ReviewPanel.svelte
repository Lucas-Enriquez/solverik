<script lang="ts">
  import type { Session } from '../app/session.svelte.ts'
  import { describeProblem } from '../cube/describe.ts'
  import { byHeight, heightOf, millimeters } from '../cube/mirror.ts'
  import { COLORS } from '../cube/palette.ts'
  import { PUZZLES } from '../cube/puzzles.ts'
  import Net from './Net.svelte'

  let { session }: { session: Session } = $props()
  let brush = $state(1)

  /** Con tantas dudas es más rápido volver a mostrar las caras que corregir una por una. */
  const MANY_DOUBTS = 10

  const byHand = $derived(!session.scans.length && !session.views.length)
  const mirror = $derived(session.puzzle === 'mirror')
  const heights = $derived([0, 1, 2, 3, 4, 5].map((side) => heightOf(session.shape, side)))
  const names = $derived(
    mirror ? heights.map((height) => `altura ${height}`) : COLORS.map((c) => c.name),
  )
  /** Los seis valores para pintar, en el orden de las teclas: por color, o de menor a mayor altura. */
  const brushes = $derived(mirror ? byHeight(session.shape) : [0, 1, 2, 3, 4, 5])
  const cells = $derived(session.facelets.map((c) => (c < 0 ? null : `var(--c${c})`)))
  const problems = $derived(session.check.ok ? [] : session.check.problems)
  const wrong = $derived(problems.flatMap((p) => (p.kind === 'pieces' ? p.facelets : [])))
  const solved = $derived(session.facelets.every((c, i) => c === Math.floor(i / 9)))

  function onkeydown({ key }: KeyboardEvent) {
    brush = brushes[Number(key) - 1] ?? brush
  }
</script>

<svelte:window {onkeydown} />

<section class="panel">
  <h1>{!byHand ? '¿Es tu cubo?' : mirror ? 'Marcá las alturas.' : 'Pintá tu cubo.'}</h1>
  {#if mirror}
    <p>
      {PUZZLES.mirror.grab}
      {#if byHand}
        El número dice cuánto sobresale esa cara de la pieza, del corte al borde.
      {/if}
    </p>
  {:else}
    <p>Agarralo con el centro <b>blanco arriba</b> y el <b>verde mirándote</b>.</p>
  {/if}

  <Net
    {cells}
    {wrong}
    doubtful={session.doubtful}
    {names}
    marks={mirror ? session.facelets.map((side) => (side < 0 ? null : `${heights[side]}`)) : undefined}
    onpaint={(facelet) => session.paint(facelet, brush)}
  />

  <fieldset class={['palette', mirror && 'heights']}>
    <legend class="sr-only">{mirror ? 'Altura para marcar' : 'Color para pintar'}</legend>
    {#each brushes as side, i}
      <label
        style:background="var(--c{side})"
        style:color="var(--on{side})"
        title="{names[side]} ({i + 1})"
      >
        <input class="sr-only" type="radio" value={side} bind:group={brush} />
        <span class="sr-only">{names[side]}</span>
        {#if mirror}
          <span aria-hidden="true">{heights[side]}</span>
          <small>{millimeters(session.shape, side)} mm</small>
        {/if}
      </label>
    {/each}
  </fieldset>
  {#if mirror && byHand}
    <button class="quiet flip" onclick={() => session.flipShape()}>
      En mi cubo el centro {session.shape[1] > 0 ? 'izquierdo' : 'derecho'} sobresale más
    </button>
  {/if}

  <div class="messages" aria-live="polite">
    {#if session.misheld}
      <p>
        Me parece que empezaste por el tercer centro más salido, no por el segundo. Ya lo acomodé:
        fijate que el dibujo sea igual a tu cubo.
      </p>
    {/if}
    {#if session.doubtful.length > MANY_DOUBTS}
      <p>
        La lectura no me cierra. Probá de nuevo con más luz
        {mirror ? 'y cada cara bien de frente.' : 'y sin reflejos.'}
      </p>
    {:else if session.doubtful.length}
      <p>
        No estoy seguro de los marcados con “?”. Elegí {mirror ? 'la altura' : 'el color'} y tocá la
        casilla para corregir.
      </p>
    {:else if !byHand && session.check.ok && !session.alternative && !session.misheld}
      <p>Si algo no coincide, elegí {mirror ? 'la altura' : 'el color'} y tocá la casilla.</p>
    {/if}
    {#each problems as problem}
      <p>{describeProblem(problem, session.puzzle, session.shape)}</p>
    {/each}
    {#if session.cameraError}
      <p>{session.cameraError}</p>
    {/if}
    {#if session.solverFailed}
      <p>No pude calcular la solución. Revisá la conexión y probá de nuevo.</p>
    {/if}
    {#if session.alternative}
      <p>
        Con esas caras hay dos cubos posibles. Compará el tuyo con el dibujo.
        <button class="quiet" onclick={() => session.useAlternative()}>Ver el otro</button>
      </p>
    {/if}
  </div>

  <div class="actions">
    <button
      class="primary"
      disabled={!session.check.ok || session.solving || (solved && session.goal === 'solve')}
      onclick={() => session.startSolving()}
    >
      {session.goal === 'mix' ? 'Mezclar' : solved ? 'Ya está armado' : 'Resolver'}
    </button>
    {#if byHand}
      <button class="quiet" onclick={() => session.restart()}>Volver al inicio</button>
    {:else}
      <button class="quiet" onclick={() => session.scanAgain()}>Escanear de nuevo</button>
    {/if}
  </div>
</section>

<style>
  b {
    font-weight: 700;
  }

  .palette {
    display: flex;
    gap: 5px;
    width: fit-content;
    margin: 0;
    padding: 5px;
    border: 0;
    border-radius: 9px;
    background: var(--ink);
  }

  .palette label {
    position: relative;
    width: 40px;
    height: 40px;
    border-radius: 6px;
    cursor: pointer;
  }

  .heights label {
    display: grid;
    place-content: center;
    justify-items: center;
    width: 52px;
    height: 46px;
    font-weight: 720;
    line-height: 1.1;
  }

  .heights small {
    font-size: 0.68rem;
    font-weight: 560;
  }

  .flip {
    align-self: start;
    padding: 0;
    text-align: left;
  }

  /* El color elegido lleva un punto de tinta, el mismo signo sobre los seis. */
  .palette label:has(:checked)::after {
    content: '';
    position: absolute;
    inset: 11px;
    border: 2px solid #fff;
    border-radius: 50%;
    background: var(--ink);
  }

  .heights.palette label:has(:checked)::after {
    inset: 3px;
    border-color: currentColor;
    border-radius: 4px;
    background: none;
  }

  .palette label:has(:focus-visible) {
    outline: 3px solid var(--ink);
    outline-offset: 7px;
  }

  .messages {
    display: grid;
    gap: 0.5rem;
  }

  .messages .quiet {
    padding: 0;
  }

  @media (max-width: 860px) and (orientation: portrait) {
    .panel :global(.net) {
      max-width: 300px;
    }
  }
</style>
