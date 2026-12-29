/**
 * Localiza una cara de 3x3 en un cuadro de video, en cualquier posición e inclinación.
 *
 * 1. Mapa de gradiente: los bordes entre stickers cortan la imagen en regiones lisas.
 * 2. Cada región lisa se resume en sus momentos; las que no son un paralelogramo se descartan.
 * 3. Las regiones que se ordenan en una grilla de 3x3 son la cara. La geometría sola alcanza:
 *    no se mira el color, así que no depende de la luz ni de la marca del cubo.
 */
import { type Lab, rgbToOklab } from './oklab.ts'
import { type Blob, type Image, type RegionLimits, Regions } from './regions.ts'

/** Transformación afín celda→píxel: la celda (fila, col) cae en origin + col·u + row·v. */
export interface Lattice {
  /** Centro de la celda central. */
  x: number
  y: number
  ux: number
  uy: number
  vx: number
  vy: number
}

export interface Detection {
  lattice: Lattice
  /** Cuántas de las 9 celdas se vieron de verdad (el resto se infiere de la grilla). */
  support: number
  /** Celdas, en el orden de la grilla, donde se vio un sticker; las demás pueden estar tapadas. */
  stickers: readonly boolean[]
}

/**
 * Umbrales de borde, de costuras tenues (stickerless) a bordes negros marcados. Ninguno sirve
 * para todos los cubos; se prueba empezando por el último que funcionó.
 */
const THRESHOLDS = [14, 24, 40, 9, 6]

/** Un sticker es casi cuadrado y ocupa del 0,06 al 7 por ciento del cuadro. */
const STICKER: RegionLimits = { minArea: 0.0006, maxArea: 0.07, maxSpread: 2.4 }

/** Con 8 de 9 se tolera un logo en el centro; con 7 la grilla puede caer corrida una fila. */
const MIN_SUPPORT = 8
/**
 * Sabiendo dónde estaba la cara un instante antes, alcanza con 4: la posición previa dice cuál
 * de las ventanas posibles es la cara. Así se la sigue con dedos encima o con una fila girando.
 */
const MIN_TRACKED = 4
/** Cuánto puede haberse corrido el centro desde la grilla previa, en pasos de la grilla. */
const MAX_SHIFT = 0.5
/** Cuánto puede haber cambiado el paso de la grilla, como cociente. */
const MAX_SCALE = 1.3
/** Un sticker entero queda a menos de esto, en pasos, de su lugar en la grilla. */
const MAX_OFFSET = 0.12
/** Y su área no se aparta más que este cociente de la del sticker típico de la cara. */
const MAX_SIZE = 1.6

export class Detector {
  private readonly regions = new Regions()
  private preferred = 0

  /** `near`: dónde estaba la cara hace un momento, si se la viene siguiendo. */
  detect(image: Image, near?: Lattice): Detection | null {
    this.regions.load(image)

    let best: Detection | null = null
    let bestAt = this.preferred
    for (let i = 0; i < THRESHOLDS.length; i++) {
      const at = (this.preferred + i) % THRESHOLDS.length
      const found = findLattice(this.regions.find(THRESHOLDS[at], STICKER), near)
      if (found && found.support > (best?.support ?? 0)) {
        best = found
        bestAt = at
        if (found.support === 9) break
      }
    }
    if (best) this.preferred = bestAt
    return best
  }
}

/** Distancia entre centros vecinos en la métrica del blob: √12 · (paso / lado del sticker). */
const NEIGHBOR_MIN = 3.3 ** 2
const NEIGHBOR_MAX = 6.4 ** 2

