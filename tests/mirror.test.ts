import { describe, expect, it } from 'vitest'
import { applyMove, applyMoves, BLANK, type Facelets, type Move, SOLVED } from '../src/cube/cube.ts'
import { describeProblem } from '../src/cube/describe.ts'
import {
  blockAt,
  byHeight,
  flip,
  NOMINAL_SHAPE,
  type Shape,
  SLOTS,
  START,
  TURNS,
  tilesAt,
  tilesOf,
} from '../src/cube/mirror.ts'
import { axesOf, POSES, type Pose } from '../src/cube/pose.ts'
import { Follower, MOVES, type Step } from '../src/live/follow.ts'
import { mirrorOptics } from '../src/live/optics.ts'
import { BlockDetector, type Spans } from '../src/vision/blocks.ts'
import { decodeMirror, posesOf, SEEN_SHAPE } from '../src/vision/decode-mirror.ts'
import type { Lattice } from '../src/vision/detect.ts'
import { BlocksTracker } from '../src/vision/tracker.ts'
import { pose as anyShot } from './camera.ts'
import { rng, scramble } from './helpers.ts'
import { finger, type Shot } from './render.ts'
import { type Finish, NAVY, renderMirror, SILVER } from './render-mirror.ts'

/** Dibujar un cubo entero en perspectiva lleva unos 30 ms por foto. */
const SLOW = 30_000

/** Alguien mostrando una cara más o menos de frente y más o menos derecha. */
const frontal = (random: () => number, tilt = 0.12): Shot => ({
  ...anyShot(random, tilt),
  roll: (random() - 0.5) * 0.5,
  size: 0.45 + random() * 0.1,
})

const snap = (
  state: Facelets,
  shape: Shape,
  pose: Pose,
  shot: Shot,
  finish: Finish = SILVER,
  near?: Lattice,
) => new BlockDetector().detect(renderMirror(state, shape, axesOf(pose), shot, { finish }), near)

describe('forma del Mirror', () => {
  const volumes = (state: Facelets) =>
    SLOTS.map((_, slot) => blockAt(state, NOMINAL_SHAPE, slot).size.reduce((a, b) => a * b))
      .sort((a, b) => a - b)
      .map((v) => v.toFixed(6))

  it('girar capas cambia las piezas de lugar, no de tamaño', () => {
    const random = rng(41)
    for (let i = 0; i < 20; i++)
      expect(volumes(applyMoves(SOLVED, scramble(random)))).toEqual(volumes(SOLVED))
    // Las 26 son distintas: por eso alcanza con el tamaño para saber cuál es cada una.
    expect(new Set(volumes(SOLVED)).size).toBe(26)
  })

  it('armado es un cubo', () => {
    for (const pose of POSES) {
      const tiles = tilesAt(SOLVED, NOMINAL_SHAPE, pose)
      expect(tiles[0].width + tiles[1].width + tiles[2].width).toBeCloseTo(3)
      expect(tiles[0].height + tiles[3].height + tiles[6].height).toBeCloseTo(3)
    }
  })

  it('ordena los lados por altura y sin leer los supone parejos', () => {
    // Abajo es el más hundido y arriba el más salido; derecha e izquierda dependen del cubo.
    expect(byHeight(NOMINAL_SHAPE)).toEqual([3, 5, 4, 1, 2, 0])
    expect(byHeight(flip(NOMINAL_SHAPE))).toEqual([3, 5, 1, 4, 2, 0])
    for (const { width, height } of tilesOf(BLANK, NOMINAL_SHAPE))
      expect([width, height]).toEqual([1, 1])
  })

  it('los problemas se cuentan por altura', () => {
    const problem = { kind: 'count', color: 0, found: 10 } as const
    expect(describeProblem(problem)).toBe('Hay 10 blancos y tienen que ser 9.')
    expect(describeProblem(problem, 'mirror', NOMINAL_SHAPE)).toBe(
      'Hay 10 casillas con altura 6 y tienen que ser 9.',
    )
  })
})

