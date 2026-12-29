<!--
  Flecha de un giro dibujada sobre una cara, en unidades de la grilla: la celda (fila, columna)
  tiene su centro en (columna − 1, fila − 1). Sobre el video va dentro de la transformación de la
  grilla detectada, así queda pintada en el plano de la cara. Con `colors` dibuja además la cara,
  como esquema.
-->
<script lang="ts">
  import type { Tile } from '../cube/mirror.ts'
  import type { Guide } from '../live/view.ts'

  interface Props {
    guide: Guide
    colors?: readonly string[]
    /** En un Mirror, el rectángulo de cada celda. Sin esto son cuadrados iguales. */
    tiles?: readonly Tile[]
  }
  let { guide, colors, tiles }: Props = $props()

  const CELLS = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((j) => ({ j, x: (j % 3) - 1, y: Math.floor(j / 3) - 1 }))
  const SQUARES: readonly Tile[] = CELLS.map(({ x, y }) => ({ x, y, width: 1, height: 1 }))
  const cells = $derived(tiles ?? SQUARES)
  /** Semiancho del cuerpo, borde de tinta y medidas de la punta. */
  const BODY = 0.13
  const BORDER = 0.07
  const HEAD = { length: 0.66, half: 0.4 }

  type Point = readonly [number, number]
  const pt = ([x, y]: Point) => `${x.toFixed(3)} ${y.toFixed(3)}`

  /** Punta triangular con la base centrada en `base`, apuntando hacia `toward` (unitario). */
  const head = (base: Point, [tx, ty]: Point) =>
    (
      [
        [base[0] - ty * HEAD.half, base[1] + tx * HEAD.half],
        [base[0] + tx * HEAD.length, base[1] + ty * HEAD.length],
        [base[0] + ty * HEAD.half, base[1] - tx * HEAD.half],
      ] as const
    )
      .map(pt)
      .join(' ')

  const moving = $derived(
    guide.kind === 'layer'
      ? guide.cells
      : guide.kind === 'spin' && !guide.behind
        ? CELLS.map((c) => c.j)
        : [],
  )

  const arrow = $derived.by(() => {
    if (guide.kind !== 'spin') {
      const { dx, dy, half } = guide
      const along = guide.kind === 'layer' ? guide.cells : [4]
      const cx = along.reduce((sum, j) => sum + CELLS[j].x, 0) / along.length
      const cy = along.reduce((sum, j) => sum + CELLS[j].y, 0) / along.length
      const at = (t: number): Point => [cx + dx * t, cy + dy * t]
      const tips = half ? [0.9, 1.45] : [1.45]
      return {
        shafts: [`M${pt(at(-1.85))} L${pt(at(tips[0]))}`],
        heads: tips.map((t) => head(at(t), [dx, dy])),
        dashed: false,
      }
    }
    // Giro de la cara entera: arco alrededor del centro; la de atrás, por fuera y punteado.
    const { behind, clockwise, half } = guide
    const radius = behind ? 2.02 : 1.02
    const sense = clockwise ? 1 : -1
    const on = (angle: number): Point => [radius * Math.cos(angle), radius * Math.sin(angle)]
    // Con el eje y hacia abajo, un ángulo que crece gira como el reloj.
    const spans = half
      ? [0, Math.PI].map((mid) => [mid - sense * 0.32 * Math.PI, mid + sense * 0.32 * Math.PI])
      : [[Math.PI / 2 - sense * 0.68 * Math.PI, Math.PI / 2 + sense * 0.68 * Math.PI]]
    return {
      shafts: spans.map(([from, to]) => {
        const large = Math.abs(to - from) > Math.PI ? 1 : 0
        return `M${pt(on(from))} A${radius} ${radius} 0 ${large} ${clockwise ? 1 : 0} ${pt(on(to))}`
      }),
      heads: spans.map(([, to]) => head(on(to), [-sense * Math.sin(to), sense * Math.cos(to)])),
      dashed: behind,
    }
  })
</script>

<g class="guide">
  {#if colors}
    {#if !tiles}
      <rect class="body" x="-1.5" y="-1.5" width="3" height="3" rx="0.24" />
    {/if}
    {#each cells as { x, y, width, height }, j}
      {#if tiles}
        <rect class="body" x={x - width / 2} y={y - height / 2} {width} {height} rx="0.08" />
      {/if}
      <rect
        x={x - width / 2 + 0.07}
        y={y - height / 2 + 0.07}
        width={width - 0.14}
        height={height - 0.14}
        rx={tiles ? 0.05 : 0.1}
        fill={colors[j]}
        opacity={guide.kind === 'layer' && !moving.includes(j) ? 0.4 : 1}
      />
    {/each}
  {:else if guide.kind === 'layer'}
    {#each cells.filter((_, j) => !moving.includes(j)) as { x, y, width, height }}
      <rect class="veil" x={x - width / 2} y={y - height / 2} {width} {height} />
    {/each}
  {/if}

  {#if guide.kind === 'layer'}
    {#each cells.filter((_, j) => moving.includes(j)) as { x, y, width, height }}
      <rect
        class="moving"
        x={x - width / 2 + 0.05}
        y={y - height / 2 + 0.05}
        width={width - 0.1}
        height={height - 0.1}
        rx={tiles ? 0.05 : 0.1}
      />
    {/each}
  {:else if guide.kind === 'spin' && !guide.behind && !tiles}
    <rect class="moving" x="-1.47" y="-1.47" width="2.94" height="2.94" rx="0.2" />
  {/if}

  <g class={['arrow', arrow.dashed && 'dashed']} style:--body="{2 * BODY}px" style:--border="{2 * (BODY + BORDER)}px">
    {#each arrow.shafts as d}
      <path class="edge" {d} />
    {/each}
    {#each arrow.heads as points}
      <polygon class="edge" {points} />
    {/each}
    {#each arrow.shafts as d}
      <path class="fill" {d} />
      {#if !arrow.dashed}
        <path class="flow" {d} />
      {/if}
    {/each}
    {#each arrow.heads as points}
      <polygon class="fill" {points} />
    {/each}
  </g>
</g>

<style>
  .body {
    fill: var(--ink);
  }

  .veil {
    fill: var(--ink);
    fill-opacity: 0.5;
  }

  .moving {
    fill: none;
    stroke: #fff;
    stroke-width: 0.07px;
  }

  path {
    fill: none;
    stroke-linecap: round;
  }

  polygon {
    stroke-linejoin: round;
  }

  .edge {
    stroke: var(--ink);
    fill: var(--ink);
    stroke-width: var(--border);
  }

  path.edge {
    fill: none;
  }

  polygon.edge {
    stroke-width: calc(var(--border) - var(--body));
  }

  path.fill {
    stroke: #fff;
    stroke-width: var(--body);
  }

  polygon.fill {
    fill: #fff;
  }

  .dashed path {
    stroke-dasharray: 0.2px 0.34px;
  }

  /* Puntos de tinta que corren por dentro de la flecha, en el sentido del giro. */
  .flow {
    stroke: var(--ink);
    stroke-opacity: 0.55;
    stroke-width: 0.1px;
    stroke-dasharray: 0 0.4px;
    animation: flow 0.7s linear infinite;
  }

  @keyframes flow {
    from {
      stroke-dashoffset: 0.4px;
    }

    to {
      stroke-dashoffset: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .flow {
      animation: none;
    }
  }
</style>
