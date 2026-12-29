import { describe, expect, it } from 'vitest'
import { applyMoves, SOLVED } from '../src/cube/cube.ts'
import { assign } from '../src/vision/assignment.ts'
import { decode } from '../src/vision/decode.ts'
import { Detector, findLattice, sampleCells } from '../src/vision/detect.ts'
import { FaceTracker, sameFace } from '../src/vision/tracker.ts'
import { look, pose, scan } from './camera.ts'
import { rng, scramble } from './helpers.ts'
import { finger, PASTEL, renderFace } from './render.ts'

describe('asignación', () => {
  it('coincide con la fuerza bruta', () => {
    const random = rng(5)
    const brute = (cost: number[], n: number, row = 0, used = 0): number => {
      if (row === n) return 0
      let best = Number.POSITIVE_INFINITY
      for (let c = 0; c < n; c++)
        if (!(used & (1 << c)))
          best = Math.min(best, cost[row * n + c] + brute(cost, n, row + 1, used | (1 << c)))
      return best
    }
    for (let i = 0; i < 100; i++) {
      const cost = Array.from({ length: 36 }, random)
      expect(assign(6, cost, new Int32Array(6))).toBeCloseTo(brute(cost, 6), 10)
    }
  })
})

describe('detector', () => {
  it('ubica el centro de la cara con error menor a un cuarto de sticker', () => {
    const random = rng(6)
    for (let i = 0; i < 40; i++) {
      const shot = pose(random)
      const state = applyMoves(SOLVED, scramble(random))
      const found = new Detector().detect(renderFace(state.slice(0, 9), shot))
      expect(found, `toma ${i}`).not.toBeNull()
      const { x, y, ux, uy } = found!.lattice
      const miss = Math.hypot(x - shot.x * shot.width, y - shot.y * shot.height)
      expect(miss / Math.hypot(ux, uy)).toBeLessThan(0.25)
    }
  })

  it('no inventa una cara donde no hay nada', () => {
    const random = rng(7)
    const empty = renderFace(SOLVED.slice(0, 9), { ...pose(random), x: 9 })
    expect(new Detector().detect(empty)).toBeNull()
  })

  it('sigue una cara con dedos encima si sabe dónde estaba', () => {
    const random = rng(12)
    let found = 0
    let alone = 0
    let total = 0
    for (let i = 0; i < 12; i++) {
      const face = applyMoves(SOLVED, scramble(random)).slice(18, 27)
      const shot = pose(random, 0.3)
      const detector = new Detector()
      const near = detector.detect(renderFace(face, shot))!.lattice
      for (let k = 0; k < 3; k++) {
        // Un instante después: el cubo se corrió un poco y lo agarran dos dedos.
        const moved = { ...shot, roll: shot.roll + 0.05 * k, x: shot.x + 0.01 * k }
        const image = renderFace(face, { ...moved, fingers: [finger(random), finger(random)] })
        total++
        if (new Detector().detect(image)) alone++
        const seen = detector.detect(image, near)
        if (!seen) continue
        found++
        const { x, y, ux, uy } = seen.lattice
        const miss = Math.hypot(x - moved.x * moved.width, y - moved.y * moved.height)
        expect(miss / Math.hypot(ux, uy), `toma ${i}.${k}`).toBeLessThan(0.25)
      }
    }
    expect(found / total).toBeGreaterThan(0.9)
    // Sin la posición previa, en general no alcanza.
    expect(alone / total).toBeLessThan(0.5)
  })

  it('con la posición previa no inventa una cara que se fue', () => {
    const random = rng(13)
    const shot = pose(random)
    const detector = new Detector()
    const near = detector.detect(renderFace(SOLVED.slice(0, 9), shot))!.lattice
    expect(detector.detect(renderFace(SOLVED.slice(0, 9), { ...shot, x: 9 }), near)).toBeNull()
  })

  it('descarta grillas más grandes que 3x3, como un teclado', () => {
    const keys = Array.from({ length: 40 }, (_, i) => ({
      area: 256,
      x: 40 + (i % 8) * 20,
      y: 40 + Math.floor(i / 8) * 20,
      ixx: 12 / 256,
      ixy: 0,
      iyy: 12 / 256,
    }))
    expect(findLattice(keys)).toBeNull()
    expect(findLattice(keys.filter((k) => k.x < 100 && k.y < 100))?.support).toBe(9)
  })
})

