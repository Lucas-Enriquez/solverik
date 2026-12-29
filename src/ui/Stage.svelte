<script lang="ts">
  import type { Attachment } from 'svelte/attachments'
  import { DEMO_MOVES, DEMO_START, type Session } from '../app/session.svelte.ts'
  import { invertMove } from '../cube/cube.ts'
  import type { CubeScene } from '../scene/CubeScene.ts'

  let { session }: { session: Session } = $props()
  let scene = $state.raw<CubeScene>()

  // Three.js va en su propio chunk: el texto y los botones no lo esperan.
  const mountScene: Attachment<HTMLCanvasElement> = (canvas) => {
    let created: CubeScene | undefined
    let gone = false
    import('../scene/CubeScene.ts').then(({ CubeScene }) => {
      if (gone) return
      created = new CubeScene(canvas)
      scene = created
    })
    return () => {
      gone = true
      created?.dispose()
    }
  }

  async function playDemo(cube: CubeScene, signal: AbortSignal) {
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    cube.show(DEMO_START)
    cube.lookHome()
    while (!still) {
      await wait(1100)
      for (const move of DEMO_MOVES) {
        if (signal.aborted) return
        await cube.turn(move)
        await wait(420)
      }
      await wait(1800)
      if (signal.aborted) return
      cube.show(DEMO_START)
    }
  }

  let shownStep = 0

  $effect(() => {
    scene?.setShape(session.puzzle === 'mirror' ? session.shape : null)
  })

  $effect(() => {
    if (!scene) return
    const cube = scene
    if (session.phase === 'intro') {
      const abort = new AbortController()
      playDemo(cube, abort.signal)
      return () => abort.abort()
    }
    if (session.phase === 'mix') {
      // Así va a quedar: el cubo armado después de la mezcla.
      cube.hint(null)
      cube.lookHome()
      cube.show(session.target)
      shownStep = 0
      return
    }
    if (session.phase === 'review') {
      cube.hint(null)
      cube.lookHome()
      cube.show(session.facelets)
      shownStep = 0
      return
    }
    if (session.phase === 'solve') {
      const { step, moves } = session
      const from = shownStep
      shownStep = step
      let stale = false
      const arrive = async () => {
        if (step === from + 1) await cube.turn(moves[from])
        else if (step === from - 1) await cube.turn(invertMove(moves[step]))
        else {
          cube.hint(null)
          cube.show(session.stateAt(step))
        }
        if (stale) return
        if (moves[step]) cube.hint(moves[step])
        else cube.lookHome()
      }
      arrive()
      return () => {
        stale = true
      }
    }
  })
</script>

<div class="stage">
  <canvas {@attach mountScene} aria-hidden="true"></canvas>
</div>

<style>
  .stage {
    background: var(--stage);
  }

  canvas {
    display: block;
    width: 100%;
    height: 100%;
    cursor: grab;
    touch-action: none;
  }

  canvas:active {
    cursor: grabbing;
  }
</style>
