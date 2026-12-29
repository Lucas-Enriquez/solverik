/**
 * Cómo se reconoce un cubo por lo que muestra una cara. El seguimiento compara explicaciones sin
 * saber de colores ni de formas; lo que cambia entre un 3x3 común y un Mirror está acá.
 */
import type { Facelets } from '../cube/cube.ts'
import { type Shape, SIDES, thickness } from '../cube/mirror.ts'
import { cellsOf, type Pose, poseIndex } from '../cube/pose.ts'
import type { Spans } from '../vision/blocks.ts'
import type { FaceReading } from '../vision/decode.ts'
import { misfit } from '../vision/decode-mirror.ts'
import type { Lab } from '../vision/oklab.ts'

export interface Optics<Reading> {
  /** Lo que se vería en cada celda. Dos celdas con el mismo número se ven iguales. */
  look(facelets: Facelets, pose: Pose): readonly number[]
  /** Celdas donde se ve la pieza; en las demás puede haber un dedo o un reflejo. */
  visible(reading: Reading, stickers?: readonly boolean[]): boolean[]
  /** Qué tan mal explica `look` lo leído en las celdas a la vista. */
  cost(reading: Reading, look: readonly number[], visible: readonly boolean[]): number
  /**
   * `fit`: costo máximo para aceptar una explicación. La mejor que predice otra cosa tiene que
   * costar `margin` más y `ratio` veces más.
   */
  limits: { fit: number; margin: number; ratio: number }
}

/** Tope por sticker: un dedo o un reflejo no puede hundir una explicación entera. */
const CAP = 0.03
/** Peso de la luz en la distancia, como en `distance2`. */
const LIGHTNESS = 0.35
/**
 * Una celda cuyo color queda más lejos que esto de todos los de la paleta no muestra un sticker.
 * Dos colores de la paleta, rojo y naranja, están a 0,0056.
 */
const HIDDEN = 0.008

/** El 3x3 común: cada celda muestra un color de la paleta que dejó el escaneo. */
export const colorOptics = (palette: readonly Lab[]): Optics<FaceReading> => ({
  look: (facelets, pose) => cellsOf(pose).map((f) => facelets[f]),
  visible: (reading, stickers) => visibleCells(reading, stickers, palette),
  cost: (reading, look, visible) => fit(reading, look, palette, visible),
  // Un solo sticker rojo tomado por naranja suma alrededor de 0,005.
  limits: { fit: 0.03, margin: 0.0025, ratio: 1.6 },
})

/** Capa del medio: mide lo mismo en cualquier estado. */
const MIDDLE = 6

/**
 * El Mirror: cada celda muestra un rectángulo, con el ancho y el alto de las capas de donde vienen
 * los costados de la pieza. `shape` es la que midió el escaneo.
 */
export const mirrorOptics = (shape: Shape): Optics<Spans> => {
  const expected = [0, 1, 2, 3, 4, 5].map((side) => thickness(shape, side))
  return {
    look: (facelets, pose) =>
      SIDES[poseIndex(pose)].map(([across, along]) => {
        const side = (facelet: number) => (facelet < 0 ? MIDDLE : facelets[facelet])
        return side(across) * 7 + side(along)
      }),
    visible: (reading, stickers) =>
      reading.map(([across], j) => !Number.isNaN(across) && (stickers?.[j] ?? true)),
    cost: (reading, look, visible) => {
      let cost = 0
      for (let j = 0; j < 9; j++) {
        if (!visible[j]) continue
        const across = Math.floor(look[j] / 7)
        const along = look[j] % 7
        if (across !== MIDDLE) cost += misfit(reading[j][0], expected[across])
        if (along !== MIDDLE) cost += misfit(reading[j][1], expected[along])
      }
      return cost
    },
    // Confundir las dos capas más parecidas en una sola medida suma alrededor de 0,04.
    limits: { fit: 0.2, margin: 0.03, ratio: 1.6 },
  }
}

/** Distancia entre un color leído, corregido por `shift`, y uno de la paleta. */
function distance(seen: Lab, want: Lab, shift: Lab = [0, 0, 0]) {
  const l = (seen[0] - want[0] - shift[0]) * LIGHTNESS
  const a = seen[1] - want[1] - shift[1]
  const b = seen[2] - want[2] - shift[2]
  return l * l + a * a + b * b
}

/**
 * Celdas que muestran un sticker: el detector lo vio y su color se parece a alguno de la paleta.
 * Un dedo encima no deja ver la forma del sticker; un reflejo, su color.
 */
function visibleCells(
  reading: FaceReading,
  stickers: readonly boolean[] | undefined,
  palette: readonly Lab[],
): boolean[] {
  const closest = (seen: Lab, shift?: Lab) =>
    palette.reduce((a, b) => (distance(seen, b, shift) < distance(seen, a, shift) ? b : a))
  // La exposición se estima con la mediana, para que lo tapado no la arrastre.
  const offsets = reading.map((seen) => {
    const want = closest(seen)
    return [seen[0] - want[0], seen[1] - want[1], seen[2] - want[2]]
  })
  const median = (c: number) => offsets.map((o) => o[c]).sort((a, b) => a - b)[offsets.length >> 1]
  const shift: Lab = [median(0), median(1), median(2)]
  return reading.map(
    (seen, j) => (stickers?.[j] ?? true) && distance(seen, closest(seen, shift), shift) < HIDDEN,
  )
}

/**
 * Qué tan mal explican los colores predichos a los leídos en las celdas a la vista. Antes de
 * comparar descuenta el corrimiento promedio, que es la exposición de la cámara y no una
 * diferencia de color.
 */
function fit(
  reading: FaceReading,
  colors: readonly number[],
  palette: readonly Lab[],
  visible: readonly boolean[],
) {
  let n = 0
  let dL = 0
  let da = 0
  let db = 0
  for (let j = 0; j < 9; j++) {
    if (!visible[j]) continue
    const seen = reading[j]
    const want = palette[colors[j]]
    n++
    dL += seen[0] - want[0]
    da += seen[1] - want[1]
    db += seen[2] - want[2]
  }
  // El 3 frena la corrección cuando la cara tiene pocos colores distintos.
  const shift: Lab = [dL / (n + 3), da / (n + 3), db / (n + 3)]
  let cost = 0
  for (let j = 0; j < 9; j++)
    if (visible[j]) cost += Math.min(CAP, distance(reading[j], palette[colors[j]], shift))
  return cost
}