describe('detector de piezas', () => {
  it(
    've las nueve y las mide con un error chico',
    () => {
      const random = rng(42)
      const errors: number[] = []
      for (let i = 0; i < 24; i++) {
        const state = applyMoves(SOLVED, scramble(random))
        const pose = POSES[Math.floor(random() * 24)]
        const view = snap(state, NOMINAL_SHAPE, pose, frontal(random), i % 2 ? NAVY : SILVER)
        expect(view?.support, `toma ${i}`).toBe(9)
        tilesAt(state, NOMINAL_SHAPE, pose).forEach(({ width, height }, j) => {
          if (j % 3 !== 1) errors.push(Math.abs(view!.spans[j][0] - 1 - (width - 1) / 0.82))
          if (j < 3 || j > 5) errors.push(Math.abs(view!.spans[j][1] - 1 - (height - 1) / 0.82))
        })
      }
      errors.sort((a, b) => a - b)
      // Las dos capas más parecidas se llevan 0,2.
      expect(errors[errors.length >> 1]).toBeLessThan(0.04)
      expect(errors[Math.floor(errors.length * 0.9)]).toBeLessThan(0.1)
    },
    SLOW,
  )

  it('no inventa un cubo donde no hay nada', () => {
    const random = rng(43)
    expect(snap(SOLVED, NOMINAL_SHAPE, POSES[8], { ...frontal(random), x: 9 })).toBeNull()
  })
})

/** Las seis caras vistas en esas poses. */
const scan = (state: Facelets, shape: Shape, poses: readonly Pose[], random: () => number) =>
  poses.map((pose): Spans => {
    for (let i = 0; i < 5; i++) {
      const view = snap(state, shape, pose, frontal(random))
      if (view?.support === 9) return view.spans
    }
    throw new Error('No se vio la cara entera')
  })

describe('lectura de un Mirror', () => {
  const shapes: Shape[] = [NOMINAL_SHAPE, flip(NOMINAL_SHAPE), [0.6, 0.2, 0.33], [0.5, -0.14, 0.3]]

  it(
    'lee cubos de cualquier marca, se los dé vuelta para donde se los dé vuelta',
    () => {
      const random = rng(44)
      for (let i = 0; i < 12; i++) {
        const shape = shapes[i % 4]
        const state = applyMoves(SOLVED, scramble(random))
        const poses = posesOf(START, i % 3 === 0, i % 2 === 0)
        const found = decodeMirror(scan(state, shape, poses, random))
        expect(found.facelets, `cubo ${i}`).toEqual(state)
        expect(found.misheld).toBe(false)
        found.shape.forEach((v, axis) => {
          expect(Math.abs(v - shape[axis])).toBeLessThan(0.1)
        })
      }
    },
    SLOW,
  )

  it(
    'acomoda la lectura si se empezó por el tercer centro más salido',
    () => {
      const random = rng(45)
      for (const [shape, start] of [
        [NOMINAL_SHAPE, TURNS.left(START)],
        [flip(NOMINAL_SHAPE), TURNS.right(START)],
      ] as const) {
        const state = applyMoves(SOLVED, scramble(random))
        const found = decodeMirror(scan(state, shape, posesOf(start), random))
        expect(found.misheld).toBe(true)
        expect(found.facelets).toEqual(state)
      }
    },
    SLOW,
  )

  it('un cubo armado se lee armado', () => {
    const found = decodeMirror(scan(SOLVED, NOMINAL_SHAPE, posesOf(), rng(46)))
    expect(found.facelets).toEqual(SOLVED)
    expect(found.doubtful).toEqual([])
  })
})

describe('captura de las caras', () => {
  const random = rng(47)
  const state = applyMoves(SOLVED, scramble(random))
  const poses = posesOf()
  const see = (pose: Pose, shot = frontal(random)) => snap(state, NOMINAL_SHAPE, pose, shot)

  it('captura una cara quieta una sola vez y espera a la siguiente', () => {
    const tracker = new BlocksTracker()
    const known: Spans[] = []
    const show = (pose: Pose, frames = 12) => {
      const view = see(pose)
      for (let i = 0; i < frames; i++) {
        const step = tracker.push(view, known)
        if (step.state === 'captured') known.push(step.reading)
      }
    }
    show(poses[0], 40)
    expect(known).toHaveLength(1)
    // La misma, movida un poco y girada en la imagen, sigue siendo la misma.
    show(poses[0], 20)
    show({ ...poses[0], rotation: 1 }, 20)
    expect(known).toHaveLength(1)
    show(poses[1])
    expect(known).toHaveLength(2)
  })

  it('no captura una cara que se ve en parte', () => {
    const tracker = new BlocksTracker()
    const view = see(poses[2])!
    const covered = { ...view, support: 8 }
    for (let i = 0; i < 30; i++) expect(tracker.push(covered, []).state).toBe('partial')
  })
})

