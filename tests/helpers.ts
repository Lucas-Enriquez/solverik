import type { Move } from '../src/cube/cube.ts'
import type { Face } from '../src/cube/geometry.ts'

/** PRNG determinista (mulberry32), para que los fallos se puedan reproducir. */
export function rng(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function scramble(random: () => number, length = 25): Move[] {
  const moves: Move[] = []
  while (moves.length < length) {
    const face = Math.floor(random() * 6) as Face
    if (moves.at(-1)?.face === face) continue
    moves.push({ face, turns: (1 + Math.floor(random() * 3)) as Move['turns'] })
  }
  return moves
}
