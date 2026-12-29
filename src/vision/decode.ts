/**
 * De seis lecturas de color a un cubo.
 *
 * En vez de clasificar sticker por sticker y rezar para que el resultado sea válido, se busca
 * entre los cubos que *existen* el que mejor explica los colores vistos. Las 26 piezas y las
 * tres leyes de paridad corrigen solas la mayoría de los errores de luz, y además revelan cómo
 * estaba girada cada cara, así que se pueden mostrar en cualquier orden y posición.
 */
import {
  CORNER_COLORS,
  CORNERS,
  EDGE_COLORS,
  EDGES,
  type Facelets,
  parity,
  toFacelets,
} from '../cube/cube.ts'
import { dot, FACES, FRAMES, ROTATED, type Vec3 } from '../cube/geometry.ts'
import { COLORS } from '../cube/palette.ts'
import { axesOf, POSES } from '../cube/pose.ts'
import { assign } from './assignment.ts'
import { distance2, hexToOklab, type Lab } from './oklab.ts'

/** Nueve colores leídos por filas, tal como se vieron (rotación desconocida). */
export type FaceReading = readonly Lab[]

export interface Decoded {
  facelets: Facelets
  /** Facelets cuyo color no quedó claro: conviene que la persona los mire. */
  doubtful: number[]
  /** Otro cubo legal que explica las lecturas casi igual de bien, si lo hay. */
  alternative: Facelets | null
  /** Cómo ve esta cámara cada uno de los seis colores, ya descontada la exposición. */
  palette: Lab[]
}

/** Los colores de fábrica, para cuando no hay lecturas de la cámara. */
export const NOMINAL: readonly Lab[] = COLORS.map(({ hex }) => hexToOklab(hex))

/** Tope por sticker, para que un reflejo no arrastre a la pieza entera. */
const COST_CAP = 0.03
const PERMUTATION = new Int32Array(54)

/** A qué cara corresponde cada lectura, según su centro. Admite menos de seis. */
export function placeFaces(centers: readonly Lab[]): number[] {
  const cost = new Float64Array(36)
  centers.forEach((c, i) => {
    for (let f = 0; f < 6; f++) cost[i * 6 + f] = distance2(c, NOMINAL[f])
  })
  assign(6, cost, PERMUTATION)
  return centers.map((_, i) => PERMUTATION[i])
}

/** Las 24 maneras de girar un cubo entero: a qué cara va a parar cada una. */
const WHOLE_TURNS = POSES.map((pose) => {
  const { out, right, down } = axesOf(pose)
  const faceAt = (v: Vec3, sign: number) =>
    FACES.findIndex((name) => dot(FRAMES[name].normal, v) === sign)
  return [
    faceAt(down, -1),
    faceAt(right, 1),
    faceAt(out, 1),
    faceAt(down, 1),
    faceAt(right, -1),
    faceAt(out, -1),
  ]
})

const orders = (items: readonly number[]): number[][] =>
  items.length
    ? items.flatMap((item) => orders(items.filter((x) => x !== item)).map((r) => [item, ...r]))
    : [[]]

/**
 * Las 30 maneras distintas de repartir seis centros en un cubo, de la más a la menos parecida a los
 * colores de fábrica. Las que solo difieren en cómo se agarra el cubo entero cuentan como una.
 */
function placements(centers: readonly Lab[]): number[][] {
  const seen = new Set<string>()
  return orders([0, 1, 2, 3, 4, 5])
    .map((faces) => ({
      faces,
      cost: faces.reduce((sum, face, i) => sum + distance2(centers[i], NOMINAL[face]), 0),
    }))
    .sort((a, b) => a.cost - b.cost)
    .flatMap(({ faces }) => {
      if (seen.has(faces.join())) return []
      for (const turned of WHOLE_TURNS) seen.add(faces.map((face) => turned[face]).join())
      return [faces]
    })
}

const mean = (labs: Lab[]): Lab => {
  const sum = [0, 0, 0]
  for (const lab of labs) for (let k = 0; k < 3; k++) sum[k] += lab[k]
  return [sum[0] / labs.length, sum[1] / labs.length, sum[2] / labs.length]
}

/**
 * Agrupa los 54 colores en seis grupos de nueve alrededor de los centros. Usa los colores del
 * propio cubo como referencia, no valores fijos. Devuelve el costo de cada sticker por color.
 */
