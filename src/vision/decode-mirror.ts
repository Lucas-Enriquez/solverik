/**
 * De seis caras medidas a un Mirror.
 *
 * Como con los colores, se busca entre los cubos que existen el que mejor explica lo que se vio.
 * Mirando una cara de frente, el ancho de una pieza es el grosor de la capa de la que viene su
 * costado: cada medida habla del facelet de al lado, no del que se está mirando. Las esquinas se
 * miden dos veces y las aristas una.
 *
 * Los centros no se pueden medir de frente: se confía en que el cubo se agarró como se pidió.
 */
import { type Facelets, toFacelets } from '../cube/cube.ts'
import { ROTATED } from '../cube/geometry.ts'
import {
  flip,
  NOMINAL_SHAPE,
  type Shape,
  SIDES,
  START,
  type Tile,
  TURNS,
  type Turn,
  thickness,
} from '../cube/mirror.ts'
import { type Axes, type Pose, poseIndex, poseOf } from '../cube/pose.ts'
import { FILL, type Spans } from './blocks.ts'
import { legalize, margins } from './decode.ts'

export interface DecodedMirror {
  facelets: Facelets
  /** Facelets de piezas que podrían ser otras. */
  doubtful: number[]
  /** La forma de este cubo, ajustada a lo que se midió. */
  shape: Shape
  /**
   * La misma forma como la ve la cámara. Los stickers no llegan al borde de la pieza, así que las
   * diferencias entre capas se ven algo mayores de lo que son. Es la que usa la guía en vivo.
   */
  seen: Shape
  /** Raíz del error medio de las medidas, en capas. */
  error: number
  /** Se empezó por otra cara que la pedida, y ya está tenido en cuenta en `facelets`. */
  misheld: boolean
}

/** Cómo se da vuelta el cubo entre una cara y la siguiente. Se puede hacer para el otro lado. */
export const ROUTE: readonly { turn: Turn; times: 1 | 2 }[] = [
  { turn: 'left', times: 1 },
  { turn: 'left', times: 1 },
  { turn: 'left', times: 1 },
  { turn: 'down', times: 1 },
  { turn: 'down', times: 2 },
]
const OTHER_WAY: Record<Turn, Turn> = { left: 'right', right: 'left', up: 'down', down: 'up' }

/**
 * Las seis poses de `ROUTE` empezando en `start`. `side` y `tip`: si los giros se hicieron para el
 * otro lado.
 */
export function posesOf(start: Axes = START, side = false, tip = false): Pose[] {
  let hold = start
  const holds = [hold]
  for (const { turn, times } of ROUTE) {
    const reversed = turn === 'left' || turn === 'right' ? side : tip
    for (let i = 0; i < times; i++) hold = TURNS[reversed ? OTHER_WAY[turn] : turn](hold)
    holds.push(hold)
  }
  return holds.map(poseOf)
}

/** Tope por medida, para que una mala no arrastre a la pieza entera. */
const COST_CAP = 0.09
/**
 * Una pieza alta tapa parte de la de al lado, así que medir de menos es común y medir de más, no.
 */
const HIDDEN = 0.5
/** Si cambiar una pieza empeora la explicación menos que esto, esa pieza queda en duda. */
const DOUBT = 0.02

/**
 * Cuánto tiene que encarecer la paridad para sospechar de cómo se agarró el cubo. Por debajo, lo
 * más probable es una pieza mal medida.
 */
const MISHELD = 0.03

interface Measure {
  facelet: number
  value: number
}

/** Cada medida, con el facelet del que habla según cómo se tenía el cubo. */
function measuresOf(views: readonly Spans[], poses: readonly Pose[]): Measure[] {
  return views.flatMap((spans, i) =>
    SIDES[poseIndex(poses[i])].flatMap((sides, j) =>
      sides.flatMap((facelet, k) =>
        facelet < 0 || Number.isNaN(spans[j][k]) ? [] : [{ facelet, value: spans[j][k] }],
      ),
    ),
  )
}

/** Costo de que una medida venga de una capa de ese grosor. */
export function misfit(value: number, expected: number) {
  const off = value - expected
  return Math.min(COST_CAP, off * off * (off < 0 ? HIDDEN : 1))
}

const IDENTITY = Int32Array.from({ length: 54 }, (_, i) => i)
const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]

/**
 * Si la forma corresponde a un cubo agarrado como se pidió. Las mismas medidas las explica también
 * un cubo dado vuelta entero, con los ejes cambiados de nombre: esto lo descarta.
 */
