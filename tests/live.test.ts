import { describe, expect, it } from 'vitest'
import { applyMove, applyMoves, type Move, parseMoves, SOLVED } from '../src/cube/cube.ts'
import { FACELETS, FACES, ROTATED, TURN } from '../src/cube/geometry.ts'
import { cellsOf, POSES } from '../src/cube/pose.ts'
import { Follower, MOVES, type Step } from '../src/live/follow.ts'
import { colorOptics } from '../src/live/optics.ts'
import { faceDown, guideFor, moveOnScreen } from '../src/live/view.ts'
import { decode, type FaceReading, NOMINAL } from '../src/vision/decode.ts'
import { look, pose, scan, watcher } from './camera.ts'
import { rng, scramble } from './helpers.ts'
import { type Finger, finger, renderFace, type Shot, SKINS } from './render.ts'

/** Adónde va a parar el color del facelet `from` con este giro. */
function destination(move: Move, from: number) {
  let at = from
  for (let t = 0; t < move.turns; t++) at = TURN[move.face].indexOf(at)
  return at
}

describe('lo que ve la cámara', () => {
  it('cada flecha sigue a los stickers que se mueven', () => {
    for (const pose of POSES) {
      const cells = cellsOf(pose)
      for (const move of MOVES) {
        const guide = guideFor(move, pose)
        if (guide.kind === 'spin') {
          if (guide.behind || move.turns === 2) continue
          // El sticker de la derecha baja si el giro es horario en la imagen.
          const to = cells.indexOf(destination(move, cells[5]))
          expect(to, `${FACES[move.face]}${move.turns}`).toBe(guide.clockwise ? 7 : 1)
          continue
        }
        expect(guide.cells).toHaveLength(3)
        // El del medio de la fila que se mueve sale por el borde hacia donde apunta la flecha.
        const middle = guide.cells[1]
        const { normal } = FACELETS[destination({ ...move, turns: 1 }, cells[middle])]
        const right = FACELETS[cells[5]].cubie.map((c, k) => c - FACELETS[cells[4]].cubie[k])
        const down = FACELETS[cells[7]].cubie.map((c, k) => c - FACELETS[cells[4]].cubie[k])
        const sign = move.turns === 3 ? -1 : 1
        const dot = (a: readonly number[], b: readonly number[]) =>
          a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
        expect([guide.dx, guide.dy]).toEqual([
          sign * dot(normal, right) || 0,
          sign * dot(normal, down) || 0,
        ])
      }
    }
  })

  it('la cara de atrás gira al revés vista desde adelante', () => {
    const front = { face: 2, rotation: 0 } as const
    expect(guideFor({ face: 2, turns: 1 }, front)).toMatchObject({ kind: 'spin', clockwise: true })
    expect(guideFor({ face: 5, turns: 1 }, front)).toMatchObject({
      kind: 'spin',
      behind: true,
      clockwise: false,
    })
  })

  it('cuenta el giro tal como aparece en pantalla', () => {
    const front = { face: 2, rotation: 0 } as const
    for (const move of MOVES) expect(moveOnScreen(move, front, false)).toEqual(move)
    // En espejo, la capa roja queda a la izquierda y gira al revés.
    expect(moveOnScreen({ face: 1, turns: 1 }, front, true)).toEqual({ face: 4, turns: 3 })
    expect(moveOnScreen({ face: 0, turns: 2 }, front, true)).toEqual({ face: 0, turns: 2 })
    // Con el rojo hacia la cámara y el blanco arriba, el verde queda a la izquierda.
    const red = POSES.find((p) => p.face === 1 && cellsOf(p)[1] === 9 + 1)!
    expect(moveOnScreen({ face: 2, turns: 1 }, red, false)).toEqual({ face: 4, turns: 1 })
  })
})

/** Estos tests dibujan y analizan cientos de cuadros. */
const SLOW = 30_000

