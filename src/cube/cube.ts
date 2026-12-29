import { FACES, type Face, type FaceName, isCenter, pieceFacelets, TURN } from './geometry.ts'

/** Color (0..5) de cada facelet, o -1 si todavía no se conoce. */
export type Facelets = readonly number[]

export const SOLVED: Facelets = Array.from({ length: 54 }, (_, i) => Math.floor(i / 9))
export const BLANK: Facelets = SOLVED.map((color, i) => (isCenter(i) ? color : -1))

export interface Move {
  face: Face
  /** Cuartos de vuelta en sentido horario. */
  turns: 1 | 2 | 3
}

const SUFFIX = { 1: '', 2: '2', 3: '′' } as const
export const moveFace = (m: Move): FaceName => FACES[m.face]
export const formatMove = (m: Move) => moveFace(m) + SUFFIX[m.turns]
export const invertMove = (m: Move): Move => ({
  face: m.face,
  turns: (4 - m.turns) as Move['turns'],
})

/** Los giros que deshacen `moves`: al revés y cada uno invertido. */
export const invertMoves = (moves: readonly Move[]) => moves.toReversed().map(invertMove)

export function parseMoves(text: string): Move[] {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      const match = /^([URFDLB])(2?)(['′]?)$/.exec(token)
      if (!match) throw new Error(`Movimiento desconocido: ${token}`)
      const face = FACES.indexOf(match[1] as FaceName) as Face
      return { face, turns: match[2] ? 2 : match[3] ? 3 : 1 }
    })
}

export function applyMove(state: Facelets, move: Move): Facelets {
  let next = state
  for (let t = 0; t < move.turns; t++) next = TURN[move.face].map((from) => next[from])
  return next
}

export const applyMoves = (state: Facelets, moves: readonly Move[]) =>
  moves.reduce(applyMove, state)

/**
 * Orden y orientación iguales a los del 3x3x3 de cubing.js, así el estado pasa al solver sin
 * traducción. La primera letra es la cara de referencia; en las esquinas el resto va en
 * sentido horario.
 */
export const CORNER_NAMES = ['URF', 'UBR', 'ULB', 'UFL', 'DFR', 'DLF', 'DBL', 'DRB'] as const
export const EDGE_NAMES = [
  'UF',
  'UR',
  'UB',
  'UL',
  'DF',
  'DR',
  'DB',
  'DL',
  'FR',
  'FL',
  'BR',
  'BL',
] as const

export const CORNERS = CORNER_NAMES.map(pieceFacelets)
export const EDGES = EDGE_NAMES.map(pieceFacelets)
const colorsOf = (facelets: number[]) => facelets.map((f) => SOLVED[f])
export const CORNER_COLORS = CORNERS.map(colorsOf)
export const EDGE_COLORS = EDGES.map(colorsOf)

export interface Orbit {
  /** pieces[posición] = pieza que la ocupa. */
  pieces: number[]
  /** orientation[posición] = en qué facelet quedó el color de referencia de la pieza. */
  orientation: number[]
}
export interface Pieces {
  corners: Orbit
  edges: Orbit
}

export function toFacelets({ corners, edges }: Pieces): Facelets {
  const out = [...BLANK]
  const place = (slots: number[][], colors: number[][], { pieces, orientation }: Orbit) =>
    slots.forEach((slot, p) => {
      colors[pieces[p]].forEach((color, k) => {
        out[slot[(k + orientation[p]) % slot.length]] = color
      })
    })
  place(CORNERS, CORNER_COLORS, corners)
  place(EDGES, EDGE_COLORS, edges)
  return out
}

/**
 * El cubo que queda si a uno armado se le hacen los giros que llevaron a `first` y después los
 * que llevaron a `then`. Es la composición de cubing.js: la posición `i` recibe la pieza que
 * `first` tenía donde `then` toma la suya, con las dos torsiones sumadas.
 */
export function compose(first: Pieces, then: Pieces): Pieces {
  const orbit = (a: Orbit, b: Orbit, twists: number): Orbit => ({
    pieces: b.pieces.map((from) => a.pieces[from]),
    orientation: b.pieces.map((from, i) => (a.orientation[from] + b.orientation[i]) % twists),
  })
  return {
    corners: orbit(first.corners, then.corners, 3),
    edges: orbit(first.edges, then.edges, 2),
  }
}

/** Paridad de una permutación: 0 par, 1 impar. */
export function parity(permutation: readonly number[]): 0 | 1 {
  let odd = 0
  for (let i = 0; i < permutation.length; i++)
    for (let j = 0; j < i; j++) odd ^= permutation[j] > permutation[i] ? 1 : 0
  return odd as 0 | 1
}

export type Problem =
  | { kind: 'incomplete'; missing: number }
  | { kind: 'count'; color: Face; found: number }
  /** Piezas con una combinación de colores que no existe, o repetidas. */
  | { kind: 'pieces'; facelets: number[] }
  | { kind: 'twisted-corner' }
  | { kind: 'flipped-edge' }
  | { kind: 'parity' }

export type Reading = { ok: true; pieces: Pieces } | { ok: false; problems: Problem[] }

/** Interpreta los colores como piezas y verifica que el cubo se pueda armar girando capas. */
export function readPieces(state: Facelets): Reading {
  const missing = state.filter((c) => c < 0).length
  if (missing) return { ok: false, problems: [{ kind: 'incomplete', missing }] }

  const counts = FACES.map((_, color) => state.filter((c) => c === color).length)
  const uneven = counts.flatMap((found, color): Problem[] =>
    found === 9 ? [] : [{ kind: 'count', color: color as Face, found }],
  )
  if (uneven.length) return { ok: false, problems: uneven }

  const bad: number[] = []
  const read = (slots: number[][], colors: number[][]): Orbit => {
    const pieces: number[] = []
    const orientation: number[] = []
    for (const slot of slots) {
      const seen = slot.map((f) => state[f])
      let piece = -1
      let turn = 0
      for (; turn < slot.length && piece < 0; turn++)
        piece = colors.findIndex((c) => c.every((x, k) => x === seen[(k + turn) % slot.length]))
      if (piece < 0) bad.push(...slot)
      else if (pieces.includes(piece)) bad.push(...slot, ...slots[pieces.indexOf(piece)])
      pieces.push(piece)
      orientation.push(turn - 1)
    }
    return { pieces, orientation }
  }
  const corners = read(CORNERS, CORNER_COLORS)
  const edges = read(EDGES, EDGE_COLORS)
  if (bad.length) return { ok: false, problems: [{ kind: 'pieces', facelets: [...new Set(bad)] }] }

  const problems: Problem[] = []
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
  if (sum(corners.orientation) % 3) problems.push({ kind: 'twisted-corner' })
  if (sum(edges.orientation) % 2) problems.push({ kind: 'flipped-edge' })
  if (parity(corners.pieces) !== parity(edges.pieces)) problems.push({ kind: 'parity' })
  return problems.length ? { ok: false, problems } : { ok: true, pieces: { corners, edges } }
}
