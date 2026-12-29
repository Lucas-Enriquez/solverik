import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, type TestInfo, test } from '@playwright/test'
import {
  applyMove,
  applyMoves,
  type Facelets,
  type Move,
  parseMoves,
  SOLVED,
} from '../src/cube/cube.ts'
import { heightOf, NOMINAL_SHAPE } from '../src/cube/mirror.ts'
import { axesOf, type Pose } from '../src/cube/pose.ts'
import { posesOf } from '../src/vision/decode-mirror.ts'
import { rng, scramble } from '../tests/helpers.ts'
import { finger, type Shot } from '../tests/render.ts'
import { renderMirror } from '../tests/render-mirror.ts'
import { HEIGHT, open, show, WAIT, WIDTH } from './camera.ts'

const tapeOf = (page: Page) => page.getByRole('list', { name: 'Giros de la solución' })

/** Una persona con un Mirror frente a la cámara sintética. */
class Person {
  cube: Facelets
  private readonly page: Page
  private readonly info: TestInfo
  private readonly random: () => number
  private readonly shot: Shot

  constructor(page: Page, info: TestInfo, random: () => number, cube: Facelets) {
    this.page = page
    this.info = info
    this.random = random
    this.cube = cube
    mkdirSync(info.outputDir, { recursive: true })
    this.shot = {
      width: WIDTH,
      height: HEIGHT,
      yaw: 0.07,
      pitch: -0.05,
      roll: 0.08,
      x: 0.5,
      y: 0.5,
      size: 0.5,
      light: [1, 0.94, 0.84],
      noise: 2,
      random,
    }
  }

  private show(pose: Pose | null, at: Partial<Shot> = {}) {
    const { page, cube, shot } = this
    return show(page, pose && renderMirror(cube, NOMINAL_SHAPE, axesOf(pose), { ...shot, ...at }))
  }

  screenshot(name: string) {
    return this.page.screenshot({ path: join(this.info.outputDir, name) })
  }

  /** Muestra las seis caras en el orden que pide la app. */
  async scan() {
    const { page, random } = this
    const stage = page.locator('.stage')
    const review = page.getByRole('heading', { name: '¿Es tu cubo?' })
    for (const [i, pose] of posesOf().entries()) {
      const around = () => (random() - 0.5) * 0.2
      await this.show(pose, { yaw: around(), pitch: around(), roll: around() })
      if (i < 5) {
        await expect(stage).toHaveAttribute('data-views', `${i + 1}`, { timeout: WAIT })
        if (i === 0) await expect(page.getByText('Giralo entero un cuarto')).toBeVisible()
        if (i === 0 || i === 4) await this.screenshot(`mirror-scan-${i + 1}.png`)
      } else await expect(tapeOf(page).or(review)).toBeVisible({ timeout: 20_000 })
      await this.show(null)
      await page.waitForTimeout(200)
    }
    if (await review.isVisible()) {
      await this.screenshot('mirror-review.png')
      await page.getByRole('button', { name: 'Resolver' }).click()
    }
    await expect(tapeOf(page)).toBeVisible()
  }

  private async current() {
    const tape = tapeOf(this.page)
    const text = await tape.locator('[aria-current="step"]').innerText()
    const index = await tape
      .getByRole('button')
      .evaluateAll((buttons) => buttons.findIndex((b) => b.hasAttribute('aria-current')))
    return { move: parseMoves(text)[0], index }
  }

