<!-- Comparte el link de la mezcla; donde no hay menú para compartir, lo copia. -->
<script lang="ts">
  import { shareMix } from '../app/share.ts'
  import type { Move } from '../cube/cube.ts'
  import type { PuzzleId } from '../cube/puzzles.ts'

  interface Props {
    moves: readonly Move[]
    puzzle: PuzzleId
    primary?: boolean
  }
  let { moves, puzzle, primary = false }: Props = $props()
  let result = $state<'shared' | 'copied' | 'failed' | null>(null)

  async function share() {
    result = await shareMix(moves, puzzle)
  }
</script>

<button class={primary ? 'primary' : 'quiet'} onclick={share}>
  {result === 'copied' ? 'Link copiado' : 'Pasarle el link a tu compa'}
</button>
{#if result === 'failed'}
  <p role="alert">No pude compartirlo. Copiá la dirección de la página: la mezcla va ahí.</p>
{/if}
