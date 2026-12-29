import { ROTATED } from '../src/cube/geometry.ts'
import { Detector, type Lattice, sampleCells } from '../src/vision/detect.ts'
import type { Image } from '../src/vision/regions.ts'
import { renderFace, type Shot } from './render.ts'

/** Una toma al azar: la cara inclinada, corrida y con la luz algo teñida. */
export function pose(random: () => number, tilt = 0.45): Shot {
  const around = (range: number) => (random() * 2 - 1) * range
  return {
    width: 320,
    height: 240,
    yaw: around(tilt),
    pitch: around(tilt),
    roll: around(0.7),
    x: 0.5 + around(0.12),
    y: 0.5 + around(0.08),
    size: 0.45 + random() * 0.2,
    light: [0.95 + random() * 0.12, 0.9, 0.72 + random() * 0.18],
    noise: 2,
    random,
  }
}

/** Detecta y lee una cara como lo hace el worker. */
export function look(image: Image, detector = new Detector(), near?: Lattice) {
  const found = detector.detect(image, near)
  if (!found) return null
  const samples = sampleCells(image, found.lattice)
  return {
    lattice: found.lattice,
    reading: samples.map((s) => s.lab),
    stickers: samples.map((s, j) => s.even && found.stickers[j]),
  }
}

/** Como el worker durante la guía: busca la cara cerca de donde la vio unos cuadros antes. */
export function watcher(patience = 6) {
  const detector = new Detector()
  let near: Lattice | undefined
  let missed = 0
  return (image: Image | null) => {
    const seen = image && look(image, detector, near)
    if (seen) {
      near = seen.lattice
      missed = 0
    } else if (++missed > patience) near = undefined
    return seen
  }
}

/** Escanea un cubo entero: caras en cualquier orden, cada una girada como caiga. */
export function scan(state: readonly number[], random: () => number, stickers?: readonly string[]) {
  const order = [0, 1, 2, 3, 4, 5].sort(() => random() - 0.5)
  return order.map((face) => {
    const turned = ROTATED[Math.floor(random() * 4)]
    const seen = look(
      renderFace(
        turned.map((from) => state[face * 9 + from]),
        { ...pose(random), stickers },
      ),
    )
    if (!seen) throw new Error(`No se detectó la cara ${face}`)
    return seen.reading
  })
}
