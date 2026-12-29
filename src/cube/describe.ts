import type { Move, Problem } from './cube.ts'
import { heightOf, type Shape } from './mirror.ts'
import { COLORS } from './palette.ts'
import { PUZZLES, type PuzzleId } from './puzzles.ts'

/** Orden de FACES. Vale con el cubo quieto: blanco arriba y verde hacia la persona. */
const LAYERS = [
  { where: 'Fila de arriba', clockwise: 'hacia la izquierda', counter: 'hacia la derecha' },
  { where: 'Columna derecha', clockwise: 'hacia arriba', counter: 'hacia abajo' },
  { where: 'Cara del frente', clockwise: 'como el reloj', counter: 'al revés del reloj' },
  { where: 'Fila de abajo', clockwise: 'hacia la derecha', counter: 'hacia la izquierda' },
  { where: 'Columna izquierda', clockwise: 'hacia abajo', counter: 'hacia arriba' },
  {
    where: 'Cara de atrás',
    clockwise: 'al revés del reloj, visto desde adelante',
    counter: 'como el reloj, visto desde adelante',
  },
] as const

/**
 * Con la imagen espejada (la cámara mira a la persona) el frente de la pantalla es el lado
 * lejano del cubo y la cara de atrás es la que la persona tiene enfrente.
 */
const MIRRORED: Partial<Record<number, { where: string; clockwise: string; counter: string }>> = {
  2: {
    where: 'Cara que ve la cámara',
    clockwise: 'como el reloj en la pantalla',
    counter: 'al revés del reloj en la pantalla',
  },
  5: { where: 'Cara que te mira', clockwise: 'al revés del reloj', counter: 'como el reloj' },
}

export const FACE_WORDS = ['Arriba', 'Derecha', 'Frente', 'Abajo', 'Izquierda', 'Atrás'] as const

/** El giro en palabras, para quien no conoce la notación. */
export function describeMove({ face, turns }: Move, mirrored = false) {
  const { where, clockwise, counter } = (mirrored && MIRRORED[face]) || LAYERS[face]
  return { where, how: turns === 2 ? 'media vuelta' : turns === 1 ? clockwise : counter }
}

/** `puzzle`: si las piezas se distinguen por color o por altura; `shape`, la de un Mirror. */
export function describeProblem(
  problem: Problem,
  puzzle: PuzzleId = 'classic',
  shape?: Shape,
): string {
  const { review, mismatch } = PUZZLES[puzzle]
  switch (problem.kind) {
    case 'incomplete':
      return problem.missing === 1
        ? 'Falta pintar una casilla.'
        : `Faltan pintar ${problem.missing} casillas.`
    case 'count':
      return shape && puzzle === 'mirror'
        ? `Hay ${problem.found} casillas con altura ${heightOf(shape, problem.color)} y tienen que ser 9.`
        : `Hay ${problem.found} ${COLORS[problem.color].plural} y tienen que ser 9.`
    case 'pieces':
      return mismatch
    case 'twisted-corner':
      return `Una esquina está girada sobre sí misma. ${review}; si no hay error, hay que girarla a mano en tu cubo.`
    case 'flipped-edge':
      return `Una arista está dada vuelta. ${review}; si no hay error, hay que desarmarla y ponerla al revés.`
    case 'parity':
      return `Hay dos piezas intercambiadas. ${review}; si no hay error, el cubo se armó mal después de desarmarlo.`
  }
}