const isHeld = ([up, right, front]: Shape) => up > front && front > Math.abs(right)

/** Vueltas de ajuste: con el cubo propuesto se corrige la forma, y con ella el cubo. */
const PASSES = 3

type Fit = Omit<DecodedMirror, 'shape' | 'misheld'> & { strain: number }

function fit(measures: readonly Measure[], initial: Shape): Fit {
  let seen = initial
  let best: Fit | null = null
  for (let pass = 0; pass < PASSES; pass++) {
    const cost = new Float64Array(54 * 6)
    for (const { facelet, value } of measures)
      for (let side = 0; side < 6; side++)
        cost[facelet * 6 + side] += misfit(value, thickness(seen, side))
    const found = legalize(IDENTITY, cost)
    const error = Math.sqrt(found.cost / Math.max(1, measures.length))
    const facelets = toFacelets(found)
    if (!best || error < best.error) {
      const doubtful = margins(found).flatMap((margin, f) => (margin < DOUBT ? [f] : []))
      best = { facelets, doubtful, seen, error, strain: found.strain }
    }
    // Cuánto se aparta cada eje del medio, según todas las piezas que vienen de sus dos lados.
    seen = seen.map((_, axis) =>
      median(
        measures.flatMap(({ facelet, value }) => {
          const side = facelets[facelet]
          return side % 3 === axis ? [side < 3 ? value - 1 : 1 - value] : []
        }),
      ),
    ) as unknown as Shape
    if (!isHeld(seen)) break
  }
  return best!
}

const scaled = (shape: Shape, k: number) => shape.map((v) => v * k) as unknown as Shape
/** La forma de fábrica como la ve la cámara. */
export const SEEN_SHAPE = scaled(NOMINAL_SHAPE, 1 / FILL)

/** La mejor explicación de las seis caras si se empezó en `start`. */
function decodeFrom(start: Axes, views: readonly Spans[]): Fit {
  let best: Fit | null = null
  for (const side of [false, true])
    for (const tip of [false, true]) {
      const measures = measuresOf(views, posesOf(start, side, tip))
      for (const shape of [SEEN_SHAPE, flip(SEEN_SHAPE)]) {
        const found = fit(measures, shape)
        if (!best || found.error < best.error) best = found
      }
    }
  return best!
}

/** `views`: las seis caras en el orden de `ROUTE`, empezando por la del frente. */
export function decodeMirror(views: readonly Spans[]): DecodedMirror {
  let best = decodeFrom(START, views)
  let misheld = false
  if (best.strain > MISHELD) {
    // No se podría armar con esos centros. Lo más fácil de confundir es el segundo que más
    // sobresale con el tercero, que está un cuarto de vuelta al lado: si empezando por ese todo
    // cierra, era eso.
    const third = best.seen[1] > 0 ? TURNS.left(START) : TURNS.right(START)
    const other = decodeFrom(third, views)
    if (!other.strain && other.error < best.error) {
      best = other
      misheld = true
    }
  }
  const { facelets, doubtful, seen, error } = best
  return { facelets, doubtful, seen, error, misheld, shape: scaled(seen, FILL) }
}

/** Dónde queda, en una cara vista de frente, lo medido en cada celda. */
export function measuredTiles(spans: Spans): (Tile | null)[] {
  return spans.map(([across, along], j) => {
    if (Number.isNaN(across)) return null
    const place = (index: number, seen: number) => {
      const size = index ? 1 + (seen - 1) * FILL : 1
      return { size, center: index * (0.5 + size / 2) }
    }
    const x = place((j % 3) - 1, across)
    const y = place(Math.floor(j / 3) - 1, along)
    return { x: x.center, y: y.center, width: x.size, height: y.size }
  })
}

/** Las caras medidas hasta ahora, cada una derecha en su lugar del desplegado. */
export function measuredNet(views: readonly Spans[]): (Tile | null)[] {
  const net: (Tile | null)[] = new Array(54).fill(null)
  const poses = posesOf()
  views.forEach((spans, i) => {
    const { face, rotation } = poses[i]
    const upright = ROTATED[rotation].map((from) => spans[from])
    const turned = rotation % 2 ? upright.map(([a, b]) => [b, a] as const) : upright
    measuredTiles(turned).forEach((tile, j) => {
      net[face * 9 + j] = tile
    })
  })
  return net
}
