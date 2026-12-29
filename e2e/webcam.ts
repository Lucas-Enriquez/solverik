import { closeSync, openSync, writeSync } from 'node:fs'
import { ROTATED } from '../src/cube/geometry.ts'
import type { Image } from '../src/vision/regions.ts'
import { rng } from '../tests/helpers.ts'
import { renderFace } from '../tests/render.ts'

const WIDTH = 480
const HEIGHT = 270
const FPS = 15
const SECONDS_PER_FACE = 1.2

/** RGBA a I420 (BT.601), el formato crudo que Chrome acepta como cámara falsa. */
function toI420({ data }: Image): Buffer {
  const luma = WIDTH * HEIGHT
  const chromaWidth = Math.ceil(WIDTH / 2)
  const chroma = chromaWidth * Math.ceil(HEIGHT / 2)
  const out = Buffer.alloc(luma + 2 * chroma)
  for (let i = 0; i < luma; i++) {
    const [r, g, b] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]
    out[i] = 16 + 0.257 * r + 0.504 * g + 0.098 * b
    const x = i % WIDTH
    const y = (i - x) / WIDTH
    if (x % 2 || y % 2) continue
    const at = luma + (y / 2) * chromaWidth + x / 2
    out[at] = 128 - 0.148 * r - 0.291 * g + 0.439 * b
    out[at + chroma] = 128 + 0.439 * r - 0.368 * g - 0.071 * b
  }
  return out
}

/** Graba a alguien mostrando las seis caras, en cualquier orden y con pulso humano. */
export function recordCube(path: string, state: readonly number[], seed: number) {
  const random = rng(seed)
  const around = (range: number) => (random() * 2 - 1) * range
  const file = openSync(path, 'w')
  writeSync(file, `YUV4MPEG2 W${WIDTH} H${HEIGHT} F${FPS}:1 Ip A1:1 C420jpeg\n`)
  for (const face of [0, 1, 2, 3, 4, 5].sort(() => random() - 0.5)) {
    const turned = ROTATED[Math.floor(random() * 4)]
    const colors = turned.map((from) => state[face * 9 + from])
    const [yaw, pitch, roll, exposure] = [around(0.3), around(0.3), around(0.4), 1 + around(0.08)]
    for (let f = 0; f < SECONDS_PER_FACE * FPS; f++) {
      // Entra desde abajo, se queda y sale.
      const away = Math.max(0, 1 - f / 4) + Math.max(0, (f - SECONDS_PER_FACE * FPS + 4) / 4)
      const image = renderFace(colors, {
        width: WIDTH,
        height: HEIGHT,
        yaw: yaw + 0.02 * Math.sin(f / 3),
        pitch: pitch + 0.02 * Math.cos(f / 4),
        roll,
        x: 0.5 + 0.004 * Math.sin(f / 2),
        y: 0.5 + 0.004 * Math.cos(f / 3) + away,
        size: 0.6,
        light: [1.02 * exposure, 0.94 * exposure, 0.78 * exposure],
        noise: 2.5,
        random,
      })
      writeSync(file, 'FRAME\n')
      writeSync(file, toI420(image))
    }
  }
  closeSync(file)
}