export function findLattice(blobs: Blob[], near?: Lattice): Detection | null {
  let best: Detection | null = null
  let bestScore = 0
  const consider = (found: ReturnType<typeof fitWindow>) => {
    if (found && found.score > bestScore) {
      bestScore = found.score
      best = found
    }
  }

  for (const seed of blobs) {
    // Con la grilla previa, sus ejes sirven aunque al sticker le falten vecinos a la vista.
    if (near) consider(fitWindow(blobs, seed, near.ux, near.uy, near.vx, near.vy, near))
    const neighbors: { dx: number; dy: number; d2: number }[] = []
    for (const b of blobs) {
      if (b === seed || b.area > seed.area * 2 || b.area < seed.area * 0.5) continue
      const dx = b.x - seed.x
      const dy = b.y - seed.y
      const d2 = seed.ixx * dx * dx + 2 * seed.ixy * dx * dy + seed.iyy * dy * dy
      if (d2 > NEIGHBOR_MIN && d2 < NEIGHBOR_MAX) neighbors.push({ dx, dy, d2 })
    }
    for (let i = 0; i < neighbors.length; i++) {
      for (let j = 0; j < i; j++) {
        const u = neighbors[i]
        const v = neighbors[j]
        const inner =
          seed.ixx * u.dx * v.dx + seed.ixy * (u.dx * v.dy + u.dy * v.dx) + seed.iyy * u.dy * v.dy
        if (inner * inner > 0.12 * u.d2 * v.d2) continue
        consider(fitWindow(blobs, seed, u.dx, u.dy, v.dx, v.dy, near))
      }
    }
  }
  const found = best as Detection | null
  if (!found) return null
  const lattice = upright(found.lattice)
  return {
    lattice,
    support: found.support,
    stickers: reorder(found.stickers, found.lattice, lattice),
  }
}

/** Las mismas celdas, en el orden de la grilla `to`: la que cae en el mismo lugar de la imagen. */
function reorder(cells: readonly boolean[], from: Lattice, to: Lattice) {
  const center = (l: Lattice, i: number) => {
    const col = (i % 3) - 1
    const row = Math.floor(i / 3) - 1
    return [l.x + col * l.ux + row * l.vx, l.y + col * l.uy + row * l.vy]
  }
  return cells.map((_, i) => {
    const [x, y] = center(to, i)
    let nearest = 0
    let closest = Number.POSITIVE_INFINITY
    for (let j = 0; j < 9; j++) {
      const [x1, y1] = center(from, j)
      const d = (x1 - x) ** 2 + (y1 - y) ** 2
      if (d < closest) {
        closest = d
        nearest = j
      }
    }
    return cells[nearest]
  })
}

/** Si la grilla puede ser la misma que `near` un instante después. */
function follows(lattice: Lattice, near: Lattice) {
  const pitch = Math.sqrt(Math.abs(near.ux * near.vy - near.uy * near.vx))
  const scale = Math.sqrt(Math.abs(lattice.ux * lattice.vy - lattice.uy * lattice.vx)) / pitch
  const shift = Math.hypot(lattice.x - near.x, lattice.y - near.y) / pitch
  return shift < MAX_SHIFT && scale < MAX_SCALE && scale > 1 / MAX_SCALE
}

const SPAN = 7
const HALF = 3

/**
 * Ubica los blobs en la grilla (u, v) que nace en `seed` y busca la mejor ventana de 3x3. Con
 * `near`, acepta ventanas incompletas si caen donde estaba la cara.
 */