describe('decodificador', () => {
  it('reconstruye el cubo con las caras en cualquier orden y rotación', () => {
    const random = rng(8)
    for (let i = 0; i < 12; i++) {
      const state = applyMoves(SOLVED, scramble(random))
      const { facelets, alternative } = decode(scan(state, random))
      expect([facelets.join(), alternative?.join()]).toContain(state.join())
    }
  })

  it('reconoce el cubo armado sin declararlo ambiguo', () => {
    const { facelets, alternative, doubtful } = decode(scan(SOLVED, rng(9)))
    expect(facelets).toEqual(SOLVED)
    expect(alternative).toBeNull()
    expect(doubtful).toEqual([])
  })

  it('corrige un sticker mal leído usando las piezas', () => {
    const random = rng(10)
    const state = applyMoves(SOLVED, scramble(random))
    const readings = scan(state, random)
    readings[2][0] = readings[4][4]
    expect(decode(readings).facelets).toEqual(state)
  })

  it('lee un cubo de colores claros', () => {
    const random = rng(14)
    for (let i = 0; i < 6; i++) {
      const state = applyMoves(SOLVED, scramble(random))
      const { facelets, alternative } = decode(scan(state, random, PASTEL))
      expect([facelets.join(), alternative?.join()]).toContain(state.join())
    }
  })

  it('no depende de que los centros se parezcan a los de fábrica', () => {
    // El rojo tira a naranja y el naranja a rosa: contra los de fábrica quedan cruzados.
    const crossed = ['#ffffff', '#ff5a1f', '#4be04b', '#f7f73b', '#ff7fa5', '#3ba0ff']
    const random = rng(15)
    for (let i = 0; i < 6; i++) {
      const state = applyMoves(SOLVED, scramble(random))
      const { facelets, alternative } = decode(scan(state, random, crossed))
      expect([facelets.join(), alternative?.join()]).toContain(state.join())
    }
  })
})

describe('tracker', () => {
  const random = rng(11)
  const state = applyMoves(SOLVED, scramble(random))
  const shot = pose(random, 0.2)
  const see = (face: number, dx = 0) => {
    const image = renderFace(state.slice(face * 9, face * 9 + 9), { ...shot, x: shot.x + dx })
    const { lattice } = new Detector().detect(image)!
    return { lattice, reading: sampleCells(image, lattice).map((s) => s.lab) }
  }

  it('captura una cara quieta una sola vez', () => {
    const tracker = new FaceTracker()
    let result = tracker.push(see(0), [])
    for (let i = 0; i < 20 && result.state === 'holding'; i++) result = tracker.push(see(0), [])
    if (result.state !== 'captured') throw new Error('debería haberla capturado')
    expect(tracker.push(see(0), [result.reading]).state).toBe('known')
    expect(tracker.push(see(1), [result.reading]).state).toBe('holding')
  })

  it('no captura mientras el cubo se mueve', () => {
    const tracker = new FaceTracker()
    for (let i = 0; i < 20; i++)
      expect(tracker.push(see(0, i % 2 ? 0.05 : -0.05), []).state).toBe('holding')
  })

  it('reconoce una cara ya leída aunque la cámara cambie la exposición', () => {
    const random = rng(16)
    let again = 0
    let total = 0
    for (let i = 0; i < 10; i++) {
      const cube = applyMoves(SOLVED, scramble(random))
      const base = pose(random, 0.2)
      const read = (face: number, gain: readonly number[]) => {
        const [r, g, b] = base.light.map((light, c) => light * gain[c])
        const image = renderFace(cube.slice(face * 9, face * 9 + 9), {
          ...base,
          stickers: PASTEL,
          light: [r, g, b],
        })
        return look(image)!.reading
      }
      const faces = [0, 1, 2]
      const before = faces.map((face) => read(face, [1, 1, 1]))
      const after = faces.map((face) => read(face, [0.8, 0.78, 0.84]))
      for (const a of faces) {
        for (const b of faces) {
          if (a !== b) expect(sameFace(before[a], after[b]), `cubo ${i}, ${a} y ${b}`).toBe(false)
        }
        total++
        if (sameFace(before[a], after[a])) again++
      }
    }
    expect(again / total).toBeGreaterThan(0.85)
  })
})