describe('guía en vivo de un Mirror', () => {
  /** Mira unos cuadros con pulso humano y devuelve los pasos del seguidor. */
  function watch(
    follower: Follower<Spans>,
    cube: Facelets,
    pose: Pose,
    now: Facelets,
    expected: Move | undefined,
    shot: Shot,
    random: () => number,
    frames = 5,
  ) {
    const steps: Step[] = []
    let near: Lattice | undefined
    for (let i = 0; i < frames; i++) {
      const view = snap(
        cube,
        NOMINAL_SHAPE,
        pose,
        { ...shot, yaw: shot.yaw + (random() - 0.5) * 0.05, x: shot.x + (random() - 0.5) * 0.01 },
        SILVER,
        near,
      )
      near = view?.lattice
      steps.push(
        follower.push(view && { lattice: view.lattice, reading: view.spans }, now, expected),
      )
    }
    return steps
  }

  it(
    'confirma el giro que toca, reconoce uno equivocado y no inventa ninguno',
    () => {
      const random = rng(48)
      for (let i = 0; i < 12; i++) {
        const state = applyMoves(SOLVED, scramble(random))
        const pose = POSES[Math.floor(random() * 24)]
        // Un giro de una capa que se ve de costado: la de frente no se distingue de girar el cubo.
        const visible = MOVES.filter((m) => m.face % 3 !== pose.face % 3)
        const pick = () => visible[Math.floor(random() * visible.length)]
        const expected = pick()
        const done = i % 3 ? expected : pick()
        const follower = new Follower(mirrorOptics(SEEN_SHAPE))
        const shot = frontal(random)
        const before = watch(follower, state, pose, state, expected, shot, random)
        expect(before.every((s) => !s.moved)).toBe(true)
        expect(before.at(-1)!.sight?.pose.face).toBe(pose.face)
        const after = watch(
          follower,
          applyMove(state, done),
          pose,
          state,
          expected,
          shot,
          random,
          6,
        )
        expect(
          after.flatMap((s) => s.moved ?? []),
          `giro ${i}`,
        ).toEqual([done])
      }
    },
    SLOW,
  )

  it(
    'con dedos sobre la cara puede no ver un giro, pero no inventa ni confunde',
    () => {
      const random = rng(50)
      let confirmed = 0
      for (let i = 0; i < 12; i++) {
        const state = applyMoves(SOLVED, scramble(random))
        const pose = POSES[Math.floor(random() * 24)]
        const visible = MOVES.filter((m) => m.face % 3 !== pose.face % 3)
        const move = visible[Math.floor(random() * visible.length)]
        const follower = new Follower(mirrorOptics(SEEN_SHAPE))
        const shot = frontal(random)
        watch(follower, state, pose, state, move, shot, random, 3)
        const held = { ...shot, fingers: [finger(random)] }
        const still = watch(follower, state, pose, state, move, held, random)
        expect(still.flatMap((s) => s.moved ?? [])).toEqual([])
        const moved = { ...shot, fingers: [finger(random)] }
        const after = watch(follower, applyMove(state, move), pose, state, move, moved, random, 6)
        for (const { moved } of after) {
          if (!moved) continue
          expect(moved, `giro ${i}`).toEqual(move)
          confirmed++
        }
      }
      expect(confirmed).toBeGreaterThanOrEqual(10)
    },
    SLOW,
  )

  it('avisa cuando el giro que toca es el de la cara que mira a la cámara', () => {
    const random = rng(49)
    const state = applyMoves(SOLVED, scramble(random))
    const pose: Pose = { face: 2, rotation: 0 }
    const move: Move = { face: 2, turns: 1 }
    const follower = new Follower(mirrorOptics(SEEN_SHAPE))
    const steps = watch(follower, state, pose, state, move, frontal(random), random)
    expect(steps.at(-1)!.status).toBe('facing')
    expect(steps.every((s) => !s.moved)).toBe(true)
  })
})
