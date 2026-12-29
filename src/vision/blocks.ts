/**
 * Localiza una cara del Mirror mirada de frente y mide sus nueve rectángulos.
 *
 * No hay colores ni una grilla pareja: las piezas de afuera miden distinto y sobresalen distinto.
 * Pero los cortes están siempre en el mismo lugar, así que la fila y la columna del medio miden
 * lo mismo en cualquier estado y dan la escala. Lo que cambia es hasta dónde llega cada pieza
 * desde el corte hacia afuera, y eso es lo que dice cuál es.
 */
import type { Lattice } from './detect.ts'
import { type Blob, type Image, type RegionLimits, Regions } from './regions.ts'

/**
 * Ancho y alto de los nueve rectángulos, relativos a los de la capa del medio. NaN en las celdas
 * que no se vieron.
 */
export type Spans = readonly (readonly [across: number, along: number])[]

export interface BlocksView {
  /** El paso es el de la capa del medio, con el centro de la cara en el origen. */
  lattice: Lattice
  spans: Spans
  support: number
}

/**
 * El cepillado hace que cada sticker brille distinto según cómo quedó puesta la pieza: en la misma
 * cara conviven unos con textura marcada y otros casi tan oscuros como el plástico. Ningún umbral
 * sirve para los nueve, así que se juntan las regiones de todos.
 */
const THRESHOLDS = [32, 22, 14, 9, 6]
/** Una pieza gruesa en un eje y fina en el otro da una tira de hasta 5 a 1. */
const BLOCK: RegionLimits = { minArea: 0.0004, maxArea: 0.12, maxSpread: 9 }

/** Parte de la capa del medio que ocupa su sticker: el resto es borde de plástico y ranura. */
export const FILL = 0.82
const MARGIN = (1 - FILL) / 2
/** Desde dónde puede empezar un sticker de afuera, en capas desde el centro. */
const INNER_MIN = 0.5 + MARGIN - 0.3
const INNER_MAX = 0.5 + MARGIN + 0.3
/** Medidas posibles de un sticker de afuera y de uno del medio, en capas. */
const OUTER = [0.18, 1.85] as const
const MIDDLE = [FILL * 0.7, FILL * 1.25] as const
/** Cuánto puede estar torcido un rectángulo respecto de los ejes de la cara, en radianes. */
const MAX_SKEW = 0.2

/** Sin saber dónde estaba la cara hacen falta casi todas; siguiéndola, menos. */
const MIN_SUPPORT = 7
const MIN_TRACKED = 4

interface Rect {
  x: number
  y: number
  area: number
  /** Covarianza. */
  xx: number
  xy: number
  yy: number
}

interface Placed {
  rect: Rect
  /** Medidas en píxeles a lo largo de los ejes de la cara. */
  across: number
  along: number
  error: number
}

export class BlockDetector {
  private readonly regions = new Regions()

  /** `near`: dónde estaba la cara hace un momento, si se la viene siguiendo. */
  detect(image: Image, near?: Lattice): BlocksView | null {
    this.regions.load(image)
    const rects: Rect[] = []
    for (const threshold of THRESHOLDS) {
      for (const rect of this.regions.find(threshold, BLOCK).map(toRect)) {
        // Con un umbral más bajo la misma región vuelve a aparecer, apenas más chica.
        const again = rects.some(
          (r) =>
            Math.abs(r.x - rect.x) + Math.abs(r.y - rect.y) < 3 &&
            rect.area > r.area * 0.75 &&
            rect.area < r.area * 1.33,
        )
        if (!again) rects.push(rect)
      }
    }
    const found = findFace(rects, near)
    return found && { lattice: found.lattice, spans: found.spans, support: found.support }
  }
}

function toRect({ area, x, y, ixx, ixy, iyy }: Blob): Rect {
  const det = ixx * iyy - ixy * ixy
  return { area, x, y, xx: iyy / det, xy: -ixy / det, yy: ixx / det }
}

/** Ejes de la cara en la imagen: direcciones unitarias, origen y capa del medio en píxeles. */
interface Frame {
  x: number
  y: number
  ux: number
  uy: number
  vx: number
  vy: number
  across: number
  along: number
}

