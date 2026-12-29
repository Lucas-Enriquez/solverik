<!--
  Lectura de un Mirror. Sin colores no se puede saber qué cara es cada una, así que se piden en un
  orden: se empieza por la del frente y una flecha sobre el cubo dice para dónde darlo vuelta.
-->
<script lang="ts">
  import { type Camera, everyFrame, listCameras } from '../app/camera.ts'
  import type { Session } from '../app/session.svelte.ts'
  import { BLANK } from '../cube/cube.ts'
  import { NOMINAL_SHAPE, type Turn, tilesOf } from '../cube/mirror.ts'
  import type { Guide as Arrow } from '../live/view.ts'
  import type { BlocksView, Spans } from '../vision/blocks.ts'
  import { measuredNet, measuredTiles, ROUTE } from '../vision/decode-mirror.ts'
  import type { Seen } from '../vision/protocol.ts'
  import { BlocksTracker, type Tracking } from '../vision/tracker.ts'
  import Guide from './Guide.svelte'
  import Net from './Net.svelte'

  let { session, camera }: { session: Session; camera: Camera } = $props()

  const tracker = new BlocksTracker()
  let seen = $state.raw<Seen<BlocksView>>()
  let tracking = $state.raw<Tracking<Spans>>({ state: 'searching' })
  let force = false

  const face = $derived(seen?.face)
  const progress = $derived(tracking.state === 'holding' ? tracking.progress : 0)
  const matrix = $derived.by(() => {
    if (!face) return ''
    const { x, y, ux, uy, vx, vy } = face.lattice
    return `matrix(${ux} ${uy} ${vx} ${vy} ${x} ${y})`
  })
  const tiles = $derived(face && measuredTiles(face.spans))
  const count = $derived(session.views.length)
  const next = $derived(count > 0 && count < 6 ? ROUTE[count - 1] : null)

  /** Hacia dónde se va el frente, en la imagen sin espejar. */
  const TOWARD: Record<Turn, readonly [number, number]> = {
    left: [-1, 0],
    right: [1, 0],
    up: [0, -1],
    down: [0, 1],
  }
  /** Con la cara recién leída todavía a la vista, la flecha dice cómo pasar a la próxima. */
  const arrow = $derived.by((): Arrow | null => {
    if (!next || tracking.state !== 'known') return null
    const [dx, dy] = TOWARD[next.turn]
    return { kind: 'cube', dx, dy, half: next.times === 2 }
  })

  const request = $derived.by(() => {
    if (count === 6) return 'Las tengo todas.'
    if (!next) return 'El centro más salido, arriba. El segundo, hacia la cámara.'
    if (next.times === 2) return 'Ahora media vuelta hacia abajo.'
    if (next.turn === 'down') return 'Ahora volcalo un cuarto hacia abajo.'
    const left = (next.turn === 'left') !== camera.mirrored
    return `Giralo entero un cuarto hacia la ${left ? 'izquierda' : 'derecha'}.`
  })
  const headline = $derived.by(() => {
    if (count < 6 && tracking.state === 'holding' && progress > 0.1) return 'Quieto ahí…'
    if (count < 6 && tracking.state === 'partial') return 'No la veo entera: ponela bien de frente.'
    return request
  })

  /** Las que faltan se dibujan parejas, como un cubo sin leer. */
  const blank = tilesOf(BLANK, NOMINAL_SHAPE)
  /** Las caras medidas hasta ahora, en su lugar del desplegado. */
  const net = $derived(measuredNet(session.views))

  async function analyze(frame: ImageBitmap) {
    const forced = force
    force = false
    const result = await session.vision.lookMirror(frame, { track: true })
    if (session.views.length === 6) return
    seen = result
    const step = tracker.push(result.face, session.views)
    if (result.face && (step.state === 'captured' || forced)) {
      session.addView(step.state === 'captured' ? step.reading : result.face.spans)
      tracker.reset()
      tracking = { state: 'known' }
      navigator.vibrate?.(30)
      if (session.views.length === 6) setTimeout(() => session.finishViews(), 650)
    } else tracking = step
  }

  function play(video: HTMLVideoElement) {
    video.srcObject = camera.stream
    video.play().catch(() => {})
    return everyFrame(video, analyze)
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.code !== 'Space' || event.target instanceof HTMLButtonElement) return
    event.preventDefault()
    force = true
  }
</script>

<svelte:window {onkeydown} />

<div class="stage" data-views={count}>
  <div class={['mirror', camera.mirrored && 'mirrored']}>
    <!-- svelte-ignore a11y_media_has_caption -->
    <video {@attach play} playsinline muted></video>
    {#if seen}
      <svg viewBox="0 0 {seen.width} {seen.height}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        {#if tiles && count < 6}
          <g transform={matrix}>
            {#each tiles as tile}
              {#if tile}
                <rect
                  class={['tile', tracking.state === 'known' && 'known']}
                  x={tile.x - tile.width / 2 + 0.07}
                  y={tile.y - tile.height / 2 + 0.07}
                  width={tile.width - 0.14}
                  height={tile.height - 0.14}
                  rx="0.05"
                  fill-opacity={progress * 0.75}
                />
              {/if}
            {/each}
            {#if arrow}
              <Guide guide={arrow} />
            {/if}
          </g>
        {/if}
      </svg>
    {/if}
  </div>
</div>

<section class="panel">
  <h1 aria-live="polite">{headline}</h1>
  <Net cells={net.map((tile) => (tile ? 'var(--c2)' : null))} tiles={net.map((tile, f) => tile ?? blank[f])} />
  <p>
    {#if count}
      Entre una cara y otra no lo gires sobre sí mismo.
    {:else}
      Mido el ancho de cada pieza: mostrame cada cara bien de frente.
    {/if}
  </p>
  <div class="actions">
    <button class="primary" onclick={() => (force = true)}>Capturar ahora</button>
    {#if count && count < 6}
      <button class="quiet" onclick={() => session.dropView()}>Repetir la anterior</button>
    {/if}
    <button class="quiet" onclick={() => session.enterByHand()}>Cargarlo a mano</button>
  </div>
  {#await listCameras() then cameras}
    {#if cameras.length > 1}
      <label>
        Cámara
        <select value={camera.deviceId} onchange={(e) => session.startCamera(e.currentTarget.value)}>
          {#each cameras as { deviceId, label }, i}
            <option value={deviceId}>{label || `Cámara ${i + 1}`}</option>
          {/each}
        </select>
      </label>
    {/if}
  {/await}
</section>

<style>
  .stage {
    position: relative;
    overflow: hidden;
    background: var(--ink);
  }

  .mirror {
    position: absolute;
    inset: 0;
  }

  .mirrored {
    transform: scaleX(-1);
  }

  video,
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .tile {
    fill: #fff;
    stroke: #fff;
    stroke-width: 0.045px;
  }

  .known {
    stroke-opacity: 0.4;
  }

  h1 {
    flex: none;
    min-height: 3.09em;
  }

  label {
    display: flex;
    align-items: baseline;
    gap: 0.6rem;
    margin-top: auto;
    color: var(--ink-soft);
    font-size: 0.88rem;
  }

  select {
    min-width: 0;
    flex: 1;
    padding: 0.4em 0;
    border: 0;
    border-bottom: 1.5px solid currentColor;
    background: none;
    color: var(--ink);
  }

  @media (max-width: 860px) and (orientation: portrait) {
    h1 {
      min-height: 2.06em;
    }

    p {
      display: none;
    }

    .panel :global(.net) {
      max-width: 230px;
    }
  }
</style>
