<script lang="ts">
  import type { Session } from '../app/session.svelte.ts'
  import { formatMove } from '../cube/cube.ts'
  import { describeMove } from '../cube/describe.ts'
  import { tilesAt } from '../cube/mirror.ts'
  import { cellsOf } from '../cube/pose.ts'
  import { PUZZLES } from '../cube/puzzles.ts'
  import { guideFor, moveOnScreen } from '../live/view.ts'
  import Guide from './Guide.svelte'
  import ShareMix from './ShareMix.svelte'

  let { session }: { session: Session } = $props()

  const AUTO_MS = 2600
  let auto = $state(false)

  const move = $derived(session.current)
  const total = $derived(session.moves.length)
  const mirrored = $derived(!!session.camera?.mirrored)
  /** En vivo, el giro se cuenta como se ve en pantalla; si no, con el cubo en la posición de siempre. */
  const pose = $derived(session.live ? session.watch.pose : null)
  const words = $derived(
    move && (pose ? describeMove(moveOnScreen(move, pose, mirrored), mirrored) : describeMove(move)),
  )
  const face = $derived(pose && cellsOf(pose).map((f) => `var(--c${session.now[f]})`))

  const tiles = $derived(
    pose && session.puzzle === 'mirror' ? tilesAt(session.now, session.shape, pose) : undefined,
  )
  const puzzle = $derived(PUZZLES[session.puzzle])

  const status = $derived.by(() => {
    if (session.slip === 'undo') return 'Ese giro no era. Deshacelo:'
    if (session.slip === 'finish') return 'Casi. Te falta esto:'
    switch (session.watch.status) {
      case 'searching':
        return 'Mostrale el cubo a la cámara.'
      case 'blind':
        return 'Desde acá no veo este giro. Hacelo y mostrame otra cara.'
      case 'orient':
        return puzzle.grab
      case 'covered':
        return 'Tus dedos tapan lo que necesito ver: correlos un poco.'
      case 'facing':
        return 'Hacé el giro y mostrame otra cara: de frente no distingo si giraste la cara o el cubo.'
      case 'turned':
        return 'Ahora mostrame otra cara para confirmarlo.'
      case 'lost':
        return 'No reconozco lo que veo.'
      default:
        return mirrored ? 'Las flechas marcan el lado que ve la cámara.' : 'Hacé el giro; sigo solo.'
    }
  })

  $effect(() => {
    if (!auto || !session.current || session.live) return
    const timer = setTimeout(() => session.advance(1), AUTO_MS)
    return () => clearTimeout(timer)
  })

  function go(by: 1 | -1) {
    auto = false
    session.advance(by)
  }

  function onkeydown(event: KeyboardEvent) {
    // Sobre un botón, la barra es del botón.
    const space = event.code === 'Space' && !(event.target instanceof HTMLButtonElement)
    if (event.key === 'ArrowLeft') go(-1)
    else if (event.key === 'ArrowRight' || space) go(1)
    else return
    event.preventDefault()
  }
</script>

<svelte:window {onkeydown} />