/** Medidas de un rectángulo a lo largo de los ejes, y cuánto se aparta de estar alineado. */
function measure(rect: Rect, { ux, uy, vx, vy }: Frame) {
  const det = ux * vy - uy * vx
  // Base dual: p mide a lo largo de u, q a lo largo de v.
  const [px, py, qx, qy] = [vy / det, -vx / det, -uy / det, ux / det]
  const across = Math.sqrt(12 * (px * px * rect.xx + 2 * px * py * rect.xy + py * py * rect.yy))
  const along = Math.sqrt(12 * (qx * qx * rect.xx + 2 * qx * qy * rect.xy + qy * qy * rect.yy))
  const mixed = 12 * (px * qx * rect.xx + (px * qy + py * qx) * rect.xy + py * qy * rect.yy)
  const skew = Math.abs(mixed) / Math.max(across, along) ** 2
  // Torcer apenas una tira le agranda el lado corto; el largo y el área casi no cambian.
  const area = Math.sqrt(Math.max(0, (across * along) ** 2 - mixed ** 2))
  return across > along
    ? { across, along: area / across, skew }
    : { across: area / along, along, skew }
}

/** Celda −1, 0 o 1 que le toca a un tramo centrado en `at` de largo `size`, o null si a ninguna. */
function lane(at: number, size: number): { index: number; error: number } | null {
  if (Math.abs(at) < 0.28 && size > MIDDLE[0] && size < MIDDLE[1])
    return { index: 0, error: Math.abs(at) + Math.abs(size - FILL) }
  const inner = Math.abs(at) - size / 2
  if (inner < INNER_MIN || inner > INNER_MAX || size < OUTER[0] || size > OUTER[1]) return null
  return { index: Math.sign(at), error: Math.abs(inner - 0.5 - MARGIN) }
}

function place(rects: readonly Rect[], frame: Frame): (Placed | undefined)[] {
  const cells: (Placed | undefined)[] = new Array(9).fill(undefined)
  const { ux, uy, vx, vy } = frame
  const det = ux * vy - uy * vx
  for (const rect of rects) {
    const dx = rect.x - frame.x
    const dy = rect.y - frame.y
    const x = (dx * vy - dy * vx) / det / frame.across
    const y = (ux * dy - uy * dx) / det / frame.along
    if (Math.abs(x) > 1.8 || Math.abs(y) > 1.8) continue
    const { across, along, skew } = measure(rect, frame)
    if (skew > MAX_SKEW) continue
    const col = lane(x, across / frame.across)
    const row = lane(y, along / frame.along)
    if (!col || !row) continue
    const at = (row.index + 1) * 3 + col.index + 1
    const placed = { rect, across, along, error: col.error + row.error }
    // Al costado de una pieza alta se ve su pared, que es más chica que la cara de al lado.
    const other = cells[at]
    if (!other || placed.error < other.error) cells[at] = placed
  }
  return cells
}

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]
const seen = (cells: readonly (Placed | undefined)[], at: readonly number[]) =>
  at.flatMap((j) => cells[j] ?? [])

/** Vuelve a medir los ejes con los rectángulos ya ubicados: la cruz del medio los determina. */
function refine(cells: readonly (Placed | undefined)[], frame: Frame): Frame {
  const [top, left, center, right, bottom] = [1, 3, 4, 5, 7].map((j) => cells[j]?.rect)
  let { ux, uy, vx, vy } = frame
  const unit = (dx: number, dy: number) => [dx / Math.hypot(dx, dy), dy / Math.hypot(dx, dy)]
  const [l, r] = [left ?? center, right ?? center]
  const [t, b] = [top ?? center, bottom ?? center]
  if (l && r && l !== r) [ux, uy] = unit(r.x - l.x, r.y - l.y)
  if (t && b && t !== b) [vx, vy] = unit(b.x - t.x, b.y - t.y)
  // Mirada de frente los ejes son casi perpendiculares; lo que sobra es el relieve de las piezas.
  const lean = (ux * vx + uy * vy) / 2
  ;[ux, uy, vx, vy] = [
    ...unit(ux - lean * vx, uy - lean * vy),
    ...unit(vx - lean * ux, vy - lean * uy),
  ]

  const next = { ...frame, ux, uy, vx, vy }
  const middleColumn = seen(cells, [1, 4, 7])
  const middleRow = seen(cells, [3, 4, 5])
  if (middleColumn.length)
    next.across = median(middleColumn.map((c) => measure(c.rect, next).across)) / FILL
  if (middleRow.length)
    next.along = median(middleRow.map((c) => measure(c.rect, next).along)) / FILL
  const det = ux * vy - uy * vx
  const alongU = (c: Placed) => ((c.rect.x - frame.x) * vy - (c.rect.y - frame.y) * vx) / det
  const alongV = (c: Placed) => (ux * (c.rect.y - frame.y) - uy * (c.rect.x - frame.x)) / det
  const du = middleColumn.length ? median(middleColumn.map(alongU)) : 0
  const dv = middleRow.length ? median(middleRow.map(alongV)) : 0
  next.x = frame.x + du * ux + dv * vx
  next.y = frame.y + du * uy + dv * vy
  return next
}