function colorCosts(samples: Lab[]): Float64Array {
  let prototypes = [0, 1, 2, 3, 4, 5].map((f) => samples[f * 9 + 4])
  const cost = new Float64Array(54 * 54)
  for (let iteration = 0; iteration < 4; iteration++) {
    for (let s = 0; s < 54; s++) {
      for (let color = 0; color < 6; color++)
        cost.fill(
          distance2(samples[s], prototypes[color]),
          s * 54 + color * 9,
          s * 54 + color * 9 + 9,
        )
    }
    // Los centros no se discuten.
    for (let f = 0; f < 6; f++) cost[(f * 9 + 4) * 54 + f * 9 + 4] = -1
    assign(54, cost, PERMUTATION)
    prototypes = prototypes.map((_, color) =>
      mean(samples.filter((_, s) => Math.floor(PERMUTATION[s] / 9) === color)),
    )
  }
  const out = new Float64Array(54 * 6)
  for (let s = 0; s < 54; s++)
    for (let color = 0; color < 6; color++)
      out[s * 6 + color] = Math.min(COST_CAP, distance2(samples[s], prototypes[color]))
  return out
}

/** Un tipo de pieza: 8 esquinas × 3 orientaciones o 12 aristas × 2. */
class OrbitFitter {
  /** costs[posición, pieza, orientación] */
  private readonly costs: Float64Array
  private readonly best: Float64Array
  private readonly n: number
  private readonly o: number
  private readonly slots: number[][]
  private readonly colors: number[][]
  readonly pieces: Int32Array

  constructor(slots: number[][], colors: number[][]) {
    this.slots = slots
    this.colors = colors
    this.n = slots.length
    this.o = slots[0].length
    this.costs = new Float64Array(this.n * this.n * this.o)
    this.best = new Float64Array(this.n * this.n)
    this.pieces = new Int32Array(this.n)
  }

  /** `source[facelet]` = muestra que cae ahí con la rotación de caras que se está probando. */
  fit(source: Int32Array, cost: Float64Array): number {
    const { n, o, slots, colors, costs, best } = this
    for (let p = 0; p < n; p++) {
      for (let piece = 0; piece < n; piece++) {
        let min = Number.POSITIVE_INFINITY
        for (let turn = 0; turn < o; turn++) {
          let sum = 0
          for (let k = 0; k < o; k++)
            sum += cost[source[slots[p][(k + turn) % o]] * 6 + colors[piece][k]]
          costs[(p * n + piece) * o + turn] = sum
          if (sum < min) min = sum
        }
        best[p * n + piece] = min
      }
    }
    return assign(n, best, this.pieces)
  }

  /** Orientaciones más baratas cuya suma respeta la ley del cubo (0 mod 3 o mod 2). */
  orient(pieces: ArrayLike<number>): { orientation: number[]; cost: number } {
    const { n, o, costs } = this
    let reach = Array.from({ length: o }, (_, sum) => ({
      cost: sum ? Number.POSITIVE_INFINITY : 0,
      orientation: [] as number[],
    }))
    for (let p = 0; p < n; p++) {
      reach = reach.map((_, sum) => {
        let pick = { cost: Number.POSITIVE_INFINITY, orientation: [] as number[] }
        for (let turn = 0; turn < o; turn++) {
          const from = reach[(sum - turn + o) % o]
          const cost = from.cost + costs[(p * n + pieces[p]) * o + turn]
          if (cost < pick.cost) pick = { cost, orientation: [...from.orientation, turn] }
        }
        return pick
      })
    }
    return reach[0]
  }

  /** El mejor arreglo con la paridad contraria: el intercambio de dos piezas más barato. */
  swapped() {
    let best = {
      pieces: [] as number[],
      orientation: [] as number[],
      cost: Number.POSITIVE_INFINITY,
    }
    for (let i = 0; i < this.n; i++) {
      for (let j = 0; j < i; j++) {
        const pieces = [...this.pieces]
        ;[pieces[i], pieces[j]] = [pieces[j], pieces[i]]
        const fit = this.orient(pieces)
        if (fit.cost < best.cost) best = { pieces, ...fit }
      }
    }
    return best
  }

  /**
   * Cuánto más cuesta, por lugar, el mejor arreglo que pone ahí otra pieza o la misma torcida.
   * Usa los costos del último `fit`; `cost` es el de `pieces` con `orientation`.
   */
  margins(pieces: readonly number[], orientation: readonly number[], cost: number): number[] {
    const { n, o, costs, best } = this
    return pieces.map((piece, p) => {
      const cell = p * n + piece
      const at = cell * o + orientation[p]
      const [was, bestWas] = [costs[at], best[cell]]
      costs[at] = FORBIDDEN
      best[cell] = Math.min(...costs.subarray(cell * o, cell * o + o))
      assign(n, best, this.pieces)
      const rival = this.orient(this.pieces).cost
      costs[at] = was
      best[cell] = bestWas
      return rival - cost
    })
  }
}

/** Más caro que cualquier arreglo posible, pero finito: el método húngaro resta costos. */
const FORBIDDEN = 1e3