describe('seguimiento en vivo', () => {
  const random = rng(31)
  const state = applyMoves(SOLVED, scramble(random))
  const { palette } = decode(scan(state, random))

  /** Fotografía la cara `face` de `cube`, girada `rotation` cuartos en la imagen. */
  const shoot = (cube: readonly number[], face: number, rotation: number, shot: Shot) =>
    look(
      renderFace(
        ROTATED[rotation].map((from) => cube[face * 9 + from]),
        shot,
      ),
    )

  /** Muestra `cube` unos cuadros y devuelve los giros que el seguidor informó. */
  function show(
    follower: Follower<FaceReading>,
    cube: readonly number[],
    face: number,
    expected: Move | undefined,
    frames = 8,
    shot = pose(random, 0.3),
    rotation = 0,
  ) {
    const moved: Move[] = []
    let last = follower.push(null, state, expected)
    for (let i = 0; i < frames; i++) {
      last = follower.push(shoot(cube, face, rotation, shot), state, expected)
      if (last.moved) moved.push(last.moved)
    }
    return { moved, last }
  }

  /** Giros que cambian lo que se ve de la cara `face`. */
  const visibleFrom = (face: number) =>
    MOVES.filter((m) => {
      const after = applyMove(state, m)
      return [0, 1, 2, 3, 4, 5, 6, 7, 8].some((i) => after[face * 9 + i] !== state[face * 9 + i])
    })

  it(
    'reconoce qué cara ve y cómo está girada',
    () => {
      for (let i = 0; i < 30; i++) {
        const face = i % 6
        const rotation = Math.floor(random() * 4)
        const follower = new Follower(colorOptics(palette))
        const { last } = show(follower, state, face, undefined, 1, pose(random), rotation)
        expect(last.status, `toma ${i}`).toBe('following')
        expect(cellsOf(last.sight!.pose)).toEqual(ROTATED[rotation].map((from) => face * 9 + from))
      }
    },
    SLOW,
  )

  it(
    'da por hecho el giro indicado una sola vez',
    () => {
      for (let i = 0; i < 24; i++) {
        const face = i % 6
        // Los de la cara que se ve se confirman aparte: hace falta ver otra.
        const options = visibleFrom(face).filter((m) => m.face !== face)
        const move = options[Math.floor(random() * options.length)]
        const follower = new Follower(colorOptics(palette))
        // Mientras gira la capa el cubo se corre un poco en la mano.
        const before = pose(random, 0.3)
        const after = { ...before, roll: before.roll + (random() - 0.5) * 0.3, x: before.x + 0.02 }
        expect(show(follower, state, face, move, 5, before).moved).toEqual([])
        const { moved } = show(follower, applyMove(state, move), face, move, 7, after)
        expect(moved, `${FACES[move.face]}${move.turns} visto desde ${FACES[face]}`).toEqual([move])
      }
    },
    SLOW,
  )

  /** Una cara vecina de `face`, la que ve la cámara al inclinar el cubo. La opuesta está a 3. */
  const neighbor = (face: number) => (face + 1) % 6

  /**
   * La cara `face` de `cube` girando en la imagen como lo hace la capa, cuadro a cuadro, de
   * `from` a `from + angle`. Igual se ve si en vez de la capa gira el cubo entero.
   */
  function spin(
    follower: Follower<FaceReading>,
    cube: readonly number[],
    face: number,
    expected: Move,
    from: Shot,
    angle: number,
  ) {
    const steps: Step[] = []
    for (let k = 1; k <= 8; k++) {
      const seen = shoot(cube, face, 0, { ...from, roll: from.roll + (angle * k) / 8 })
      steps.push(follower.push(seen, state, expected))
    }
    return steps
  }

  it(
    'un giro de la cara que mira a la cámara se confirma al ver otra',
    () => {
      for (let i = 0; i < 18; i++) {
        const move = MOVES[i]
        const face = move.face
        const after = applyMove(state, move)
        const follower = new Follower(colorOptics(palette))
        const before = pose(random, 0.25)
        expect(show(follower, state, face, move, 5, before).last.status).toBe('facing')
        // Un cuarto horario de la capa es un cuarto horario en la imagen. La mitad de las veces la
        // grilla se pierde mientras gira y la cara reaparece ya girada.
        const angle = (move.turns === 3 ? -1 : move.turns) * (Math.PI / 2)
        if (i % 2) {
          const turning = spin(follower, state, face, move, before, angle)
          expect(turning.flatMap((s) => s.moved ?? [])).toEqual([])
        }
        const label = `${FACES[move.face]}${move.turns}`
        const { last, moved } = show(follower, after, face, move, 6, before)
        expect(moved, label).toEqual([])
        expect(last.status, label).toBe('turned')
        // Inclina el cubo: la vecina muestra el giro.
        expect(show(follower, after, neighbor(face), move, 7).moved, label).toEqual([move])
      }
    },
    SLOW,
  )

  it('con el cubo armado supone blanco arriba y lo pide, hasta que algo lo confirme', () => {
    const [right] = parseMoves('R')
    const follower = new Follower(colorOptics(palette))
    const shot = pose(random, 0.2)
    const frames = (cube: readonly number[], n: number) =>
      Array.from({ length: n }, () => follower.push(shoot(cube, 2, 0, shot), SOLVED, right))
    const first = frames(SOLVED, 4).at(-1)!
    expect(first.status).toBe('orient')
    // Verde de frente y blanco arriba: R es la columna de la derecha.
    expect(cellsOf(first.sight!.pose)).toEqual(ROTATED[0].map((from) => 18 + from))
    expect(guideFor(right, first.sight!.pose)).toMatchObject({ kind: 'layer', cells: [2, 5, 8] })
    const turned = frames(applyMove(SOLVED, right), 6)
    expect(turned.flatMap((s) => s.moved ?? [])).toEqual([right])
  })

  it('nota el giro de frente aunque se haga apenas la app pasa a pedirlo', () => {
    const [first, front] = parseMoves('R F')
    const follower = new Follower(colorOptics(palette))
    const shot = pose(random, 0.2)
    const after = applyMove(state, first)
    const frames = (cube: readonly number[], base: readonly number[], expected: Move, n: number) =>
      Array.from({ length: n }, () => follower.push(shoot(cube, 2, 0, shot), base, expected))
    frames(state, state, first, 4)
    expect(frames(after, state, first, 6).flatMap((s) => s.moved ?? [])).toEqual([first])
    // La app pasa a F, pero la persona ya la giró: el primer cuadro del paso nuevo la muestra hecha.
    const turned = applyMove(after, front)
    expect(frames(turned, after, front, 4).at(-1)?.status).toBe('turned')
  })

  it(
    'si se giró el cubo entero en vez de la cara, no cuenta el giro',
    () => {
      for (let i = 0; i < 6; i++) {
        const move = MOVES[i * 3 + (i % 3)]
        const face = move.face
        const follower = new Follower(colorOptics(palette))
        const before = pose(random, 0.25)
        show(follower, state, face, move, 5, before)
        const angle = (move.turns === 3 ? -1 : move.turns) * (Math.PI / 2)
        if (i % 2) {
          const rolled = spin(follower, state, face, move, before, angle)
          expect(rolled.flatMap((s) => s.moved ?? [])).toEqual([])
        }
        const { last } = show(follower, state, face, move, 4, {
          ...before,
          roll: before.roll + angle,
        })
        expect(last.status).toBe('turned')
        const label = `${FACES[move.face]}${move.turns}`
        const tilted = show(follower, state, neighbor(face), move, 7)
        expect(tilted.moved, label).toEqual([])
        expect(tilted.last.status, label).toBe('following')
      }
    },
    SLOW,
  )

  it(
    'con dedos encima sigue la cara y confirma el giro sin inventar otros',
    () => {
      let tries = 0
      let confirmed = 0
      for (const expected of parseMoves("R U' L D2")) {
        for (const count of [1, 2, 3]) {
          for (let i = 0; i < 3; i++) {
            const follower = new Follower(colorOptics(palette))
            const see = watcher()
            const shot = pose(random, 0.3)
            let fingers: Finger[] = Array.from({ length: count }, () => finger(random))
            // Los dedos y el cubo se mueven un poco de un cuadro al otro.
            const frame = (cube: readonly number[]) => {
              fingers = fingers.map((f) => ({
                ...f,
                to: [f.to[0] + (random() - 0.5) * 0.15, f.to[1] + (random() - 0.5) * 0.15],
              }))
              shot.roll += (random() - 0.5) * 0.04
              return follower.push(
                see(renderFace(cube.slice(18, 27), { ...shot, fingers })),
                state,
                expected,
              )
            }
            follower.push(see(renderFace(state.slice(18, 27), shot)), state, expected)
            const label = `${FACES[expected.face]}${expected.turns} con ${count} dedos`
            // Con tres dedos a veces no queda nada que detectar: ahí las flechas se apagan.
            const arrows = (step: Step) => count < 3 && expect(step.sight, label).not.toBeNull()
            for (let k = 0; k < 8; k++) {
              const step = frame(state)
              expect(step.moved, label).toBeNull()
              arrows(step)
            }
            const after = applyMove(state, expected)
            // A mitad del giro la fila que se mueve es un borrón: con los dedos, a veces no
            // queda casi nada de la cara a la vista. Las flechas tienen que aguantar.
            const blurred = state.map((c, f) => (after[f] === c ? c : -1))
            for (let k = 0; k < 6; k++) {
              const step = frame(blurred)
              expect(step.moved, label).toBeNull()
              arrows(step)
            }
            const moved: Move[] = []
            for (let k = 0; k < 8; k++) {
              const step = frame(after)
              if (step.moved) moved.push(step.moved)
              arrows(step)
            }
            for (const m of moved) expect(m, label).toEqual(expected)
            tries++
            if (moved.length) confirmed++
          }
        }
      }
      // Los que faltan son giros de una fila que los dedos taparon.
      expect(confirmed / tries).toBeGreaterThan(0.75)
    },
    SLOW,
  )

  it('avisa cuando los dedos tapan justo lo que gira, si no es un instante', () => {
    const [right] = parseMoves('R')
    const follower = new Follower(colorOptics(palette))
    const see = watcher()
    const shot = { ...pose(random, 0.15), roll: 0 }
    follower.push(see(renderFace(state.slice(18, 27), shot)), state, right)
    // Un pulgar a lo largo de la columna derecha, la que mueve R vista de frente.
    const thumb: Finger = { from: [2.5, 6], to: [2.5, 0.2], radius: 0.6, skin: SKINS[1] }
    const statuses = Array.from(
      { length: 30 },
      () =>
        follower.push(
          see(renderFace(state.slice(18, 27), { ...shot, fingers: [thumb] })),
          state,
          right,
        ).status,
    )
    // Lo que dura un giro, la fila que se mueve tampoco se ve: ahí no se avisa nada.
    expect(statuses.slice(0, 15)).not.toContain('covered')
    expect(statuses.at(-1)).toBe('covered')
  })

  it('se da cuenta si se hizo otro giro', () => {
    const [expected, actual] = parseMoves("R U'")
    const follower = new Follower(colorOptics(palette))
    show(follower, state, 2, expected)
    expect(show(follower, applyMove(state, actual), 2, expected).moved).toEqual([actual])
  })

  it('avisa cuando el giro no se ve desde la cara que muestra', () => {
    const [back] = parseMoves('B')
    const follower = new Follower(colorOptics(palette))
    const { moved, last } = show(follower, applyMove(state, back), 2, back)
    expect(moved).toEqual([])
    expect(last.status).toBe('blind')
  })

  it(
    'no inventa giros mientras se mueve el cubo en la mano',
    () => {
      const follower = new Follower(colorOptics(palette))
      for (const expected of parseMoves("F R' U2 B")) {
        for (let face = 0; face < 6; face++) {
          // Cada cara aparece girada de cualquier manera y después se mueve de a poco.
          const shot = pose(random, 0.45)
          const rotation = Math.floor(random() * 4)
          for (let k = 0; k < 12; k++) {
            shot.roll += (random() - 0.5) * 0.25
            shot.yaw = Math.max(-0.45, Math.min(0.45, shot.yaw + (random() - 0.5) * 0.1))
            shot.x += (random() - 0.5) * 0.02
            const { moved } = show(follower, state, face, expected, 2, shot, rotation)
            expect(moved, `${FACES[face]} esperando ${FACES[expected.face]}`).toEqual([])
          }
        }
      }
    },
    SLOW,
  )

  it(
    'no pierde la orientación de una cara pareja que gira en la imagen',
    () => {
      const follower = new Follower(colorOptics(palette))
      const shot = pose(random, 0.15)
      let previous: [number, number] | null = null
      for (let roll = -0.6; roll < 1.4; roll += 0.08) {
        const seen = look(renderFace(SOLVED.slice(18, 27), { ...shot, roll }))
        const { sight } = follower.push(seen, SOLVED, undefined)
        const { lattice, pose: p } = sight!
        const [a, b] = faceDown(p)
        const down: [number, number] = [
          a * lattice.ux + b * lattice.vx,
          a * lattice.uy + b * lattice.vy,
        ]
        if (previous) expect(down[0] * previous[0] + down[1] * previous[1]).toBeGreaterThan(0)
        previous = down
      }
    },
    SLOW,
  )
})