function findFace(rects: readonly Rect[], near?: Lattice) {
  let best: (BlocksView & { score: number }) | null = null
  const consider = (frame: Frame) => {
    let cells = place(rects, frame)
    if (seen(cells, [0, 1, 2, 3, 4, 5, 6, 7, 8]).length < MIN_TRACKED) return
    const refined = refine(cells, frame)
    cells = place(rects, refined)
    const support = cells.filter(Boolean).length
    if (support < (near ? MIN_TRACKED : MIN_SUPPORT)) return
    // Hacen falta la escala de cada eje y no más de una pieza del medio sin ver.
    if (!seen(cells, [1, 4, 7]).length || !seen(cells, [3, 4, 5]).length) return
    const { across, along, x, y, ux, uy, vx, vy } = refined
    if (across > along * 1.35 || along > across * 1.35) return
    const lattice = {
      x,
      y,
      ux: ux * across,
      uy: uy * across,
      vx: vx * along,
      vy: vy * along,
    }
    if (support < MIN_SUPPORT && !(near && follows(lattice, near))) return
    const error = cells.reduce((sum, c) => sum + (c?.error ?? 0), 0) / support
    const score = support - 2 * error
    if (best && best.score >= score) return
    const spans = cells.map((c): [number, number] =>
      c ? [c.across / across / FILL, c.along / along / FILL] : [Number.NaN, Number.NaN],
    )
    best = { lattice, spans, support, score }
  }

  if (near) {
    const across = Math.hypot(near.ux, near.uy)
    const along = Math.hypot(near.vx, near.vy)
    const axes = {
      ux: near.ux / across,
      uy: near.uy / across,
      vx: near.vx / along,
      vy: near.vy / along,
      across,
      along,
    }
    consider({ ...axes, x: near.x, y: near.y })
    for (const { x, y } of rects)
      if (Math.hypot(x - near.x, y - near.y) < 0.6 * across) consider({ ...axes, x, y })
  }
  for (const center of rects) {
    const side = Math.sqrt(12 * Math.max(center.xx, center.yy))
    for (const other of rects) {
      if (other === center) continue
      let dx = other.x - center.x
      let dy = other.y - center.y
      const length = Math.hypot(dx, dy)
      if (length < 0.5 * side || length > 2.2 * side) continue
      dx /= length
      dy /= length
      // Cualquiera de las cuatro vecinas da los ejes: se los pone derechos, sin espejar.
      while (!(dx >= Math.abs(dy))) [dx, dy] = [-dy, dx]
      const frame = {
        x: center.x,
        y: center.y,
        ux: dx,
        uy: dy,
        vx: -dy,
        vy: dx,
        across: 0,
        along: 0,
      }
      const { across, along, skew } = measure(center, frame)
      if (skew > MAX_SKEW || across > along * 1.9 || along > across * 1.9) continue
      // Si una vecina alta tapa parte del centro, el lado entero es el más largo.
      frame.across = frame.along = Math.max(across, along) / FILL
      consider(frame)
    }
  }
  return best as (BlocksView & { score: number }) | null
}

function follows(lattice: Lattice, near: Lattice) {
  const pitch = Math.sqrt(Math.abs(near.ux * near.vy - near.uy * near.vx))
  const scale = Math.sqrt(Math.abs(lattice.ux * lattice.vy - lattice.uy * lattice.vx)) / pitch
  const shift = Math.hypot(lattice.x - near.x, lattice.y - near.y) / pitch
  return shift < 0.5 && scale < 1.3 && scale > 1 / 1.3
}
