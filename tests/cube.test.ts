import { cube3x3x3 } from 'cubing/puzzles'
import { describe, expect, it } from 'vitest'
import {
  applyMoves,
  BLANK,
  CORNERS,
  compose,
  EDGES,
  type Facelets,
  invertMove,
  invertMoves,
  parseMoves,
  readPieces,
  SOLVED,
  toFacelets,
} from '../src/cube/cube.ts'
import { describeMove } from '../src/cube/describe.ts'
import { TURN } from '../src/cube/geometry.ts'
import { mixFrom, randomPieces, randomScramble } from '../src/cube/scramble.ts'
import { solve } from '../src/cube/solve.ts'
import { rng, scramble } from './helpers.ts'

const swap = (state: readonly number[], a: number, b: number) => {
  const next = [...state]
  ;[next[a], next[b]] = [next[b], next[a]]
  return next
}

describe('modelo', () => {
  it('respeta los órdenes conocidos de algunas secuencias', () => {
    const order = (text: string) => {
      let state = applyMoves(SOLVED, parseMoves(text))
      let n = 1
      for (; state.join() !== SOLVED.join(); n++) state = applyMoves(state, parseMoves(text))
      return n
    }
    for (const face of 'URFDLB') expect(order(face)).toBe(4)
    expect(order("R U R' U'")).toBe(6)
    expect(order('R U')).toBe(105)
    expect(order("R U2 D' B D'")).toBe(1260)
  })

  it('coincide pieza por pieza con cubing.js', async () => {
    const puzzle = await cube3x3x3.kpuzzle()
    const random = rng(1)
    for (let i = 0; i < 50; i++) {
      const moves = scramble(random)
      const text = moves.map((m) => 'URFDLB'[m.face] + ['', '', '2', "'"][m.turns]).join(' ')
      const { CORNERS: corners, EDGES: edges } = puzzle.defaultPattern().applyAlg(text).patternData
      const reading = readPieces(applyMoves(SOLVED, moves))
      if (!reading.ok) throw new Error('debería ser legal')
      expect(reading.pieces.corners).toEqual({
        pieces: corners.pieces,
        orientation: corners.orientation,
      })
      expect(reading.pieces.edges).toEqual({ pieces: edges.pieces, orientation: edges.orientation })
      expect(toFacelets(reading.pieces)).toEqual(applyMoves(SOLVED, moves))
    }
  })

  it('deshacer una mezcla vuelve al cubo armado', () => {
    const moves = scramble(rng(2))
    const undo = moves.map(invertMove).reverse()
    expect(applyMoves(applyMoves(SOLVED, moves), undo)).toEqual(SOLVED)
  })
})

describe('diagnóstico de cubos imposibles', () => {
  const kinds = (state: readonly number[]) => {
    const reading = readPieces(state)
    return reading.ok ? [] : reading.problems.map((p) => p.kind)
  }
  it('distingue cada caso', () => {
    expect(kinds(SOLVED)).toEqual([])
    expect(kinds(BLANK)).toEqual(['incomplete'])
    expect(kinds(SOLVED.with(0, 1))).toEqual(['count', 'count'])
    expect(kinds(swap(SOLVED, 0, 40))).toEqual(['pieces'])
    expect(kinds(swap(SOLVED, EDGES[0][0], EDGES[0][1]))).toEqual(['flipped-edge'])
    const [a, b, c] = CORNERS[0]
    expect(kinds(swap(swap(SOLVED, a, b), b, c))).toEqual(['twisted-corner'])
    expect(kinds(swap(SOLVED, EDGES[0][1], EDGES[1][1]))).toEqual(['parity'])
  })
})