function fitWindow(
  blobs: Blob[],
  seed: Blob,
  ux: number,
  uy: number,
  vx: number,
  vy: number,
  near?: Lattice,
) {
  const minimum = near ? MIN_TRACKED : MIN_SUPPORT
  const det = ux * vy - uy * vx
  if (Math.abs(det) < 1) return null
  const cells: (Blob | undefined)[] = new Array(SPAN * SPAN)
  const errors = new Float32Array(SPAN * SPAN)
  let total = 0
  for (const b of blobs) {
    if (b.area > seed.area * 2.2 || b.area < seed.area * 0.4) continue
    const dx = b.x - seed.x
    const dy = b.y - seed.y
    const s = (dx * vy - dy * vx) / det
    const t = (ux * dy - uy * dx) / det
    const col = Math.round(s)
    const row = Math.round(t)
    if (Math.abs(col) > HALF || Math.abs(row) > HALF) continue
    const error = (s - col) ** 2 + (t - row) ** 2
    if (error > 0.07) continue
    const at = (row + HALF) * SPAN + col + HALF
    if (cells[at] && errors[at] <= error) continue
    if (!cells[at]) total++
    cells[at] = b
    errors[at] = error
  }
  if (total < minimum) return null

  let best: (Detection & { score: number }) | null = null
  // La semilla está en la celda (HALF, HALF): solo importan las ventanas que la contienen.
  for (let r0 = HALF - 2; r0 <= HALF; r0++) {
    for (let c0 = HALF - 2; c0 <= HALF; c0++) {
      const window = Array.from(
        { length: 9 },
        (_, i) => cells[(r0 + Math.floor(i / 3)) * SPAN + c0 + (i % 3)],
      )
      const support = window.filter(Boolean).length
      // Una grilla que sigue de largo es un teclado o un azulejo, no un cubo.
      if (support < minimum || total - support > 4) continue
      const fit = leastSquares(cells, r0, c0)
      if (!fit) continue
      if (support < MIN_SUPPORT && !(near && follows(fit.lattice, near))) continue
      const score =
        support -
        12 * fit.error -
        4 * fit.distortion -
        0.25 * (total - support) +
        Math.min(1, fit.area / 8000)
      if (!best || score > best.score)
        best = { lattice: fit.lattice, support, stickers: whole(window, fit.lattice), score }
    }
  }
  return best
}

/**
 * Celdas con el sticker entero a la vista: su mancha está en el lugar y tiene el tamaño de las
 * demás. Un dedo que tapa medio sticker deja una mancha más chica y corrida.
 */
function whole(window: (Blob | undefined)[], lattice: Lattice): boolean[] {
  const areas = window.flatMap((b) => (b ? [b.area] : [])).sort((a, b) => a - b)
  const typical = areas[areas.length >> 1]
  const { x, y, ux, uy, vx, vy } = lattice
  const pitch = Math.sqrt(Math.abs(ux * vy - uy * vx))
  return window.map((b, i) => {
    if (!b) return false
    const col = (i % 3) - 1
    const row = Math.floor(i / 3) - 1
    const off = Math.hypot(x + col * ux + row * vx - b.x, y + col * uy + row * vy - b.y)
    const size = b.area / typical
    return off < MAX_OFFSET * pitch && size < MAX_SIZE && size > 1 / MAX_SIZE
  })
}

/** Ajuste afín por mínimos cuadrados de los centros vistos en la ventana (r0, c0). */
function leastSquares(cells: (Blob | undefined)[], r0: number, c0: number) {
  let n = 0
  let sc = 0
  let sr = 0
  let scc = 0
  let srr = 0
  let scr = 0
  const sum = { x: 0, y: 0, cx: 0, cy: 0, rx: 0, ry: 0 }
  for (let i = 0; i < 9; i++) {
    const row = Math.floor(i / 3) - 1
    const col = (i % 3) - 1
    const b = cells[(r0 + row + 1) * SPAN + c0 + col + 1]
    if (!b) continue
    n++
    sc += col
    sr += row
    scc += col * col
    srr += row * row
    scr += col * row
    sum.x += b.x
    sum.y += b.y
    sum.cx += col * b.x
    sum.cy += col * b.y
    sum.rx += row * b.x
    sum.ry += row * b.y
  }
  const a = scc - (sc * sc) / n
  const d = srr - (sr * sr) / n
  const k = scr - (sc * sr) / n
  const det = a * d - k * k
  if (det < 1e-6) return null
  const solve = (total: number, byCol: number, byRow: number) => {
    const p = byCol - (sc * total) / n
    const q = byRow - (sr * total) / n
    const col = (p * d - q * k) / det
    const row = (q * a - p * k) / det
    return [(total - col * sc - row * sr) / n, col, row]
  }
  const [x, ux, vx] = solve(sum.x, sum.cx, sum.rx)
  const [y, uy, vy] = solve(sum.y, sum.cy, sum.ry)
  const area = Math.abs(ux * vy - uy * vx)
  let error = 0
  // Medida de cada sticker en pasos de la grilla. Si una columna es más angosta que el resto,
  // la ventana está a caballo entre dos caras del cubo.
  let su = 0
  let suu = 0
  let sv = 0
  let svv = 0
  for (let i = 0; i < 9; i++) {
    const row = Math.floor(i / 3) - 1
    const col = (i % 3) - 1
    const b = cells[(r0 + row + 1) * SPAN + c0 + col + 1]
    if (!b) continue
    error += (x + col * ux + row * vx - b.x) ** 2 + (y + col * uy + row * vy - b.y) ** 2
    const lu = Math.log(b.ixx * ux * ux + 2 * b.ixy * ux * uy + b.iyy * uy * uy)
    const lv = Math.log(b.ixx * vx * vx + 2 * b.ixy * vx * vy + b.iyy * vy * vy)
    su += lu
    suu += lu * lu
    sv += lv
    svv += lv * lv
  }
  const distortion = (suu + svv) / n - (su / n) ** 2 - (sv / n) ** 2
  return { lattice: { x, y, ux, uy, vx, vy }, area, error: error / n / area, distortion }
}

