import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, expect, type Page, test } from '@playwright/test'
import { applyMoves, parseMoves, SOLVED } from '../src/cube/cube.ts'
import { rng, scramble } from '../tests/helpers.ts'
import { recordCube } from './webcam.ts'

const readNet = (page: Page) =>
  page.locator('[data-facelet]').evaluateAll((cells) =>
    cells
      .map((c) => c as HTMLElement)
      .sort((a, b) => Number(a.dataset.facelet) - Number(b.dataset.facelet))
      .map((c) => Number(/--c(\d)/.exec(c.style.background)?.[1] ?? -1)),
  )

/** Sigue la solución hasta el final y devuelve los giros que mostró. */
async function follow(page: Page) {
  const tape = page.getByRole('list', { name: 'Giros de la solución' })
  await expect(tape).toBeVisible()
  const moves = parseMoves((await tape.getByRole('button').allInnerTexts()).join(' '))
  for (let i = 0; i < moves.length; i++) await page.keyboard.press('Space')
  await expect(page.getByRole('heading', { name: 'Armado.' })).toBeVisible()
  return moves
}

test('lee un cubo por la cámara y lo resuelve', async ({ baseURL }, info) => {
  const state = applyMoves(SOLVED, scramble(rng(21)))
  const video = join(info.outputDir, 'cubo.y4m')
  mkdirSync(info.outputDir, { recursive: true })
  recordCube(video, state, 22)

  const browser = await chromium.launch({
    channel: 'chrome',
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${video}`,
    ],
  })
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(baseURL!)
  await page.waitForTimeout(700)
  await page.screenshot({ path: join(info.outputDir, 'intro.png') })
  await page.getByRole('button', { name: 'Encender la cámara' }).click()
  await expect(page.locator('polygon')).toHaveCount(9)
  await expect(page.getByRole('button', { name: /Volver a leer/ })).toHaveCount(2)
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(info.outputDir, 'scan.png') })
  // Si la lectura es clara pasa directo a guiar sobre el video; si no, pide revisarla.
  const tape = page.getByRole('list', { name: 'Giros de la solución' })
  const review = page.getByRole('heading', { name: '¿Es tu cubo?' })
  await expect(tape.or(review)).toBeVisible({ timeout: 40_000 })
  if (await review.isVisible()) {
    expect(await readNet(page)).toEqual(state)
    await page.waitForTimeout(600)
    await page.screenshot({ path: join(info.outputDir, 'review.png') })
    await page.getByRole('button', { name: 'Resolver' }).click()
  }

  // El video grabado no hace los giros: se siguen con el teclado sobre el cubo 3D.
  await page.getByRole('button', { name: 'Ver en 3D' }).click()
  await page.waitForTimeout(1200)
  await page.screenshot({ path: join(info.outputDir, 'solve.png') })
  expect(applyMoves(state, await follow(page))).toEqual(SOLVED)
  await page.waitForTimeout(600)
  await page.screenshot({ path: join(info.outputDir, 'done.png') })
  expect(errors).toEqual([])
  await browser.close()
})

test('se puede cargar a mano y avisa si el cubo es imposible', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Cargarlo a mano' }).click()
  await expect(page.getByText('Faltan pintar 48 casillas.')).toBeVisible()

  const state = applyMoves(SOLVED, parseMoves("R U F'"))
  for (const [facelet, color] of [...state.entries()].sort((a, b) => a[1] - b[1])) {
    if (facelet % 9 === 4) continue
    await page.keyboard.press(String(color + 1))
    await page.locator(`[data-facelet="${facelet}"]`).click()
  }
  const solve = page.getByRole('button', { name: 'Resolver' })
  await expect(solve).toBeEnabled()

  // Pinta de blanco una casilla que no lo es.
  await page.keyboard.press('1')
  await page.locator(`[data-facelet="${state.indexOf(3)}"]`).click()
  await expect(page.getByText('Hay 10 blancos y tienen que ser 9.')).toBeVisible()
  await expect(solve).toBeDisabled()
  await page.keyboard.press('4')
  await page.locator(`[data-facelet="${state.indexOf(3)}"]`).click()

  await solve.click()
  expect(await follow(page)).toHaveLength(3)
})
