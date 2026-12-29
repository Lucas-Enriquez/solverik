import type { KPatternData } from 'cubing/kpuzzle'
import { type Move, type Pieces, parseMoves } from './cube.ts'

const load = async () => {
  const [{ cube3x3x3 }, { KPattern }, { experimentalSolve3x3x3IgnoringCenters }] =
    await Promise.all([import('cubing/puzzles'), import('cubing/kpuzzle'), import('cubing/search')])
  const puzzle = await cube3x3x3.kpuzzle()
  return async ({ corners, edges }: Pieces) => {
    const data: KPatternData = {
      ...puzzle.defaultPattern().patternData,
      CORNERS: corners,
      EDGES: edges,
    }
    const alg = await experimentalSolve3x3x3IgnoringCenters(new KPattern(puzzle, data))
    return parseMoves(alg.toString())
  }
}

let solver: ReturnType<typeof load> | undefined

/** Solución en 21 movimientos o menos. Corre en el worker que levanta cubing.js. */
export async function solve(pieces: Pieces): Promise<Move[]> {
  solver ??= load()
  return (await solver)(pieces)
}

const IDENTITY: Pieces = {
  corners: { pieces: [0, 1, 2, 3, 4, 5, 6, 7], orientation: Array(8).fill(0) },
  edges: { pieces: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], orientation: Array(12).fill(0) },
}

/** Descarga el solver y arma sus tablas de antemano, mientras se escanea el cubo. */
export const warmUp = () => solve(IDENTITY).then(() => undefined)
