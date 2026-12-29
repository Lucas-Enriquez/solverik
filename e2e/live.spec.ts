import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, type TestInfo, test } from '@playwright/test'
import { applyMove, applyMoves, type Move, parseMoves, SOLVED } from '../src/cube/cube.ts'
import { describeMove } from '../src/cube/describe.ts'
import { FACES, ROTATED } from '../src/cube/geometry.ts'
import { rng, scramble } from '../tests/helpers.ts'
import { finger, renderFace, type Shot } from '../tests/render.ts'
import { HEIGHT, open, show, WAIT, WIDTH } from './camera.ts'

/** Cómo hace los giros la persona. */
interface Style {
  /**
   * Qué hace cuando toca girar la cara que mira a la cámara: girarla ahí y después mostrar otra
   * para confirmar, o mostrar otra primero, donde el giro se ve como una fila que se desliza.
   */
  front: 'turn' | 'tilt'
  /** Hace un giro equivocado a propósito, en el tercer paso. */
  slip?: boolean
  /** Con la cámara de atrás, comprueba que el texto del primer giro coincida con la notación. */
  facing?: 'user' | 'environment'
}

/**
 * Una persona frente a la cámara sintética: muestra las caras de su cubo, lo hace escanear y
 * hace los giros que le marca la app, como los ve.
 */
class Person {
  /** Cómo está su cubo. */
  cube: readonly number[]
  readonly shot: Shot
  private readonly page: Page
  private readonly info: TestInfo
  private readonly random: () => number
  private readonly tape
  private readonly review

  constructor(
    page: Page,
    info: TestInfo,
    random: () => number,
    cube: readonly number[],
    tape: string,
  ) {
    this.page = page
    this.info = info
    this.random = random
    this.cube = cube
    mkdirSync(info.outputDir, { recursive: true })
    this.shot = {
      width: WIDTH,
      height: HEIGHT,
      yaw: 0.12,
      pitch: -0.1,
      roll: 0.08,
      x: 0.5,
      y: 0.5,
      size: 0.55,
      light: [1, 0.94, 0.84],
      noise: 2,
      random,
    }
    this.tape = page.getByRole('list', { name: tape })
    this.review = page.getByRole('heading', { name: '¿Es tu cubo?' })
  }

  /**
   * Muestra la cara `face` del cubo (o de `state`), girada `rotation` cuartos, o nada. Los
   * stickers de `blurred` no se ven: es la fila que está girando.
   */
  show(
    state: readonly number[] | null = this.cube,
    face = 2,
    rotation = 0,
    at = this.shot,
    blurred: readonly number[] = [],
  ) {
    const seen = ROTATED[rotation].map((from) => face * 9 + from)
    return show(
      this.page,
      state &&
        renderFace(
          seen.map((facelet) => (blurred.includes(facelet) ? -1 : state[facelet])),
          at,
        ),
    )
  }

  private async pause(ms: number) {
    await this.page.waitForTimeout(ms)
  }

  private screenshot(name: string) {
    return this.page.screenshot({ path: join(this.info.outputDir, name) })
  }

  /** Muestra las seis caras en cualquier orden y girada cada una como caiga. */
  async scan(confirm: 'Resolver' | 'Mezclar') {
    const { page, random, shot } = this
    const captured = page.getByRole('button', { name: /Volver a leer la cara/ })
    const order = [0, 1, 2, 3, 4, 5].sort(() => random() - 0.5)
    for (const [i, face] of order.entries()) {
      const at = { ...shot, roll: (random() - 0.5) * 0.8 }
      await this.show(this.cube, face, Math.floor(random() * 4), at)
      if (i < 5) await expect(captured).toHaveCount(i + 1, { timeout: 5000 })
      // Con la sexta, si la lectura es clara, pasa directo a los giros.
      else await expect(this.tape.or(this.review)).toBeVisible({ timeout: 20_000 })
      await this.show(null)
      await this.pause(200)
    }
    if (await this.review.isVisible()) await page.getByRole('button', { name: confirm }).click()
    await expect(this.tape).toBeVisible()
  }

  /** Los giros que muestra la cinta. */
  async moves() {
    return parseMoves((await this.tape.getByRole('button').allInnerTexts()).join(' '))
  }

  private async current() {
    const text = await this.tape.locator('[aria-current="step"]').innerText()
    const index = await this.tape
      .getByRole('button')
      .evaluateAll((buttons) => buttons.findIndex((b) => b.hasAttribute('aria-current')))
    return { move: parseMoves(text)[0], index }
  }

