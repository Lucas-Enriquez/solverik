import { ROTATED } from '../cube/geometry.ts'
import type { BlocksView, Spans } from './blocks.ts'
import type { FaceReading } from './decode.ts'
import type { Lattice } from './detect.ts'
import { distance2, type Lab } from './oklab.ts'

/** Cuadros seguidos con la cara quieta que hacen falta para darla por leída. */
const HOLD_FRAMES = 9
/** Cuadros sin detección que se perdonan: un reflejo no debería reiniciar la cuenta. */
const GRACE_FRAMES = 3
const MAX_DRIFT = 0.3
const MAX_COLOR_JUMP = 0.0016
const SAME_FACE = 0.0016
const SAME_CENTER = 0.003
/**
 * La cámara reajusta exposición y balance de blancos sola, y eso corre los nueve colores juntos.
 * Descontado ese corrimiento, dos vistas de una cara difieren en menos que esta fracción de su
 * contraste.
 */
const SAME_PATTERN = 0.15
/** Hasta dónde llega un corrimiento de la cámara; más que esto es otra cara con el mismo dibujo. */
const MAX_LIGHT_SHIFT = 0.01
/** Con menos contraste la cara es de un solo color y no hay dibujo que comparar. */
const MIN_CONTRAST = 0.002

export type Tracking<Reading = FaceReading> =
  | { state: 'searching' }
  /** Se ve la cara, pero le faltan piezas: está inclinada o tapada. Solo en el Mirror. */
  | { state: 'partial' }
  /** La cara está a la vista; `progress` va de 0 a 1 mientras se mantiene quieta. */
  | { state: 'holding'; progress: number }
  /** Es una de las que ya se leyeron. */
  | { state: 'known' }
  | { state: 'captured'; reading: Reading }

/** Diferencia media entre dos caras, girando la primera como mejor coincida. */
const difference = (a: FaceReading, b: FaceReading) =>
  Math.min(
    ...ROTATED.map((turned) => turned.reduce((sum, from, i) => sum + distance2(a[from], b[i]), 0)),
  ) / 9

const NEUTRAL: Lab = [0, 0, 0]

/** El color promedio de la cara, y cuánto se aparta de él cada sticker. */
function pattern(face: FaceReading) {
  const average = [0, 1, 2].map((k) => face.reduce((sum, lab) => sum + lab[k], 0) / 9)
  const light: Lab = [average[0], average[1], average[2]]
  const cells = face.map((lab): Lab => [lab[0] - light[0], lab[1] - light[1], lab[2] - light[2]])
  const contrast = cells.reduce((sum, lab) => sum + distance2(lab, NEUTRAL), 0) / 9
  return { light, cells, contrast }
}

/** ¿Es la misma cara, quizás girada o con otra luz? */
export function sameFace(a: FaceReading, b: FaceReading): boolean {
  if (distance2(a[4], b[4]) <= SAME_CENTER && difference(a, b) < SAME_FACE) return true
  const [p, q] = [pattern(a), pattern(b)]
  const contrast = Math.min(p.contrast, q.contrast)
  return (
    contrast > MIN_CONTRAST &&
    distance2(p.light, q.light) < MAX_LIGHT_SHIFT &&
    difference(p.cells, q.cells) < SAME_PATTERN * contrast
  )
}

/** Decide cuándo una cara está lo bastante quieta como para guardarla. */
export class FaceTracker {
  private last: Lattice | null = null
  private mean: Lab[] = []
  private frames = 0
  private missed = 0

  push(
    seen: { lattice: Lattice; reading: FaceReading } | null,
    known: readonly FaceReading[],
  ): Tracking {
    if (!seen) {
      if (this.last && ++this.missed <= GRACE_FRAMES) return this.progress()
      this.reset()
      return { state: 'searching' }
    }
    this.missed = 0
    const { lattice, reading } = seen
    if (this.last && this.isSteady(lattice, reading)) {
      this.frames++
      const k = 1 / this.frames
      this.mean = this.mean.map((lab, i) => {
        const next = reading[i]
        return [
          lab[0] + (next[0] - lab[0]) * k,
          lab[1] + (next[1] - lab[1]) * k,
          lab[2] + (next[2] - lab[2]) * k,
        ]
      })
    } else {
      this.frames = 1
      this.mean = [...reading]
    }
    this.last = lattice

    if (known.some((face) => sameFace(this.mean, face))) return { state: 'known' }
    if (this.frames < HOLD_FRAMES) return this.progress()
    const captured = this.mean
    this.reset()
    return { state: 'captured', reading: captured }
  }

