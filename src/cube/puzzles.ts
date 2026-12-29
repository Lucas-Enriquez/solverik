/**
 * Los cubos que la app sabe armar. Todos comparten mecánica, solver y seguimiento con el 3x3; lo
 * que cambia es cómo se distinguen las piezas y, por eso, cómo se habla de ellas.
 */
export type PuzzleId = 'classic' | 'mirror'

interface Puzzle {
  name: string
  /** Cómo agarrarlo para que «arriba» y «frente» signifiquen lo mismo que en la app. */
  hold: string
  /** Lo mismo, como pedido. */
  grab: string
  /** Qué hacer si la lectura no coincide con el cubo. */
  fix: string
  review: string
  mismatch: string
}

export const PUZZLES: Record<PuzzleId, Puzzle> = {
  classic: {
    name: '3x3',
    hold: 'Blanco arriba, verde mirándote.',
    grab: 'Agarralo con el blanco arriba y el verde mirándote.',
    fix: 'Corregir colores',
    review: 'Revisá los colores',
    mismatch: 'Las piezas marcadas tienen colores que no van juntos en un cubo real.',
  },
  mirror: {
    name: 'Mirror',
    hold: 'El centro más salido arriba, el segundo mirándote.',
    grab: 'Agarralo con el centro más salido arriba y el segundo más salido mirándote.',
    fix: 'Corregir alturas',
    review: 'Revisá las alturas',
    mismatch: 'Las piezas marcadas tienen alturas que no van juntas en un cubo real.',
  },
}

export const isPuzzle = (id: string | null): id is PuzzleId => !!id && Object.hasOwn(PUZZLES, id)