const corners = new OrbitFitter(CORNERS, CORNER_COLORS)
const edges = new OrbitFitter(EDGES, EDGE_COLORS)

/** Carga en `source` la rotación número `code` (dos bits por cara). */
function rotate(code: number, source: Int32Array) {
  for (let f = 0; f < 6; f++) {
    const turned = ROTATED[(code >> (2 * f)) & 3]
    for (let i = 0; i < 9; i++) source[f * 9 + i] = f * 9 + turned[i]
  }
}

/**
 * El cubo armable que mejor explica los costos, dados por muestra y color. `source[facelet]` es la
 * muestra que cae en cada facelet; `strain`, cuánto encareció respetar la paridad.
 */
export function legalize(source: Int32Array, cost: Float64Array) {
  corners.fit(source, cost)
  edges.fit(source, cost)
  const c = { pieces: [...corners.pieces], ...corners.orient(corners.pieces) }
  const e = { pieces: [...edges.pieces], ...edges.orient(edges.pieces) }
  const free = c.cost + e.cost
  if (parity(c.pieces) === parity(e.pieces)) return { corners: c, edges: e, cost: free, strain: 0 }
  const c2 = corners.swapped()
  const e2 = edges.swapped()
  const strain = Math.min(c2.cost - c.cost, e2.cost - e.cost)
  return c2.cost - c.cost < e2.cost - e.cost
    ? { corners: c2, edges: e, cost: free + strain, strain }
    : { corners: c, edges: e2, cost: free + strain, strain }
}

interface Search {
  cost: number
  code: number
  facelets: Facelets
  alternative: Facelets | null
}

/** Por facelet, cuánto le saca el cubo que acaba de devolver `legalize` al mejor que ahí difiere. */
export function margins({ corners: c, edges: e }: ReturnType<typeof legalize>): number[] {
  const out = new Array(54).fill(Number.POSITIVE_INFINITY)
  const spread = (slots: number[][], values: number[]) =>
    slots.forEach((slot, p) => {
      for (const f of slot) out[f] = values[p]
    })
  spread(CORNERS, corners.margins(c.pieces, c.orientation, c.cost))
  spread(EDGES, edges.margins(e.pieces, e.orientation, e.cost))
  return out
}

/**
 * Suma a `bounds`, por rotación de las caras, lo que cuesta en cada lugar la pieza que mejor le va,
 * aunque otra también la use. Un lugar toca dos o tres caras: alcanza con probar sus giros.
 */
function addBounds(
  slots: number[][],
  pieces: number[][],
  cost: Float64Array,
  bounds: Float64Array,
) {
  for (const slot of slots) {
    const o = slot.length
    const faces = slot.map((facelet) => Math.floor(facelet / 9))
    const cheapest = new Float64Array(4 ** o)
    for (let turns = 0; turns < cheapest.length; turns++) {
      const rows = slot.map(
        (facelet, k) => (faces[k] * 9 + ROTATED[(turns >> (2 * k)) & 3][facelet % 9]) * 6,
      )
      let min = Number.POSITIVE_INFINITY
      for (const colors of pieces) {
        for (let turn = 0; turn < o; turn++) {
          let sum = 0
          for (let k = 0; k < o; k++) sum += cost[rows[(k + turn) % o] + colors[k]]
          if (sum < min) min = sum
        }
      }
      cheapest[turns] = min
    }
    for (let code = 0; code < bounds.length; code++) {
      let turns = 0
      for (let k = 0; k < o; k++) turns |= ((code >> (2 * faces[k])) & 3) << (2 * k)
      bounds[code] += cheapest[turns]
    }
  }
}

/** Un segundo cubo cuenta como alternativa si no cuesta más que esto por encima del mejor. */
const CLOSE = COST_CAP / 2

/**
 * Mejor cubo legal entre las 4096 maneras de girar las seis caras. Con `limit` abandona las que ya
 * cuestan eso o más; si no queda ninguna, el costo es infinito.
 */
function search(cost: Float64Array, limit = Number.POSITIVE_INFINITY): Search {
  // De la más a la menos prometedora: en cuanto la cota no puede ganar, tampoco las que siguen.
  const bounds = new Float64Array(4096)
  addBounds(CORNERS, CORNER_COLORS, cost, bounds)
  addBounds(EDGES, EDGE_COLORS, cost, bounds)
  const order = Array.from(bounds.keys()).sort((a, b) => bounds[a] - bounds[b])

  const source = new Int32Array(54)
  let best = { cost: Number.POSITIVE_INFINITY, code: 0, facelets: [] as Facelets }
  let rival = best
  for (const code of order) {
    const useful = Math.min(limit, rival.cost, best.cost + CLOSE)
    if (bounds[code] >= useful) break
    rotate(code, source)
    // Con cada pieza en un solo lugar la cota es más justa, y respetar la paridad es lo más caro.
    if (corners.fit(source, cost) + edges.fit(source, cost) >= useful) continue
    const fit = legalize(source, cost)
    const found = { cost: fit.cost, code, facelets: toFacelets(fit) }
    if (found.cost >= limit) continue
    const same = found.facelets.every((color, i) => color === best.facelets[i])
    if (found.cost < best.cost) {
      if (!same) rival = best
      best = found
    } else if (!same && found.cost < rival.cost) rival = found
  }
  return { ...best, alternative: rival.cost < best.cost + CLOSE ? rival.facelets : null }
}