  reset() {
    this.last = null
    this.frames = 0
    this.missed = 0
  }

  private progress(): Tracking {
    return { state: 'holding', progress: Math.max(0, this.frames - 1) / (HOLD_FRAMES - 1) }
  }

  private isSteady(lattice: Lattice, reading: FaceReading) {
    const last = this.last!
    const pitch = Math.hypot(lattice.ux, lattice.uy)
    if (Math.hypot(lattice.x - last.x, lattice.y - last.y) > MAX_DRIFT * pitch) return false
    return reading.every((lab, i) => distance2(lab, this.mean[i]) < MAX_COLOR_JUMP)
  }
}

/** Diferencia media entre medidas, en capas, con que dos vistas son de la misma cara. */
const SAME_BLOCKS = 0.1
/** Más holgado contra la recién leída: mientras se da vuelta el cubo se la ve inclinada. */
const SAME_AS_LAST = 0.18
/** Cuánto puede cambiar una medida entre cuadros con la cara quieta. */
const MAX_SPAN_JUMP = 0.12

/** Las medidas de una cara girada `turns` cuartos horarios en la imagen. */
function turnSpans(spans: Spans, turns: number): Spans {
  const turned = ROTATED[turns].map((from) => spans[from])
  return turns % 2 ? turned.map(([across, along]) => [along, across] as const) : turned
}

/** Promedio de las diferencias en las medidas que distinguen una pieza de otra. */
export function spanDistance(a: Spans, b: Spans): number {
  let sum = 0
  let n = 0
  for (let j = 0; j < 9; j++) {
    const across = Math.abs(a[j][0] - b[j][0])
    const along = Math.abs(a[j][1] - b[j][1])
    if (Number.isNaN(across)) continue
    if (j % 3 !== 1) {
      sum += across
      n++
    }
    if (j < 3 || j > 5) {
      sum += along
      n++
    }
  }
  return n ? sum / n : Number.POSITIVE_INFINITY
}

/** Lo mismo que `FaceTracker` para el Mirror, que se reconoce por las medidas de sus piezas. */
export class BlocksTracker {
  private last: BlocksView | null = null
  private mean: Spans = []
  private frames = 0
  private missed = 0

  /** `known`: las caras ya leídas, en orden. */
  push(seen: BlocksView | null, known: readonly Spans[]): Tracking<Spans> {
    if (seen?.support !== 9) {
      if (this.last && ++this.missed <= GRACE_FRAMES) return this.progress()
      this.reset()
      return { state: seen ? 'partial' : 'searching' }
    }
    this.missed = 0
    if (this.last && this.isSteady(seen)) {
      this.frames++
      const k = 1 / this.frames
      this.mean = this.mean.map(([across, along], j) => [
        across + (seen.spans[j][0] - across) * k,
        along + (seen.spans[j][1] - along) * k,
      ])
    } else {
      this.frames = 1
      this.mean = seen.spans
    }
    this.last = seen

    const latest = known.at(-1)
    if (
      (latest && spanDistance(this.mean, latest) < SAME_AS_LAST) ||
      known.some((face) =>
        [0, 1, 2, 3].some((r) => spanDistance(this.mean, turnSpans(face, r)) < SAME_BLOCKS),
      )
    )
      return { state: 'known' }
    if (this.frames < HOLD_FRAMES) return this.progress()
    const reading = this.mean
    this.reset()
    return { state: 'captured', reading }
  }

  reset() {
    this.last = null
    this.frames = 0
    this.missed = 0
  }

  private progress(): Tracking<Spans> {
    return { state: 'holding', progress: Math.max(0, this.frames - 1) / (HOLD_FRAMES - 1) }
  }

  private isSteady({ lattice, spans }: BlocksView) {
    const { lattice: last } = this.last!
    const pitch = Math.hypot(last.ux, last.uy)
    if (Math.hypot(lattice.x - last.x, lattice.y - last.y) > MAX_DRIFT * pitch) return false
    return spanDistance(spans, this.mean) < MAX_SPAN_JUMP
  }
}
