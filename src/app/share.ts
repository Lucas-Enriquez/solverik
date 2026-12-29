/**
 * La mezcla viaja en el link, en notación común: `?mezcla=R+U'+F2…`. Si no es para un 3x3 común
 * dice además para cuál: `&cubo=mirror`.
 */
import { formatMove, type Move, parseMoves } from '../cube/cube.ts'
import { isPuzzle, type PuzzleId } from '../cube/puzzles.ts'

const PARAM = 'mezcla'
const PUZZLE = 'cubo'

/** La notación con apóstrofo común, la que se escribe con cualquier teclado. */
export const notation = (moves: readonly Move[]) =>
  moves.map((m) => formatMove(m).replace('′', "'")).join(' ')

/** La mezcla del link con que se abrió la página, si trae una válida. */
export function mixInUrl(): Move[] | null {
  const text = new URLSearchParams(location.search).get(PARAM)
  if (!text) return null
  try {
    const moves = parseMoves(text)
    return moves.length ? moves : null
  } catch {
    return null
  }
}

/** Para qué cubo es el link. */
export function puzzleInUrl(): PuzzleId {
  const id = new URLSearchParams(location.search).get(PUZZLE)
  return isPuzzle(id) ? id : 'classic'
}

export function mixUrl(moves: readonly Move[], puzzle: PuzzleId): string {
  const url = new URL(location.pathname, location.origin)
  url.searchParams.set(PARAM, notation(moves))
  if (puzzle !== 'classic') url.searchParams.set(PUZZLE, puzzle)
  return url.href
}

/** Deja la mezcla en la barra de direcciones, o la saca: recargar no la pierde. */
export function showMixInUrl(moves: readonly Move[] | null, puzzle: PuzzleId) {
  history.replaceState(null, '', moves ? mixUrl(moves, puzzle) : location.pathname)
}

/** Comparte el link con lo que ofrezca el sistema; si no hay nada, lo copia. */
export async function shareMix(
  moves: readonly Move[],
  puzzle: PuzzleId,
): Promise<'shared' | 'copied' | 'failed'> {
  const url = mixUrl(moves, puzzle)
  const text = `Mezclá tu cubo igual que el mío: ${notation(moves)}`
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Mezcla para competir', text, url })
      return 'shared'
    } catch (error) {
      // Cerrar el menú sin elegir nada no es un error.
      if (error instanceof DOMException && error.name === 'AbortError') return 'failed'
    }
  }
  try {
    await navigator.clipboard.writeText(`${text}\n${url}`)
    return 'copied'
  } catch {
    return 'failed'
  }
}