{#if move && words}
  <section
    class="panel"
    style:background="var(--c{move.face})"
    style:color="var(--on{move.face})"
  >
    <!-- Todo el panel avanza: con el cubo en las manos no hay que apuntar. -->
    <button class="next" onclick={() => go(1)}>
      <span class="sr-only">Giro {session.step + 1} de {total}. Siguiente.</span>
    </button>
    {#if session.live}
      <p class="hold" aria-live="polite">{status}</p>
    {:else}
      <p class="hold">{puzzle.hold}</p>
    {/if}
    <div class={['move', session.live && session.watch.status === 'turned' && 'waiting']} aria-live="assertive">
      {#if pose && face}
        <svg class={['scheme', mirrored && 'mirrored']} viewBox="-2.45 -2.45 4.9 4.9" aria-hidden="true">
          <Guide guide={guideFor(move, pose)} colors={face} {tiles} />
        </svg>
      {:else}
        <p class="glyph" aria-hidden="true">{formatMove(move)}</p>
      {/if}
      <h1>{words.where}, {words.how}.</h1>
    </div>
    <div class="actions">
      <button class="quiet" disabled={!session.step} onclick={() => go(-1)}>Anterior</button>
      {#if session.live}
        {#if session.watch.status === 'lost'}
          <button class="quiet" onclick={() => session.scanAgain()}>Volver a leer el cubo</button>
        {/if}
        <button class="quiet" onclick={() => (session.prefer3d = true)}>Ver en 3D</button>
      {:else}
        <button class="quiet" aria-pressed={auto} onclick={() => (auto = !auto)}>
          {auto ? 'Pausar' : 'Avanzar solo'}
        </button>
        <button class="quiet" onclick={() => session.followWithCamera()}>
          {session.camera ? 'Ver la cámara' : 'Seguir con la cámara'}
        </button>
      {/if}
      <button class="quiet" onclick={() => session.backToReview()}>{puzzle.fix}</button>
    </div>
  </section>
{:else if session.goal === 'mix'}
  <section class="panel">
    <div class="move">
      <h1 class="done long">Mezclado.</h1>
      <p>Quedó igual que la mezcla. Si tu compa usa el mismo link, arrancan con el mismo cubo.</p>
    </div>
    <div class="actions">
      <button class="primary" onclick={() => session.mixAnother()}>Mezclar otro cubo igual</button>
      <ShareMix moves={session.scramble} puzzle={session.puzzle} />
      <button class="quiet" onclick={() => session.openMix(session.scramble)}>Ver la mezcla</button>
      <button class="quiet" onclick={() => go(-1)}>Anterior</button>
    </div>
  </section>
{:else}
  <section class="panel">
    <div class="move">
      <h1 class="done">Armado.</h1>
      <p>Fueron {total} giros.</p>
    </div>
    <div class="actions">
      <button class="primary" onclick={() => session.restart()}>Resolver otro</button>
      <button class="quiet" onclick={() => go(-1)}>Anterior</button>
    </div>
  </section>
{/if}

<style>
  .panel {
    position: relative;
    transition: background-color 0.18s linear;
  }

  .next {
    position: absolute;
    inset: 0;
  }

  .next:focus-visible {
    outline-offset: -8px;
  }

  .hold {
    font-size: 0.95rem;
    font-weight: 560;
  }

  .move {
    display: grid;
    gap: 0.8rem;
    margin-block: auto;
    transition: opacity 0.18s linear;
  }

  .hold,
  .move {
    pointer-events: none;
  }

  /* El giro parece hecho: queda a la vista, pero el pedido ahora es la línea de arriba. */
  .waiting {
    opacity: 0.4;
  }

  .glyph {
    max-width: none;
    margin-left: -0.05em;
    font-size: clamp(7rem, min(23vw, 40dvh), 22rem);
    font-weight: 820;
    font-stretch: 125%;
    line-height: 0.8;
    letter-spacing: -0.05em;
    white-space: nowrap;
  }

  /* La cara ocupa 3 de las 4,9 unidades: el resto es lugar para la flecha. */
  .scheme {
    width: min(100%, 46dvh, 440px);
    height: auto;
    margin-left: -9%;
    overflow: visible;
  }

  .mirrored {
    transform: scaleX(-1);
  }

  .done {
    font-size: clamp(3rem, 7vw, 6.5rem);
  }

  /* Una palabra más larga en la misma columna. */
  .done.long {
    font-size: clamp(2.6rem, 5.2vw, 5rem);
  }

  .actions {
    position: relative;
  }

  .quiet:disabled {
    opacity: 0.45;
    text-decoration: none;
    cursor: default;
  }

  @media (max-width: 860px) and (orientation: portrait) {
    .glyph {
      font-size: 8.5rem;
    }

    /* En el celular la flecha ya está sobre el video, que necesita el lugar. */
    .scheme {
      display: none;
    }
  }
</style>
