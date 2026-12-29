<script lang="ts">
  import { Session } from './app/session.svelte.ts'
  import { mixInUrl, puzzleInUrl } from './app/share.ts'
  import { heightOf } from './cube/mirror.ts'
  import IntroPanel from './ui/IntroPanel.svelte'
  import LiveStage from './ui/LiveStage.svelte'
  import MirrorScanner from './ui/MirrorScanner.svelte'
  import MixPanel from './ui/MixPanel.svelte'
  import ReviewPanel from './ui/ReviewPanel.svelte'
  import Scanner from './ui/Scanner.svelte'
  import SolvePanel from './ui/SolvePanel.svelte'
  import Stage from './ui/Stage.svelte'
  import Tape from './ui/Tape.svelte'

  const session = new Session()
  // Un link con una mezcla abre directo en ella: es la de un compa.
  const shared = mixInUrl()
  if (shared) {
    session.puzzle = puzzleInUrl()
    session.openMix(shared)
  }

  /** Los grises de un Mirror, del lado más hundido al más salido, y el texto que va encima. */
  const GRAYS = ['#343a40', '#565e65', '#757d84', '#a1a8ae', '#c3c9cd', '#e5e8ea']
  const tones = $derived(
    session.puzzle === 'mirror'
      ? [0, 1, 2, 3, 4, 5]
          .map((side) => {
            const height = heightOf(session.shape, side)
            return `--c${side}: ${GRAYS[height - 1]}; --on${side}: ${height > 3 ? 'var(--ink)' : '#fff'}`
          })
          .join('; ')
      : '',
  )
</script>

<main class={session.phase} style={tones}>
  {#if session.phase === 'scan' && session.camera}
    {#if session.puzzle === 'mirror'}
      <MirrorScanner {session} camera={session.camera} />
    {:else}
      <Scanner {session} camera={session.camera} />
    {/if}
  {:else}
    {#if session.live && session.camera}
      <LiveStage {session} camera={session.camera} />
    {:else}
      <Stage {session} />
    {/if}
    {#if session.phase === 'intro'}
      <IntroPanel {session} />
    {:else if session.phase === 'mix'}
      <MixPanel {session} />
    {:else if session.phase === 'review'}
      <ReviewPanel {session} />
    {:else}
      <SolvePanel {session} />
    {/if}
  {/if}
  {#if session.phase === 'solve' && session.moves.length}
    <Tape {session} />
  {/if}
</main>

<style>
  main {
    display: grid;
    height: 100%;
    grid-template: 'stage panel' minmax(0, 1fr) 'tape tape' auto / minmax(0, 1fr) clamp(360px, 38vw, 620px);
  }

  main > :global(.stage) {
    grid-area: stage;
    min-width: 0;
    min-height: 0;
  }

  main > :global(.panel) {
    grid-area: panel;
    display: flex;
    flex-direction: column;
    gap: 1.6rem;
    min-height: 0;
    padding: var(--gutter);
    overflow-y: auto;
  }

  main > :global(.tape) {
    grid-area: tape;
  }

  @media (max-width: 860px) and (orientation: portrait) {
    main {
      grid-template: 'stage' minmax(0, 1fr) 'panel' auto 'tape' auto / minmax(0, 1fr);
    }

    main > :global(.panel) {
      gap: 1rem;
      max-height: 68dvh;
      padding-bottom: max(var(--gutter), env(safe-area-inset-bottom));
    }
  }
</style>