describe('indicaciones en palabras', () => {
  it('coinciden con hacia dónde va cada sticker del frente', () => {
    const [U, R, F, D, L, B] = [0, 1, 2, 3, 4, 5] as const
    /** Cara a la que pasan, con un cuarto horario de `face`, los stickers de `from`. */
    const goes = (face: number, from: number) =>
      Math.floor(TURN[face].findIndex((f, i) => f !== i && Math.floor(f / 9) === from) / 9)
    const words = { [U]: 'arriba', [D]: 'abajo', [L]: 'la izquierda', [R]: 'la derecha' }
    for (const face of [U, R, D, L])
      expect(describeMove({ face, turns: 1 }).how).toBe(
        `hacia ${words[goes(face, F) as keyof typeof words]}`,
      )
    // Horario visto desde adelante es que lo de arriba vaya a la derecha.
    expect(goes(F, U)).toBe(R)
    expect(describeMove({ face: F, turns: 1 }).how).toBe('como el reloj')
    expect(goes(B, U)).toBe(L)
    expect(describeMove({ face: B, turns: 1 }).how).toMatch(/^al revés del reloj/)
  })
})

describe('solver', () => {
  it('resuelve 60 cubos al azar en 21 movimientos o menos', async () => {
    const random = rng(3)
    for (let i = 0; i < 60; i++) {
      const state = applyMoves(SOLVED, scramble(random))
      const reading = readPieces(state)
      if (!reading.ok) throw new Error('debería ser legal')
      const solution = await solve(reading.pieces)
      expect(solution.length).toBeLessThanOrEqual(21)
      expect(applyMoves(state, solution)).toEqual(SOLVED)
    }
  })
  it('no propone movimientos para un cubo ya armado', async () => {
    const reading = readPieces(SOLVED)
    if (!reading.ok) throw new Error('debería ser legal')
    expect(await solve(reading.pieces)).toEqual([])
  })
})

const pieces = (state: Facelets) => {
  const reading = readPieces(state)
  if (!reading.ok) throw new Error('debería ser legal')
  return reading.pieces
}

describe('mezclas para competir', () => {
  it('componer dos estados es hacer un camino y después el otro', () => {
    const random = rng(21)
    for (let i = 0; i < 30; i++) {
      const first = scramble(random, 12)
      const then = scramble(random, 12)
      const both = compose(pieces(applyMoves(SOLVED, first)), pieces(applyMoves(SOLVED, then)))
      expect(toFacelets(both)).toEqual(applyMoves(SOLVED, [...first, ...then]))
    }
  })

  it('elige estados armables y parejos', () => {
    const random = rng(22)
    const where = Array.from({ length: 8 }, () => 0)
    let flipped = 0
    const N = 4000
    for (let i = 0; i < N; i++) {
      const state = randomPieces(random)
      expect(readPieces(toFacelets(state)).ok).toBe(true)
      where[state.corners.pieces.indexOf(0)]++
      flipped += state.edges.orientation[5]
    }
    // Cada esquina puede terminar en cualquier lugar, y cada arista dada vuelta o no, por igual.
    for (const count of where) expect(Math.abs(count / N - 1 / 8)).toBeLessThan(0.02)
    expect(Math.abs(flipped / N - 1 / 2)).toBeLessThan(0.03)
  })

  it('la mezcla lleva un cubo armado al estado elegido', async () => {
    for (let i = 0; i < 8; i++) {
      const state = randomPieces(rng(30 + i))
      const mix = await randomScramble(rng(30 + i))
      expect(applyMoves(SOLVED, mix)).toEqual(toFacelets(state))
      expect(mix.length).toBeLessThanOrEqual(21)
      expect(mix.length).toBeGreaterThan(1)
    }
  })

  it('deja cualquier cubo igual a la mezcla, sin armarlo antes', async () => {
    const random = rng(23)
    for (let i = 0; i < 12; i++) {
      const mix = await randomScramble(random)
      const target = applyMoves(SOLVED, mix)
      const current = applyMoves(SOLVED, scramble(random))
      const moves = await mixFrom(pieces(current), mix)
      expect(applyMoves(current, moves)).toEqual(target)
      expect(moves.length).toBeLessThanOrEqual(21)
    }
    // Si ya estaba igual, no hay nada que hacer.
    const mix = await randomScramble(random)
    expect(await mixFrom(pieces(applyMoves(SOLVED, mix)), mix)).toEqual([])
    expect(invertMoves(invertMoves(mix))).toEqual(mix)
  })
})
