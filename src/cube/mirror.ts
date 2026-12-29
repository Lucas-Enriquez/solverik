/**
 * El Mirror (Mirror Blocks) es un 3x3 por dentro: en vez de colores, cada cara de una pieza
 * sobresale distinto. El estado se guarda igual, como 54 facelets de 0 a 5; acá el número no es
 * un color sino de qué lado del cubo armado viene esa cara, y por lo tanto cuánto sobresale.
 *
 * Los cortes están a la misma distancia del centro en los tres ejes (si no, no giraría); lo que
 * está corrido es la cáscara. Todo se mide en capas del medio, unos 19 mm.
 */
import type { Facelets } from './cube.ts'
import { dot, FACELETS, FACES, type Face, FRAMES, type Vec3 } from './geometry.ts'
import { type Axes, axesOf, cellsOf, POSES, type Pose, poseIndex } from './pose.ts'

/**
 * Cuánto más gruesa que la del medio es la capa de arriba, la de la derecha y la del frente. Las
 * opuestas son más finas en la misma medida. El signo de la derecha depende del fabricante: hay
 * cubos que son la imagen en el espejo de otros.
 */
export type Shape = readonly [up: number, right: number, front: number]

/** Medida en fotos de un cubo real. Cada escaneo la ajusta al cubo que tiene adelante. */
export const NOMINAL_SHAPE: Shape = [0.55, 0.17, 0.35]

/** El mismo cubo en el espejo. */
export const flip = ([up, right, front]: Shape): Shape => [up, -right, front]

/** Grosor de la capa que da al lado `side`. FACES pone cada lado tres lugares antes del opuesto. */
export const thickness = (shape: Shape, side: number) =>
  1 + (side < 3 ? shape[side] : -shape[side - 3])

/** Los lados, del más hundido al que más sobresale. */
export const byHeight = (shape: Shape) =>
  [0, 1, 2, 3, 4, 5].sort((a, b) => thickness(shape, a) - thickness(shape, b))

const at = (cubie: Vec3, normal: Vec3) =>
  FACELETS.findIndex((f) => dot(f.normal, normal) === 1 && f.cubie.every((c, k) => c === cubie[k]))

/**
 * El otro facelet de la misma pieza que mira para el lado de `axis`, o −1 si la pieza está en la
 * capa del medio de ese eje. Es el que decide hasta dónde llega la pieza en esa dirección.
 */
export function sibling(facelet: number, axis: Vec3): number {
  const { cubie } = FACELETS[facelet]
  const side = dot(cubie, axis)
  return side ? at(cubie, [axis[0] * side, axis[1] * side, axis[2] * side]) : -1
}

/** Por celda, los facelets que dan el ancho y el alto de lo que se ve en ella. */
export function sidesOf(pose: Pose): (readonly [across: number, along: number])[] {
  const { right, down } = axesOf(pose)
  return cellsOf(pose).map((f) => [sibling(f, right), sibling(f, down)])
}
/** SIDES[pose][celda]: `sidesOf` de las 24 poses. */
export const SIDES = POSES.map(sidesOf)

/** Extremos de una pieza a lo largo de un eje: `index` es −1, 0 o 1 y `side` el lado al que da. */
function extent(shape: Shape, index: number, side: number): [number, number] {
  if (!index) return [-0.5, 0.5]
  // Sin saber todavía de qué lado viene, se la dibuja como a las del medio.
  const far = 0.5 + (side < 0 ? 1 : thickness(shape, side))
  return index > 0 ? [0.5, far] : [-far, -0.5]
}

/** Altura de un lado, de 1 (el más hundido) a 6 (el más salido): así se los nombra en pantalla. */
export const heightOf = (shape: Shape, side: number) => byHeight(shape).indexOf(side) + 1

/** Lo que mide la capa del medio en un Mirror común, para poder comparar con una regla. */
const LAYER_MM = 19
export const millimeters = (shape: Shape, side: number) =>
  Math.round(thickness(shape, side) * LAYER_MM)

/** Un rectángulo de una cara vista de frente, en capas y con el centro de la cara en el origen. */
export interface Tile {
  x: number
  y: number
  width: number
  height: number
}

/** Hasta dónde puede llegar una pieza desde el centro de la cara. */
export const TILE_REACH = 2.1

/** Los nueve rectángulos que se ven con el cubo en `pose`, por celda. */
export function tilesAt(state: Facelets, shape: Shape, pose: Pose): Tile[] {
  return SIDES[poseIndex(pose)].map(([across, along], j) => {
    const [x0, x1] = extent(shape, (j % 3) - 1, across < 0 ? -1 : state[across])
    const [y0, y1] = extent(shape, Math.floor(j / 3) - 1, along < 0 ? -1 : state[along])
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, width: x1 - x0, height: y1 - y0 }
  })
}

/** El rectángulo de cada facelet, con su cara derecha como en el desplegado. */
export const tilesOf = (state: Facelets, shape: Shape): Tile[] =>
  FACES.flatMap((_, face) => tilesAt(state, shape, { face: face as Face, rotation: 0 }))

/** Lugar de cada pieza y el facelet que da a cada eje (−1 si es la capa del medio). */
export const SLOTS: readonly { cubie: Vec3; facelets: readonly number[] }[] = [-1, 0, 1].flatMap(
  (x) =>
    [-1, 0, 1].flatMap((y) =>
      [-1, 0, 1].flatMap((z) => {
        const cubie: Vec3 = [x, y, z]
        const axes: Vec3[] = [
          [x, 0, 0],
          [0, y, 0],
          [0, 0, z],
        ]
        return x || y || z ? [{ cubie, facelets: axes.map((normal) => at(cubie, normal)) }] : []
      }),
    ),
)

/** La pieza que ocupa el lugar `slot`, como caja: centro y medidas. */
export function blockAt(state: Facelets, shape: Shape, slot: number) {
  const { cubie, facelets } = SLOTS[slot]
  const spans = facelets.map((f, k) => extent(shape, cubie[k], f < 0 ? -1 : state[f]))
  return {
    center: spans.map(([a, b]) => (a + b) / 2) as unknown as Vec3,
    size: spans.map(([a, b]) => b - a) as unknown as Vec3,
  }
}

const minus = (v: Vec3): Vec3 => [-v[0] || 0, -v[1] || 0, -v[2] || 0]
/** Un cuarto con el frente yéndose hacia la izquierda, la derecha, arriba o abajo de la imagen. */
export const TURNS = {
  left: ({ out, right, down }: Axes): Axes => ({ out: right, right: minus(out), down }),
  right: ({ out, right, down }: Axes): Axes => ({ out: minus(right), right: out, down }),
  down: ({ out, right, down }: Axes): Axes => ({ out: minus(down), right, down: out }),
  up: ({ out, right, down }: Axes): Axes => ({ out: down, right, down: minus(out) }),
} as const
export type Turn = keyof typeof TURNS

/** Tal como se pide agarrarlo: el centro que más sobresale arriba y el segundo a la cámara. */
export const START: Axes = { out: FRAMES.F.normal, right: FRAMES.F.right, down: FRAMES.F.down }