  /** Hace cada giro que marca la app hasta que aparece `done`. Devuelve si se equivocó. */
  async follow(done: string, { front, slip = false, facing }: Style) {
    const { page, random, shot } = this
    const finished = page.getByRole('heading', { name: done })
    const changes = (move: Move, face: number) => {
      const after = applyMove(this.cube, move)
      return [0, 1, 2, 3, 4, 5, 6, 7, 8].some(
        (i) => after[face * 9 + i] !== this.cube[face * 9 + i],
      )
    }
    /** La cara que mira: el frente, salvo que gire la de atrás o, con 'tilt', el frente mismo. */
    const watchFor = (move: Move) =>
      [2, 0, 1].find((face) => changes(move, face) && (front === 'turn' || face !== move.face))!

    let slipped = false
    // La cara que tiene de frente y cómo la tiene girada: se mantiene hasta que cambia de cara.
    let shown = -1
    let turned = 0
    for (let turn = 0; turn < 40; turn++) {
      if (await finished.isVisible()) break
      const { move: expected, index } = await this.current()
      const wrong = slip && turn === 2 && !slipped
      const move = wrong ? parseMoves(expected.face === 0 ? 'R' : 'U')[0] : expected
      const face = watchFor(move)
      const facingTurn = face === move.face
      // Para girar una fila hay que agarrar el cubo: uno o dos dedos quedan sobre la cara.
      const hand =
        facingTurn || wrong
          ? shot
          : { ...shot, fingers: [finger(random), finger(random)].slice(0, 1 + (turn % 2)) }

      if (face !== shown) {
        turned = 0
        // Cambiar de cara es dar vuelta el cubo: un momento sin verlo y la cara nueva, limpia,
        // hasta que la app la reconoce.
        await this.show(null)
        await this.pause(200)
        await this.show(this.cube, face, turned)
        await expect(page.locator(`.stage[data-face="${face}"]`)).toBeAttached({ timeout: WAIT })
        shown = face
      }
      await this.show(this.cube, face, turned, hand)
      await this.pause(300)
      if (turn === 0) {
        await this.screenshot('live-arrow.png')
        // Con la cámara de atrás y el frente derecho, la pantalla coincide con la notación.
        if (facing === 'environment' && face === 2) {
          const { where, how } = describeMove(expected)
          await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${where}, ${how}.`)
        }
      }
      if (facingTurn) {
        await expect(page.getByText('de frente no distingo')).toBeVisible({ timeout: WAIT })
        await this.screenshot('live-spin.png')
      }
      const before = this.cube
      this.cube = applyMove(this.cube, move)
      if (facingTurn) {
        // Mientras gira la cara de frente, la grilla se pierde.
        await this.show(null)
        await this.pause(200)
      } else {
        // Mientras gira, la fila que se mueve es un borrón.
        const moving = [0, 1, 2, 3, 4, 5, 6, 7, 8]
          .map((i) => face * 9 + i)
          .filter((f) => before[f] !== this.cube[f])
        await this.show(before, face, turned, hand, moving)
        await this.pause(200)
      }
      await this.show(this.cube, face, turned, hand)
      if (facingTurn) {
        // De frente es igual a haber girado el cubo: tiene que esperar a ver otra cara.
        const looksTurned =
          before.slice(face * 9, face * 9 + 9).join() !==
          this.cube.slice(face * 9, face * 9 + 9).join()
        if (looksTurned) {
          await expect(page.getByText('Ahora mostrame otra cara')).toBeVisible({ timeout: WAIT })
          await this.pause(300)
          await this.screenshot('live-turned.png')
        } else await this.pause(450)
        expect((await this.current()).index).toBe(index)
        // Inclina el cubo hacia una vecina donde el giro se note: según cómo esté, puede que
        // alguna quede igual.
        const tilt = [0, 1, 2, 3, 4, 5].find(
          (f) =>
            f !== face &&
            f !== (face + 3) % 6 &&
            before.slice(f * 9, f * 9 + 9).join() !== this.cube.slice(f * 9, f * 9 + 9).join(),
        )!
        await this.show(null)
        await this.pause(200)
        await this.show(this.cube, tilt, 1, { ...shot, roll: -0.2 })
        shown = tilt
        turned = 1
      }
      if (wrong) {
        slipped = true
        await expect(page.getByText('Ese giro no era.')).toBeVisible({ timeout: WAIT })
        await this.screenshot('live-slip.png')
        continue
      }
      const advanced = async () =>
        (await finished.isVisible()) || (await this.current()).index !== index
      const covered = page.getByText('Tus dedos tapan')
      const message = `no vio ${FACES[move.face]}${move.turns} desde ${FACES[face]}`
      await expect
        .poll(async () => (await advanced()) || (await covered.isVisible()), {
          timeout: WAIT,
          message,
        })
        .toBe(true)
      if (await advanced()) continue
      // Los dedos tapan justo la fila que giró: los corre.
      await this.screenshot('live-covered.png')
      await this.show(this.cube, face, turned)
      await expect.poll(advanced, { timeout: WAIT, message }).toBe(true)
    }
    await expect(finished).toBeVisible()
    return slipped
  }
}

interface Run extends Style {
  seed: number
  facing: 'user' | 'environment'
}

/** Escanea un cubo mezclado y lo arma haciendo, frente a la cámara, cada giro que pide la app. */
async function solveLive(page: Page, info: TestInfo, run: Run) {
  const random = rng(run.seed)
  const errors = await open(page, run.facing)
  const person = new Person(
    page,
    info,
    random,
    applyMoves(SOLVED, scramble(random)),
    'Giros de la solución',
  )
  await page.getByRole('button', { name: 'Encender la cámara' }).click()
  await person.scan('Resolver')
  expect(await person.follow('Armado.', run)).toBe(!!run.slip)
  expect(person.cube).toEqual(SOLVED)
  await page.screenshot({ path: join(info.outputDir, 'live-done.png') })
  expect(errors).toEqual([])
}

test('guía en vivo: ve cada giro sobre el cubo y avanza sola', async ({ page }, info) => {
  test.setTimeout(150_000)
  await solveLive(page, info, { seed: 41, facing: 'user', slip: true, front: 'turn' })
})

test('guía en vivo en el celular, con la cámara de atrás', async ({ page }, info) => {
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await solveLive(page, info, { seed: 43, facing: 'environment', slip: false, front: 'tilt' })
})

test('mezcla para competir: deja dos cubos iguales y la comparte por link', async ({
  page,
  context,
}, info) => {
  // Son dos cubos enteros: con la máquina cargada puede pasar los tres minutos.
  test.setTimeout(300_000)
  const random = rng(47)
  const errors = await open(page, 'user')
  await page.getByRole('button', { name: 'Mezcla para competir' }).click()
  const chips = page.getByRole('list', { name: /^Mezcla, \d+ giros$/ })
  await expect(chips).toBeVisible({ timeout: 20_000 })
  const mix = parseMoves((await chips.getByRole('listitem').allInnerTexts()).join(' '))
  expect(mix.length).toBeGreaterThan(15)
  const target = applyMoves(SOLVED, mix)
  // La mezcla queda en la dirección, lista para mandar.
  const link = page.url()
  expect(parseMoves(new URL(link).searchParams.get('mezcla') ?? '')).toEqual(mix)
  await page.screenshot({ path: join(info.outputDir, 'mix.png') })

  // Mi cubo está desarmado: la app lo lleva a la mezcla sin armarlo antes.
  const mine = new Person(
    page,
    info,
    random,
    applyMoves(SOLVED, scramble(random)),
    'Giros de la mezcla',
  )
  await page.getByRole('button', { name: 'Mezclar con la cámara' }).click()
  await mine.scan('Mezclar')
  await mine.follow('Mezclado.', { front: 'tilt' })
  expect(mine.cube).toEqual(target)
  await page.screenshot({ path: join(info.outputDir, 'mix-done.png') })

  // El de mi compa está armado: le toca la mezcla tal cual, la misma del link.
  const theirs = new Person(page, info, random, SOLVED, 'Giros de la mezcla')
  await page.getByRole('button', { name: 'Mezclar otro cubo igual' }).click()
  await theirs.scan('Mezclar')
  expect(await theirs.moves()).toEqual(mix)
  await theirs.follow('Mezclado.', { front: 'turn' })
  expect(theirs.cube).toEqual(target)
  expect(errors).toEqual([])

  // Quien abre el link ve la misma mezcla.
  const friend = await context.newPage()
  await friend.goto(link)
  const shared = friend.getByRole('list', { name: /^Mezcla, \d+ giros$/ })
  expect(parseMoves((await shared.getByRole('listitem').allInnerTexts()).join(' '))).toEqual(mix)
})
