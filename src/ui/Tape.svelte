<script lang="ts">
  import type { Session } from '../app/session.svelte.ts'
  import { formatMove } from '../cube/cube.ts'
  import { describeMove } from '../cube/describe.ts'

  let { session }: { session: Session } = $props()
</script>

<!-- Si la cámara vio un giro de más, la cinta crece con la corrección. -->
<ol
  class="tape"
  aria-label={session.goal === 'mix' ? 'Giros de la mezcla' : 'Giros de la solución'}
  style:--columns={Math.max(21, session.moves.length)}
>
  {#each session.moves as move, i}
    {const words = $derived(describeMove(move))}
    <li>
      <button
        class={{ done: i < session.step }}
        aria-current={i === session.step ? 'step' : undefined}
        aria-label="Ir al giro {i + 1}: {words.where}, {words.how}"
        style:background="var(--c{move.face})"
        style:color="var(--on{move.face})"
        onclick={() => (session.step = i)}
      >
        {formatMove(move)}
      </button>
    </li>
  {/each}
</ol>

<style>
  .tape {
    display: grid;
    grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
    gap: 5px;
    padding: 5px 5px max(5px, env(safe-area-inset-bottom));
    background: var(--ink);
    list-style: none;
  }

  button {
    display: grid;
    place-items: center;
    width: 100%;
    height: clamp(40px, 4.6vw, 72px);
    padding: 0;
    border-radius: 12%;
    font-size: clamp(0.95rem, 1.5vw, 1.45rem);
    font-weight: 760;
    font-stretch: 110%;
    transition: opacity 0.2s linear;
  }

  .done {
    opacity: 0.28;
  }

  [aria-current] {
    box-shadow:
      inset 0 0 0 3px var(--ink),
      0 0 0 3px #fff;
  }

  button:focus-visible {
    outline-color: #fff;
    outline-offset: -7px;
  }

  @media (max-width: 860px) and (orientation: portrait) {
    .tape {
      grid-template-columns: repeat(11, minmax(0, 1fr));
      gap: 4px;
    }

    button {
      height: 34px;
    }
  }
</style>