  /** Hace hasta `limit` giros, cada uno mirando una cara donde se note. `slip`: se equivoca en uno. */
  async follow(limit: number, slip = -1) {
    const { page, random } = this
    const finished = page.getByRole('heading', { name: 'Armado.' })
    let shown = -1
    let slipped = false
    let previous = -1
    for (let turn = 0; turn < limit; turn++) {
      if (await finished.isVisible()) break
      const { move: expected, index } = await this.current()
      const wrong = turn === slip
      // En otra capa que la del giro anterior: deshacerlo no es un error, es volver un paso.
      const other = ([0, 1, 5] as const).find((f) => f !== expected.face && f !== previous)!
      const move: Move = wrong ? { face: other, turns: 1 } : expected
      previous = move.face
      const after = applyMove(this.cube, move)
      const face = ([2, 0, 1] as const).find(
        (f) =>
          f % 3 !== move.face % 3 &&
          [0, 1, 2, 3, 4, 5, 6, 7, 8].some((i) => after[f * 9 + i] !== this.cube[f * 9 + i]),
      )!
      const pose: Pose = { face, rotation: 0 }
      if (face !== shown) {
        await this.show(null)
        await page.waitForTimeout(200)
        await this.show(pose)
        await expect(page.locator(`.stage[data-face="${face}"]`)).toBeAttached({ timeout: WAIT })
        shown = face
      }
      // Para girar hay que agarrarlo: un dedo queda sobre la cara.
      await this.show(pose, { fingers: [finger(random)] })
      await page.waitForTimeout(300)
      if (turn === 0) await this.screenshot('mirror-live.png')
      this.cube = after
      await this.show(null)
      await page.waitForTimeout(200)
      await this.show(pose)
      if (wrong) {
        await expect(page.getByText('Ese giro no era.')).toBeVisible({ timeout: WAIT })
        await this.screenshot('mirror-slip.png')
        slipped = true
        continue
      }
      await expect
        .poll(async () => (await finished.isVisible()) || (await this.current()).index !== index, {
          timeout: WAIT,
          message: `no vio el giro ${turn}`,
        })
        .toBe(true)
    }
    return slipped
  }
}

test('Mirror: mide las seis caras y guía en vivo hasta armarlo', async ({ page }, info) => {
  test.setTimeout(150_000)
  const random = rng(61)
  const errors = await open(page, 'user')
  await page.getByText('Mirror', { exact: true }).click()
  await page.getByRole('button', { name: 'Encender la cámara' }).click()
  const person = new Person(page, info, random, applyMoves(SOLVED, scramble(random)))
  await person.scan()
  expect(await person.follow(40, 2)).toBe(true)
  await expect(page.getByRole('heading', { name: 'Armado.' })).toBeVisible()
  expect(person.cube).toEqual(SOLVED)
  await person.screenshot('mirror-done.png')
  expect(errors).toEqual([])
})

test('Mirror en el celular, con la cámara de atrás', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const random = rng(62)
  const errors = await open(page, 'environment')
  await page.getByText('Mirror', { exact: true }).click()
  const person = new Person(page, info, random, applyMoves(SOLVED, scramble(random)))
  await person.screenshot('mirror-intro.png')
  await page.getByRole('button', { name: 'Encender la cámara' }).click()
  await person.scan()
  const moves = parseMoves((await tapeOf(page).getByRole('button').allInnerTexts()).join(' '))
  expect(applyMoves(person.cube, moves)).toEqual(SOLVED)
  await person.follow(3)
  await person.screenshot('mirror-live-3.png')
  expect(errors).toEqual([])
})

test('Mirror: se puede cargar a mano por alturas', async ({ page }) => {
  await page.goto('/')
  await page.getByText('Mirror', { exact: true }).click()
  await page.getByRole('button', { name: 'Cargarlo a mano' }).click()
  await expect(page.getByRole('heading', { name: 'Marcá las alturas.' })).toBeVisible()
  const state = applyMoves(SOLVED, parseMoves("R U F'"))
  const height = (side: number) => heightOf(NOMINAL_SHAPE, side)
  for (const [facelet, side] of [...state.entries()].sort((a, b) => a[1] - b[1])) {
    if (facelet % 9 === 4) continue
    // Las teclas van de la capa más hundida a la más salida.
    await page.keyboard.press(`${height(side)}`)
    await page.locator(`[data-facelet="${facelet}"]`).click()
  }
  await page.getByRole('button', { name: 'Resolver' }).click()
  const tape = tapeOf(page)
  await expect(tape).toBeVisible()
  const moves = parseMoves((await tape.getByRole('button').allInnerTexts()).join(' '))
  expect(applyMoves(state, moves)).toEqual(SOLVED)
})
