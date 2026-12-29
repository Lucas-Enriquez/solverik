<script lang="ts">
  import { FACE_WORDS } from '../cube/describe.ts'
  import { isCenter } from '../cube/geometry.ts'
  import { TILE_REACH, type Tile } from '../cube/mirror.ts'
  import { COLORS } from '../cube/palette.ts'

  interface Props {
    /** Color CSS de cada facelet, o null si no se conoce. */
    cells: readonly (string | null)[]
    doubtful?: readonly number[]
    wrong?: readonly number[]
    /** En un Mirror, el rectángulo de cada facelet: las casillas se dibujan con su forma. */
    tiles?: readonly Tile[]
    /** Cómo se llama cada uno de los seis valores que puede tener una casilla. */
    names?: readonly string[]
    /** Texto dentro de cada casilla. */
    marks?: readonly (string | null)[]
    onpaint?: (facelet: number) => void
    onface?: (face: number) => void
  }
  const COLOR_NAMES = COLORS.map((c) => c.name)
  let {
    cells,
    doubtful = [],
    wrong = [],
    tiles,
    names = COLOR_NAMES,
    marks,
    onpaint,
    onface,
  }: Props = $props()

  /** Fila y columna de cada cara en el desplegado en cruz. */
  const PLACE = ['1 / 2', '2 / 3', '2 / 2', '3 / 2', '2 / 1', '2 / 4']
  const nameOf = (cell: string | null) => names[Number(/--c(\d)/.exec(cell ?? '')?.[1])] ?? 'sin pintar'
  const NINE = [0, 1, 2, 3, 4, 5, 6, 7, 8]

  const label = (facelet: number) =>
    `${FACE_WORDS[Math.floor(facelet / 9)]}, fila ${Math.floor((facelet % 9) / 3) + 1}, columna ${(facelet % 3) + 1}: ${nameOf(cells[facelet])}`

  const styleOf = (facelet: number) => {
    const cell = cells[facelet]
    // El texto de adentro se lee sobre cualquiera de los seis fondos.
    const ink = marks && cell ? `; color: ${cell.replace('--c', '--on')}` : ''
    return `background: ${cell ?? 'var(--empty)'}${ink}${tiles ? `; ${placeOf(tiles[facelet])}` : ''}`
  }

  const percent = (n: number) => `${((n * 100) / (2 * TILE_REACH)).toFixed(2)}%`
  /** Deja ver la ranura entre las piezas. */
  const GAP = 0.05
  const placeOf = ({ x, y, width, height }: Tile) =>
    `left: ${percent(x - width / 2 + TILE_REACH + GAP)}; top: ${percent(y - height / 2 + TILE_REACH + GAP)}; ` +
    `width: ${percent(width - 2 * GAP)}; height: ${percent(height - 2 * GAP)}`
</script>

<div class={['net', tiles && 'relief']}>
  {#each PLACE as place, face}
    <div class="face" style:grid-area={place}>
      {#each NINE as i}
        {const facelet = $derived(face * 9 + i)}
        {const cell = $derived({
          class: ['cell', wrong.includes(facelet) && 'wrong'],
          style: styleOf(facelet),
          'data-facelet': facelet,
        })}
        {#if onpaint && !isCenter(facelet)}
          <button
            {...cell}
            aria-label={label(facelet)}
            onclick={() => onpaint(facelet)}
            onpointerenter={(e) => e.buttons === 1 && onpaint(facelet)}
          >
            {#if doubtful.includes(facelet)}
              <span class="doubt">?</span>
            {:else if marks}
              {marks[facelet]}
            {/if}
          </button>
        {:else}
          <span {...cell}>{marks?.[facelet]}</span>
        {/if}
      {/each}
      {#if onface && cells[face * 9 + 4]}
        <button
          class="redo"
          aria-label="Volver a leer la cara {FACE_WORDS[face].toLowerCase()}"
          onclick={() => onface(face)}
        >
          Repetir
        </button>
      {/if}
    </div>
  {/each}
</div>

<style>
  .net {
    display: grid;
    grid-template: repeat(3, 1fr) / repeat(4, 1fr);
    gap: 1.4%;
    width: 100%;
    max-width: 480px;
    aspect-ratio: 4 / 3;
  }

  .face {
    position: relative;
    display: grid;
    grid-template: repeat(3, 1fr) / repeat(3, 1fr);
    gap: 4%;
    padding: 4%;
    border-radius: 6%;
    background: var(--ink);
  }

  .cell {
    display: grid;
    place-items: center;
    min-width: 0;
    min-height: 0;
    padding: 0;
    border-radius: 14%;
    font-size: 0.8rem;
    font-weight: 700;
    line-height: 1;
    transition: background-color 0.35s var(--out);
  }

  button.cell:hover {
    box-shadow: inset 0 0 0 2px var(--ink);
  }

  button.cell:focus-visible {
    z-index: 1;
    outline-color: var(--ink);
    outline-offset: 2px;
  }

  /* Mirror: cada casilla con su tamaño real. Las caras se tocan solo por la fila del medio. */
  .relief {
    gap: 0;
  }

  .relief .face {
    display: block;
    padding: 0;
    background: none;
  }

  .relief .cell {
    position: absolute;
    border-radius: 2px;
    box-shadow: 0 0 0 1.5px var(--ink);
    transition:
      background-color 0.35s var(--out),
      left 0.35s var(--out),
      top 0.35s var(--out),
      width 0.35s var(--out),
      height 0.35s var(--out);
  }

  .doubt {
    display: grid;
    place-items: center;
    width: 66%;
    aspect-ratio: 1;
    border-radius: 50%;
    color: var(--paper);
    background: var(--ink);
    font-size: 0.7rem;
    font-weight: 760;
    line-height: 1;
  }

  .wrong {
    outline: 3px solid var(--paper);
    outline-offset: -5px;
    box-shadow: inset 0 0 0 2px var(--ink);
  }

  .redo {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    color: var(--paper);
    background: rgb(21 24 27 / 0.86);
    font-size: 0.85rem;
    font-weight: 640;
    opacity: 0;
  }

  .redo:hover,
  .redo:focus-visible {
    opacity: 1;
  }
</style>
