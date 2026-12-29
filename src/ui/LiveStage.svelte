<!--
  Video en vivo con el próximo giro dibujado sobre el cubo. Cuando la cámara ve que el giro se
  hizo, avanza sola; si ve otro, corrige la solución.
-->
<script lang="ts">
  import { type Camera, everyFrame } from '../app/camera.ts'
  import type { Session } from '../app/session.svelte.ts'
  import { TILE_REACH, tilesAt } from '../cube/mirror.ts'
  import { Follower, type Sight, type Step } from '../live/follow.ts'
  import { colorOptics, mirrorOptics } from '../live/optics.ts'
  import { guideFor } from '../live/view.ts'
  import Guide from './Guide.svelte'

  let { session, camera }: { session: Session; camera: Camera } = $props()

  // Ni el tipo de cubo, ni su paleta, ni su forma cambian mientras se resuelve: salen del escaneo.
  // svelte-ignore state_referenced_locally
  const { vision, puzzle, palette, seenShape, shape } = session
  /** Mira un cuadro. `follow` lo interpreta aparte: para entonces la app pudo haber avanzado. */
  type Look = (frame: ImageBitmap) => Promise<{ width: number; height: number; follow: () => Step }>
  const look: Look = puzzle === 'mirror' ? lookAtShapes() : lookAtColors()

  function lookAtColors(): Look {
    const follower = new Follower(colorOptics(palette))
    return async (frame) => {
      const { face, ...size } = await vision.look(frame, { track: true })
      return { ...size, follow: () => follower.push(face, session.now, session.current) }
    }
  }

  function lookAtShapes(): Look {
    const follower = new Follower(mirrorOptics(seenShape))
    return async (frame) => {
      const { face, ...size } = await vision.lookMirror(frame, { track: true })
      const seen = face && { lattice: face.lattice, reading: face.spans }
      return { ...size, follow: () => follower.push(seen, session.now, session.current) }
    }
  }

  let size = $state.raw({ width: 0, height: 0 })
  let sight = $state.raw<Sight | null>(null)
  /** Cuenta los giros confirmados, para el destello. */
  let confirmed = $state(0)

  /** Con la cara ya girada la flecha no va más: invitaría a girarla otra vez. */
  const turned = $derived(session.watch.status === 'turned')
  const guide = $derived(
    sight && session.current && !turned ? guideFor(session.current, sight.pose) : null,
  )
  const tiles = $derived(
    sight && puzzle === 'mirror' ? tilesAt(session.now, shape, sight.pose) : undefined,
  )
  /** Contorno de la cara. */
  const edge = puzzle === 'mirror' ? TILE_REACH : 1.5
  const matrix = $derived.by(() => {
    if (!sight) return ''
    const { x, y, ux, uy, vx, vy } = sight.lattice
    return `matrix(${ux} ${uy} ${vx} ${vy} ${x} ${y})`
  })

  async function analyze(frame: ImageBitmap) {
    const seen = await look(frame)
    if (session.phase !== 'solve') return
    if (seen.width !== size.width || seen.height !== size.height)
      size = { width: seen.width, height: seen.height }
    const step = seen.follow()
    sight = step.sight
    const pose = step.sight?.pose ?? null
    const { watch } = session
    if (
      watch.status !== step.status ||
      watch.pose?.face !== pose?.face ||
      watch.pose?.rotation !== pose?.rotation
    )
      session.watch = { status: step.status, pose }
    if (step.moved) {
      const outcome = session.observe(step.moved)
      if (outcome === 'advanced') {
        confirmed++
        navigator.vibrate?.(30)
      } else if (outcome === 'corrected') navigator.vibrate?.([40, 70, 40])
    }
  }

  function play(video: HTMLVideoElement) {
    video.srcObject = camera.stream
    video.play().catch(() => {})
    const stop = everyFrame(video, analyze)
    return () => {
      stop()
      session.watch = { status: 'searching', pose: null }
    }
  }
</script>

<!-- El estado del seguimiento queda a la vista de las pruebas, que esperan a que la app reaccione. -->
<div class="stage" data-status={session.watch.status} data-face={session.watch.pose?.face}>
  <div class={['mirror', camera.mirrored && 'mirrored']}>
    <!-- svelte-ignore a11y_media_has_caption -->
    <video {@attach play} playsinline muted></video>
    {#if size.width}
      <svg viewBox="0 0 {size.width} {size.height}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        {#if sight}
          <g transform={matrix}>
            {#if guide}
              <Guide {guide} {tiles} />
            {:else if turned}
              <rect class="waiting" x={-edge} y={-edge} width={2 * edge} height={2 * edge} rx="0.24" />
            {/if}
            {#key confirmed}
              {#if confirmed}
                <rect class="confirmed" x={-edge} y={-edge} width={2 * edge} height={2 * edge} rx="0.24" />
              {/if}
            {/key}
          </g>
        {/if}
      </svg>
    {/if}
  </div>
</div>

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

  /* Giro hecho de frente, a la espera de ver otra cara que lo confirme. */
  .waiting {
    fill: none;
    stroke: #fff;
    stroke-width: 0.09px;
    stroke-dasharray: 0.3px 0.22px;
  }

  /* Al confirmar un giro, el contorno de la cara se abre y se apaga. */
  .confirmed {
    fill: none;
    stroke: #fff;
    stroke-width: 0.12px;
    transform-box: fill-box;
    transform-origin: center;
    animation: confirmed 0.5s var(--out) forwards;
  }

  @keyframes confirmed {
    from {
      opacity: 1;
      transform: scale(1);
    }

    to {
      opacity: 0;
      transform: scale(1.25);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .confirmed {
      animation-duration: 0.01s;
    }
  }
</style>