/**
 * La webcam reajusta exposición y balance de blancos con cada cara. Con el cubo ya propuesto se
 * estima ese corrimiento por cara y se descuenta. El 3 lo frena cuando hay poca evidencia.
 */
function rebalance(samples: Lab[], colorOf: number[]): Lab[] {
  const prototypes = COLORS.map((_, color) => mean(samples.filter((_, s) => colorOf[s] === color)))
  return samples.map((lab, s) => {
    const face = Math.floor(s / 9) * 9
    const shift = [0, 0, 0]
    for (let i = face; i < face + 9; i++)
      for (let k = 0; k < 3; k++) shift[k] += samples[i][k] - prototypes[colorOf[i]][k]
    return [0, 1, 2].map((k) => lab[k] - shift[k] / (9 + 3)) as unknown as Lab
  })
}

const REBALANCE_PASSES = 2

/** Las 54 muestras en orden de facelets si la lectura `i` es la de la cara `faces[i]`. */
function arrange(readings: readonly FaceReading[], faces: readonly number[]): Lab[] {
  const samples: Lab[] = new Array(54)
  faces.forEach((face, i) => {
    readings[i].forEach((lab, k) => {
      samples[face * 9 + k] = lab
    })
  })
  return samples
}

/** El mejor cubo con los centros repartidos así, y cuánto le cuesta explicar las lecturas. */
function solveFor(
  readings: readonly FaceReading[],
  faces: readonly number[],
): Decoded & { cost: number } {
  let samples = arrange(readings, faces)
  const source = new Int32Array(54)
  const colorOf: number[] = new Array(54)
  let cost = colorCosts(samples)
  let found = search(cost)
  for (let pass = 0; pass < REBALANCE_PASSES; pass++) {
    rotate(found.code, source)
    found.facelets.forEach((color, i) => {
      colorOf[source[i]] = color
    })
    samples = rebalance(samples, colorOf)
    cost = colorCosts(samples)
    found = search(cost)
  }

  rotate(found.code, source)
  found.facelets.forEach((color, i) => {
    colorOf[source[i]] = color
  })
  const palette = COLORS.map((_, color) => mean(samples.filter((_, s) => colorOf[s] === color)))
  const doubtful = found.facelets.flatMap((color, i) => {
    const row = source[i] * 6
    let other = Number.POSITIVE_INFINITY
    for (let c = 0; c < 6; c++) if (c !== color) other = Math.min(other, cost[row + c])
    return cost[row + color] >= other * 0.6 ? [i] : []
  })
  const { facelets, alternative } = found
  return { facelets, doubtful, alternative, palette, cost: found.cost }
}

/** Hasta acá las dudas son de stickers sueltos; con más, puede que los centros estén mal puestos. */
const FEW_DOUBTS = 3
/** Cuántos repartos de centros se prueban a fondo además del más parecido al de fábrica. */
const RETRIES = 3

export function decode(readings: readonly FaceReading[]): Decoded {
  // En un cubo de colores claros, un centro puede parecerse más al de fábrica de otra cara. Con
  // los centros cruzados casi ningún cubo cierra: si las lecturas no cierran, se prueban otros.
  const [likely, ...others] = placements(readings.map((r) => r[4]))
  let best = solveFor(readings, likely)
  if (best.doubtful.length > FEW_DOUBTS) {
    const rough = (faces: number[], limit?: number) =>
      search(colorCosts(arrange(readings, faces)), limit).cost
    let limit = rough(likely)
    let retries: { faces: number[]; cost: number }[] = []
    for (const faces of others) {
      const cost = rough(faces, limit)
      if (cost >= limit) continue
      retries = [...retries, { faces, cost }].sort((a, b) => a.cost - b.cost).slice(0, RETRIES)
      if (retries.length === RETRIES) limit = retries[RETRIES - 1].cost
    }
    for (const { faces } of retries) {
      const found = solveFor(readings, faces)
      if (found.cost < best.cost) best = found
    }
  }
  const { facelets, doubtful, alternative, palette } = best
  return { facelets, doubtful, alternative, palette }
}
