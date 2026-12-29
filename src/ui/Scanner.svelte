<script lang="ts">
  import { type Camera, everyFrame, listCameras } from '../app/camera.ts'
  import type { Session } from '../app/session.svelte.ts'
  import { COLORS } from '../cube/palette.ts'
  import { GUIDE_PITCH, type Seen } from '../vision/protocol.ts'
  import { FaceTracker, type Tracking } from '../vision/tracker.ts'
  import { flyToNet } from './fly.ts'
  import Net from './Net.svelte'

  let { session, camera }: { session: Session; camera: Camera } = $props()

  const tracker = new FaceTracker()
  let seen = $state.raw<Seen>()
  let tracking = $state.raw<Tracking>({ state: 'searching' })
  let overlay = $state<SVGSVGElement>()
  let useGuide = false

  const face = $derived(seen?.face)
  const progress = $derived(tracking.state === 'holding' ? tracking.progress : 1)

  const cells = $derived.by(() => {
    const out: (string | null)[] = Array(54).fill(null)
    session.scans.forEach((scan, i) => {
      scan.css.forEach((css, k) => {
        out[session.slots[i] * 9 + k] = css
      })
    })
    return out
  })

  const headline = $derived.by(() => {
    if (session.scans.length === 6) return 'Las tengo todas.'
    if (tracking.state === 'known') return 'Esa ya la tengo. Mostrame otra.'
    if (tracking.state === 'holding') return 'Quieto ahí…'
    if (!session.scans.length) return 'Mostrame una cara de frente.'
    const missing = COLORS.filter((_, i) => !session.slots.includes(i)).map((c) => c.feminine)
    if (missing.length === 1) return `Falta la ${missing[0]}.`
    return `Faltan ${missing.length} caras.`
  })

  async function analyze(frame: ImageBitmap) {
    const forced = useGuide
    useGuide = false
    const next = await session.vision.look(frame, { useGuide: forced })
    if (session.scans.length === 6) return
    seen = next
    const known = session.scans.map((s) => s.reading)
    const result = tracker.push(next.face, known)
    if (next.face && (result.state === 'captured' || (forced && result.state !== 'known'))) {
      const reading = result.state === 'captured' ? result.reading : next.face.reading
      session.addScan({ ...next.face, reading })
      tracker.reset()
      tracking = { state: 'searching' }
      if (overlay) flyToNet(overlay, next.face.css, session.slots.at(-1)!)
      if (session.scans.length === 6) setTimeout(() => session.finishScan(), 650)
    } else tracking = result
  }

  function play(video: HTMLVideoElement) {
    video.srcObject = camera.stream
    video.play().catch(() => {})
    return everyFrame(video, analyze)
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.code !== 'Space' || event.target instanceof HTMLButtonElement) return
    event.preventDefault()
    useGuide = true
  }

  const corners = (i: number) => {
    const { x, y, ux, uy, vx, vy } = face!.lattice
    const col = (i % 3) - 1
    const row = Math.floor(i / 3) - 1
    const half = 0.41
    return [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half],
    ]
      .map(([a, b]) => `${x + (col + a) * ux + (row + b) * vx},${y + (col + a) * uy + (row + b) * vy}`)
      .join(' ')
  }
</script>

<svelte:window {onkeydown} />

<div class="stage">
  <div class={['mirror', camera.mirrored && 'mirrored']}>
    <!-- svelte-ignore a11y_media_has_caption -->
    <video {@attach play} playsinline muted></video>
    {#if seen}
      <svg
        bind:this={overlay}
        viewBox="0 0 {seen.width} {seen.height}"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        {#if face}
          <g class={{ known: tracking.state === 'known' }}>
            {#each face.css as css, i}
              <polygon points={corners(i)} fill={css} fill-opacity={progress} />
            {/each}
          </g>
        {:else if session.scans.length < 6}
          {const pitch = $derived(Math.min(seen.width, seen.height) * GUIDE_PITCH)}
          {#each [0, 1, 2, 3, 4, 5, 6, 7, 8] as i}
            <rect
              class="guide"
              x={seen.width / 2 + ((i % 3) - 1.42) * pitch}
              y={seen.height / 2 + (Math.floor(i / 3) - 1.42) * pitch}
              width={pitch * 0.84}
              height={pitch * 0.84}
              rx={pitch * 0.1}
            />
          {/each}
        {/if}
      </svg>
    {/if}
  </div>
</div>

<section class="panel">
  <h1 aria-live="polite">{headline}</h1>
  <Net {cells} onface={(f) => session.dropScan(f)} />
  <p>En cualquier orden y como te quede cómodo: el lado para arriba lo deduzco yo.</p>
  <div class="actions">
    <button class="primary" onclick={() => (useGuide = true)}>Capturar ahora</button>
    <button class="quiet" onclick={() => session.enterByHand()}>Cargarlo a mano</button>
  </div>
  {#await listCameras() then cameras}
    {#if cameras.length > 1}
      <label>
        Cámara
        <select
          value={camera.deviceId}
          onchange={(e) => session.startCamera(e.currentTarget.value)}
        >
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

  polygon {
    stroke: #fff;
    stroke-width: 1.6;
    stroke-linejoin: round;
  }

  .known polygon {
    fill-opacity: 0;
    stroke-opacity: 0.55;
    stroke-dasharray: 3 3;
  }

  .guide {
    fill: none;
    stroke: #fff;
    stroke-opacity: 0.5;
    stroke-width: 1;
  }

  h1 {
    min-height: 2.06em;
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
      min-height: 0;
    }

    p {
      display: none;
    }

    .panel :global(.net) {
      max-width: 260px;
    }
  }
</style>
