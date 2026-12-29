import { COLORS } from '../src/cube/palette.ts'
import type { Image } from '../src/vision/regions.ts'

export interface Shot {
  width: number
  height: number
  /** Giros en radianes. */
  yaw: number
  pitch: number
  roll: number
  /** Centro de la cara y lado, en fracción del alto de la imagen. */
  x: number
  y: number
  size: number
  /** Ganancia por canal: exposición y color de la luz. */
  light: readonly [number, number, number]
  /** Desvío estándar del ruido, en niveles de 0 a 255. */
  noise: number
  random: () => number
  /** Dedos apoyados sobre la cara, delante de los stickers. */
  fingers?: readonly Finger[]
  /** Colores del cubo, en el orden de COLORS. Sin esto, los de fábrica. */
  stickers?: readonly string[]
}

/** Un cubo de colores claros: lavados, y más parecidos entre sí que los de fábrica. */
export const PASTEL = ['#ffffff', '#ff9aa8', '#a4e8b0', '#fff3a0', '#ffc9a0', '#a0d0f5']

/** Un dedo como cápsula en el plano de la cara, en stickers: la cara va de 0 a 3. */
export interface Finger {
  from: readonly [number, number]
  to: readonly [number, number]
  radius: number
  skin: readonly [number, number, number]
}

/** Tonos de piel, de claro a oscuro. */
export const SKINS = [
  [233, 190, 160],
  [214, 160, 120],
  [176, 118, 80],
  [120, 76, 50],
] as const

/** Un dedo que entra por un borde al azar y apoya la yema entre media y una celda y media adentro. */
export function finger(random: () => number): Finger {
  const side = Math.floor(random() * 4)
  const along = 0.3 + random() * 2.4
  const depth = 0.5 + random()
  const slant = (random() - 0.5) * 1.2
  // Coordenadas sobre el borde (along) y hacia adentro (depth), en el lado elegido.
  const place = (a: number, d: number): [number, number] =>
    [
      [a, d],
      [3 - d, a],
      [a, 3 - d],
      [d, a],
    ][side] as [number, number]
  return {
    from: place(along - slant * 3, -3),
    to: place(along, depth),
    radius: 0.38 + random() * 0.17,
    skin: SKINS[Math.floor(random() * SKINS.length)],
  }
}

/** Distancia de (u, v) al dedo, relativa a su radio: menos de 1 es dedo. */
export function onFinger({ from, to, radius }: Finger, u: number, v: number) {
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const t = Math.max(
    0,
    Math.min(1, ((u - from[0]) * dx + (v - from[1]) * dy) / (dx * dx + dy * dy)),
  )
  return Math.hypot(u - from[0] - t * dx, v - from[1] - t * dy) / radius
}

const toRgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16))
const FACTORY = COLORS.map(({ hex }) => toRgb(hex))
const PLASTIC = [24, 26, 28]

/** Fotografía sintética de una cara con stickers, en perspectiva, sobre una pared manchada. */
export function renderFace(colors: readonly number[], shot: Shot): Image {
  const { width, height, yaw, pitch, roll, light, noise, random } = shot
  const data = new Uint8ClampedArray(width * height * 4)
  const rgb = shot.stickers?.map(toRgb) ?? FACTORY
  const [cy, sy, cp, sp, cr, sr] = [yaw, pitch, roll].flatMap((a) => [Math.cos(a), Math.sin(a)])
  // Ejes de la cara (derecha, abajo y normal) después de girarla.
  const right = [cy * cr + sy * sp * sr, cp * sr, -sy * cr + cy * sp * sr]
  const down = [-cy * sr + sy * sp * cr, cp * cr, sy * sr + cy * sp * cr]
  const normal = [sy * cp, -sp, cy * cp]
  const DISTANCE = 5
  const scale = (shot.size * height) / 3

  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const rx = (px - shot.x * width) / (scale * DISTANCE)
      const ry = (py - shot.y * height) / (scale * DISTANCE)
      const t = (DISTANCE * normal[2]) / (normal[2] - rx * normal[0] - ry * normal[1])
      const point = [rx * t, ry * t, DISTANCE - t]
      const u = point[0] * right[0] + point[1] * right[1] + point[2] * right[2] + 1.5
      const v = point[0] * down[0] + point[1] * down[1] + point[2] * down[2] + 1.5

      let color = [150, 146, 140].map((c) => c + 22 * Math.sin(px / 37 + Math.cos(py / 23)))
      let shade = 1
      if (u > -0.06 && u < 3.06 && v > -0.06 && v < 3.06) {
        const col = Math.min(2, Math.max(0, Math.floor(u)))
        const row = Math.min(2, Math.max(0, Math.floor(v)))
        const onSticker = Math.max(Math.abs(u - col - 0.5), Math.abs(v - row - 0.5)) < 0.43
        // Un color negativo es un sticker que no se ve: la fila que está girando, borrosa.
        const sticker = colors[row * 3 + col]
        color = onSticker && sticker >= 0 ? rgb[sticker] : PLASTIC
        shade = 0.92 + 0.06 * (u / 3)
      }
      for (const f of shot.fingers ?? []) {
        const d = onFinger(f, u, v)
        if (d >= 1) continue
        // Redondeado: más oscuro hacia los bordes del dedo.
        color = [...f.skin]
        shade = 0.6 + 0.4 * Math.sqrt(1 - d * d)
      }
      const p = (py * width + px) * 4
      const grain = noise * Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(6.283 * random())
      for (let c = 0; c < 3; c++) data[p + c] = (color[c] * 0.86 + 8) * shade * light[c] + grain
      data[p + 3] = 255
    }
  }
  return { data, width, height }
}