/**
 * Casos que aparecieron en las pruebas de punta a punta con la máquina cargada. Las lecturas son
 * los colores exactos de la paleta, sin imagen: así cada caso queda armado tal cual.
 */
describe('seguimiento en casos límite', () => {
  const LATTICE = { x: 160, y: 120, ux: 40, uy: 0, vx: 0, vy: 40 }
  /** Lo que se lee de la cara `face` de `cube`, girada `rotation` cuartos en la imagen. */
  const sees = (cube: readonly number[], face: number, rotation: number) => ({
    lattice: LATTICE,
    reading: ROTATED[rotation].map((from) => NOMINAL[cube[face * 9 + from]]),
  })
  const state = applyMoves(SOLVED, scramble(rng(51)))
  const steps = (n: number, push: () => Step) => Array.from({ length: n }, push)
  const moves = (list: Step[]) => list.flatMap((s) => s.moved ?? [])

  it('al inclinar después de girar la cara de frente, confirma ese giro y no otro igual de posible', () => {
    // Con arriba y abajo lisas, F2 visto desde arriba es igual a B2 visto al revés. Y girar la
    // cara de frente se tomó como rotar el cubo entero: el "arriba" que recuerda está invertido.
    const start = applyMoves(SOLVED, parseMoves('U'))
    const [front] = parseMoves('F2')
    const after = applyMove(start, front)
    const follower = new Follower(colorOptics(NOMINAL))
    const push = (seen: ReturnType<typeof sees> | null) => () => follower.push(seen, start, front)
    steps(4, push(sees(start, 2, 0)))
    steps(4, push(null))
    expect(steps(4, push(sees(after, 2, 0))).at(-1)?.status).toBe('turned')
    steps(4, push(null))
    expect(moves(steps(6, push(sees(after, 0, 1))))).toEqual([front])
  })

  it('con el cubo armado, una cara lisa vista de pasada no cambia lo que supone como arriba', () => {
    // Al mezclar el segundo cubo, la cámara alcanza a ver la amarilla y después muestran la
    // blanca. Las dos son lisas: cualquier orientación encaja, y hay que seguir suponiendo
    // blanco arriba. Si no, la blanca queda al revés y F2 se confunde con B2.
    const [front] = parseMoves('F2')
    const follower = new Follower(colorOptics(NOMINAL))
    const push = (seen: ReturnType<typeof sees> | null) => () => follower.push(seen, SOLVED, front)
    steps(4, push(sees(SOLVED, 3, 0)))
    steps(4, push(null))
    steps(4, push(sees(SOLVED, 0, 0)))
    expect(moves(steps(6, push(sees(applyMove(SOLVED, front), 0, 0))))).toEqual([front])
  })

  it('siguiendo una cara, un giro no puede llegar junto con la cara rotada', () => {
    const [expected, other] = parseMoves('B2 L2')
    const follower = new Follower(colorOptics(NOMINAL))
    const push = (seen: ReturnType<typeof sees>) => () => follower.push(seen, state, expected)
    steps(4, push(sees(state, 0, 0)))
    // Una lectura que encaja con L2 solo si la cara hubiera rotado un cuarto de un cuadro al otro.
    expect(moves(steps(6, push(sees(applyMove(state, other), 0, 3))))).toEqual([])
    // Rotarla en la mano, sin girar nada, sí vale.
    const rolled = steps(3, push(sees(state, 0, 1))).at(-1)
    expect(rolled?.status).toBe('following')
    expect(cellsOf(rolled!.sight!.pose)).toEqual(ROTATED[1].map((from) => from))
  })

  it('mientras la grilla sigue en su lugar no cambia de cara por una lectura suelta', () => {
    const [expected, other] = parseMoves('R D2')
    const follower = new Follower(colorOptics(NOMINAL))
    const push = (seen: ReturnType<typeof sees>) => () => follower.push(seen, state, expected)
    steps(4, push(sees(state, 2, 0)))
    // Una lectura que encaja con la cara roja después de D2, sin que la grilla se mueva.
    const wrong = push(sees(applyMove(state, other), 1, 0))
    expect(moves(steps(4, wrong))).toEqual([])
    // Si sigue así es que el cubo dio vuelta sin que se lo perdiera: termina aceptándolo.
    expect(moves(steps(6, wrong))).toEqual([other])
  })
})
