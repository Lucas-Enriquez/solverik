/** Cómo está agarrado el cubo frente a la cámara: qué cara la mira y cuánto está girada. */
import { dot, FACELETS, FACES, type Face, ROTATED, type Vec3 } from './geometry.ts'

export type Rotation = 0 | 1 | 2 | 3

/** Cara que mira a la cámara y cuántos cuartos horarios está girada en la imagen. */
export interface Pose {
  face: Face
  rotation: Rotation
}

export const POSES: readonly Pose[] = FACES.flatMap((_, face) =>
  ([0, 1, 2, 3] as const).map((rotation) => ({ face: face as Face, rotation })),
)

/** CELLS[pose][j] = facelet que aparece en la celda j de la grilla. */
const CELLS = POSES.map(({ face, rotation }) => {
  const out: number[] = []
  ROTATED[rotation].forEach((cell, i) => {
    out[cell] = face * 9 + i
  })
  return out
})

export const poseIndex = ({ face, rotation }: Pose) => face * 4 + rotation
export const cellsOf = (pose: Pose): readonly number[] => CELLS[poseIndex(pose)]

/** Los ejes de la imagen expresados en el cubo. */
export interface Axes {
  /** Normal de la cara que mira a la cámara. */
  out: Vec3
  /** Hacia la derecha de la imagen, sin espejar. */
  right: Vec3
  /** Hacia abajo de la imagen. */
  down: Vec3
}

export function axesOf(pose: Pose): Axes {
  const cells = cellsOf(pose)
  const at = (j: number) => FACELETS[cells[j]].cubie
  const half = (a: Vec3, b: Vec3): Vec3 => [(a[0] - b[0]) / 2, (a[1] - b[1]) / 2, (a[2] - b[2]) / 2]
  return { out: FACELETS[cells[4]].normal, right: half(at(5), at(3)), down: half(at(7), at(1)) }
}

/** La pose en que el cubo se ve con esos ejes. */
export const poseOf = ({ out, down }: Pick<Axes, 'out' | 'down'>): Pose =>
  POSES.find((pose) => {
    const axes = axesOf(pose)
    return dot(axes.out, out) === 1 && dot(axes.down, down) === 1
  })!
