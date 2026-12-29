/**
 * Mezclas para competir: dos cubos que quedan exactamente iguales.
 *
 * Como en las competencias oficiales, la mezcla sale de un estado elegido al azar entre los 43
 * trillones posibles, no de giros al azar: así no hay mezclas más fáciles que otras. Los giros
 * son la solución de ese estado, al revés.
 */
import {
  applyMoves,
  compose,
  invertMoves,
  type Move,
  type Orbit,
  type Pieces,
  parity,
  readPieces,
  SOLVED,
} from './cube.ts'
import { solve } from './solve.ts'

/** Número al azar en [0, 1) del generador criptográfico: nadie puede prever la mezcla. */
const secure = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32

const shuffled = (n: number, random: () => number) => {
  const out = Array.from({ length: n }, (_, i) => i)
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** Torsiones al azar que suman cero: la última la deciden las demás. */
const twisted = (n: number, twists: number, random: () => number) => {
  const out = Array.from({ length: n - 1 }, () => Math.floor(random() * twists))
  out.push((twists - (out.reduce((a, b) => a + b, 0) % twists)) % twists)
  return out
}

/** Un estado armable al azar, todos con la misma probabilidad. */
export function randomPieces(random: () => number = secure): Pieces {
  const corners: Orbit = { pieces: shuffled(8, random), orientation: twisted(8, 3, random) }
  const edges: Orbit = { pieces: shuffled(12, random), orientation: twisted(12, 2, random) }
  // Esquinas y aristas tienen que permutarse con la misma paridad. Cambiar dos aristas de lugar
  // empareja los estados que no cumplen con los que sí, uno a uno: la distribución no se tuerce.
  if (parity(corners.pieces) !== parity(edges.pieces))
    [edges.pieces[0], edges.pieces[1]] = [edges.pieces[1], edges.pieces[0]]
  return { corners, edges }
}

/** Una mezcla nueva: los giros que llevan un cubo armado a un estado al azar. */
export async function randomScramble(random: () => number = secure): Promise<Move[]> {
  for (;;) {
    const solution = await solve(randomPieces(random))
    // Como en el reglamento: un estado que se arma con un giro no es una mezcla.
    if (solution.length > 1) return invertMoves(solution)
  }
}

/**
 * Los giros que dejan el cubo `current` igual a uno armado después de `scramble`. Si el cubo
 * está armado son los de la mezcla; si no, los que hagan falta, sin armarlo antes.
 */
export async function mixFrom(current: Pieces, scramble: readonly Move[]): Promise<Move[]> {
  const before = readPieces(applyMoves(SOLVED, invertMoves(scramble)))
  if (!before.ok) throw new Error('Una mezcla siempre deja un cubo armable')
  // Lo que falta es deshacer lo que se le hizo a `current` y mezclar. Eso mismo resuelve al cubo
  // al que se le deshizo la mezcla y después se le hizo lo de `current`.
  return solve(compose(before.pieces, current))
}