/** Reordena los ejes para que u apunte a la derecha y v hacia abajo, sin espejar la cara. */
function upright({ x, y, ux, uy, vx, vy }: Lattice): Lattice {
  if (ux * vy - uy * vx < 0) [ux, uy, vx, vy] = [vx, vy, ux, uy]
  for (let i = 0; i < 4 && !(ux >= Math.abs(uy)); i++) [ux, uy, vx, vy] = [vx, vy, -ux, -uy]
  return { x, y, ux, uy, vx, vy }
}

export interface Sample {
  rgb: readonly [number, number, number]
  lab: Lab
  /** La zona leída es pareja. Si no, algo tapa parte del sticker: un dedo, un logo, un brillo. */
  even: boolean
}

const REACH = 0.27
const STEPS = 7
const channel = [0, 1, 2].map(() => new Uint8Array(STEPS * STEPS))
const unsorted = [0, 1, 2].map(() => new Uint8Array(STEPS * STEPS))
/** Diferencia con la mediana, en niveles de 0 a 255, a partir de la cual un punto es otra cosa. */
const STRAY = 40
/** Fracción de puntos distintos que todavía se considera una zona pareja. */
const MAX_STRAY = 0.2

/** Mediana de cada celda, que ignora brillos chicos y el logo del centro. */
export function sampleCells({ data, width, height }: Image, lattice: Lattice): Sample[] {
  const { x, y, ux, uy, vx, vy } = lattice
  return Array.from({ length: 9 }, (_, i) => {
    let n = 0
    for (let a = 0; a < STEPS; a++) {
      for (let b = 0; b < STEPS; b++) {
        const col = (i % 3) - 1 + REACH * ((2 * a) / (STEPS - 1) - 1)
        const row = Math.floor(i / 3) - 1 + REACH * ((2 * b) / (STEPS - 1) - 1)
        const px = Math.min(width - 1, Math.max(0, Math.round(x + col * ux + row * vx)))
        const py = Math.min(height - 1, Math.max(0, Math.round(y + col * uy + row * vy)))
        const p = (py * width + px) * 4
        for (let c = 0; c < 3; c++) channel[c][n] = unsorted[c][n] = data[p + c]
        n++
      }
    }
    const [r, g, b] = channel.map((values) => values.sort()[n >> 1])
    let stray = 0
    for (let k = 0; k < n; k++) {
      const far = Math.max(
        Math.abs(unsorted[0][k] - r),
        Math.abs(unsorted[1][k] - g),
        Math.abs(unsorted[2][k] - b),
      )
      if (far > STRAY) stray++
    }
    return { rgb: [r, g, b], lab: rgbToOklab(r, g, b), even: stray <= n * MAX_STRAY }
  })
}
