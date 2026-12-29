/**
 * Cómo se ve un giro desde la cámara, según la cara que la mira y cómo está girada: qué parte de
 * esa cara se mueve y hacia dónde. Las direcciones van en coordenadas de la grilla
 * detectada, donde la celda (fila, columna) tiene su centro en (columna − 1, fila − 1).
 */
import type { Move } from '../cube/cube.ts'
import { add, cross, dot, FACELETS, FACES, type Face, FRAMES, type Vec3 } from '../cube/geometry.ts'
import { axesOf, cellsOf, type Pose } from '../cube/pose.ts'

/** Hacia dónde apunta, en la grilla, el "abajo" propio de la cara (de su fila 0 a su fila 2). */
export function faceDown(pose: Pose): readonly [number, number] {
  const cells = cellsOf(pose)
  const top = cells.indexOf(pose.face * 9 + 1)
  const bottom = cells.indexOf(pose.face * 9 + 7)
  return [(bottom % 3) - (top % 3), Math.floor(bottom / 3) - Math.floor(top / 3)]
}

export type Guide =
  /** Una fila o columna de la cara visible se desliza en la dirección (dx, dy). */
  | { kind: 'layer'; cells: readonly number[]; dx: number; dy: number; half: boolean }
  /** Gira la cara entera; `behind`: la de atrás, que la cámara no ve. Sentido en la imagen. */
  | { kind: 'spin'; behind: boolean; clockwise: boolean; half: boolean }
  /** El cubo entero se da vuelta en la mano: el frente se va hacia (dx, dy). */
  | { kind: 'cube'; dx: number; dy: number; half: boolean }

/** Signo del ángulo alrededor de la normal de la cara que gira: el sentido horario es negativo. */
const spinSign = (move: Move) => (move.turns === 3 ? 1 : -1)

/** Cómo se ve `move` desde la cámara, con el cubo en `pose`. */
export function guideFor(move: Move, pose: Pose): Exclude<Guide, { kind: 'cube' }> {
  const { out, right, down } = axesOf(pose)
  const axis = FRAMES[FACES[move.face]].normal
  const sign = spinSign(move)
  const half = move.turns === 2
  const facing = dot(axis, out)
  if (facing) {
    // Velocidad del sticker de la derecha si girara con la capa: su componente vertical da el
    // sentido en la imagen. Vale igual para la cara de atrás, que gira alrededor del mismo eje.
    const speed = cross(axis, add(out, right))
    return { kind: 'spin', behind: facing < 0, clockwise: sign * dot(speed, down) > 0, half }
  }
  const speed = cross(axis, out)
  const cells = cellsOf(pose)
  return {
    kind: 'layer',
    cells: [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((j) => dot(FACELETS[cells[j]].cubie, axis) === 1),
    // `|| 0` para no devolver −0.
    dx: sign * dot(speed, right) || 0,
    dy: sign * dot(speed, down) || 0,
    half,
  }
}

/**
 * El giro contado como se ve en la pantalla: la cara que mira a la cámara es el frente, y
 * arriba y derecha son las de la pantalla. Si la imagen va espejada el sentido se invierte.
 */
export function moveOnScreen(move: Move, pose: Pose, mirrored: boolean): Move {
  const { out, right, down } = axesOf(pose)
  const side: Vec3 = mirrored ? [-right[0], -right[1], -right[2]] : right
  const up: Vec3 = [-down[0], -down[1], -down[2]]
  const axis = FRAMES[FACES[move.face]].normal
  // En el orden de FACES: arriba, derecha y frente; las opuestas están tres lugares después.
  const directions = [up, side, out]
  const k = directions.findIndex((v) => dot(axis, v) !== 0)
  const face = (dot(axis, directions[k]) > 0 ? k : k + 3) as Face
  const turns = mirrored && move.turns !== 2 ? ((4 - move.turns) as Move['turns']) : move.turns
  return { face, turns }
}
