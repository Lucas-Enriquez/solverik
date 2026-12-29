import type { Facelets } from '../src/cube/cube.ts'
import { FACELETS, type Vec3 } from '../src/cube/geometry.ts'
import { blockAt, type Shape, SLOTS } from '../src/cube/mirror.ts'
import type { Axes } from '../src/cube/pose.ts'
import type { Image } from '../src/vision/regions.ts'
import { onFinger, type Shot } from './render.ts'

/** Color de los stickers y qué tan distinto brillan según el sentido del cepillado. */
export interface Finish {
  base: readonly [number, number, number]
  sheen: number
}
export const SILVER: Finish = { base: [176, 178, 182], sheen: 0.16 }
export const NAVY: Finish = { base: [62, 66, 104], sheen: 0.3 }

const PLASTIC = [22, 23, 26]
/** Borde de plástico alrededor de cada sticker y ranura entre piezas, en capas del medio. */
const BORDER = 0.075
const GAP = 0.012

/**
 * Fotografía sintética de un Mirror en cualquier estado: las 26 cajas en perspectiva, con sus
 * stickers cepillados, sobre la misma pared manchada que `renderFace`. `distance`: del centro del
 * cubo a la cámara, en capas del medio (16 son unos 30 cm).
 */
export function renderMirror(
  state: Facelets,
  shape: Shape,
  hold: Axes,
  shot: Shot,
  { finish = SILVER, distance = 16 } = {},
): Image {
  const { width, height, light, noise, random } = shot
  const data = new Uint8ClampedArray(width * height * 4)
  const [cy, sy, cp, sp, cr, sr] = [shot.yaw, shot.pitch, shot.roll].flatMap((a) => [
    Math.cos(a),
    Math.sin(a),
  ])
  // Ejes del cubo agarrado así, vistos desde la cámara: derecha, abajo y hacia ella.
  const right = [cy * cr + sy * sp * sr, cp * sr, -sy * cr + cy * sp * sr]
  const down = [-cy * sr + sy * sp * cr, cp * cr, sy * sr + cy * sp * cr]
  const out = [sy * cp, -sp, cy * cp]
  /** De la cámara al cubo. */
  const toCube = (x: number, y: number, z: number): Vec3 => {
    const a = x * right[0] + y * right[1] + z * right[2]
    const b = x * down[0] + y * down[1] + z * down[2]
    const c = x * out[0] + y * out[1] + z * out[2]
    return [0, 1, 2].map(
      (k) => a * hold.right[k] + b * hold.down[k] + c * hold.out[k],
    ) as unknown as Vec3
  }
  const boxes = SLOTS.map(({ facelets }, slot) => {
    const { center, size } = blockAt(state, shape, slot)
    return {
      facelets,
      low: center.map((c, k) => c - size[k] / 2 + GAP),
      high: center.map((c, k) => c + size[k] / 2 - GAP),
    }
  })
  const eye = toCube(0, 0, distance)
  // `size` es el lado de un cubo armado, de tres capas, en la distancia del centro.
  const scale = (shot.size * height) / 3
  const tint = FACELETS.map((_, i) => Math.sin(i * 12.9898 + 4) * finish.sheen)

  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const x = (px - shot.x * width) / scale
      const y = (py - shot.y * height) / scale
      const ray = toCube(x, y, -distance)
      let near = Number.POSITIVE_INFINITY
      let hit: (typeof boxes)[number] | undefined
      let axis = 0
      if (Math.abs(x) < 3.2 && Math.abs(y) < 3.2) {
        for (const box of boxes) {
          let enter = 0
          let leave = near
          let side = 0
          for (let k = 0; k < 3 && enter < leave; k++) {
            const a = (box.low[k] - eye[k]) / ray[k]
            const b = (box.high[k] - eye[k]) / ray[k]
            const first = Math.min(a, b)
            if (first > enter) {
              enter = first
              side = k
            }
            leave = Math.min(leave, Math.max(a, b))
          }
          if (enter > 0 && enter < leave) {
            near = enter
            hit = box
            axis = side
          }
        }
      }
      let color = [150, 146, 140].map((c) => c + 22 * Math.sin(px / 37 + Math.cos(py / 23)))
      let shade = 1
      if (hit) {
        const box = hit
        const point = eye.map((e, k) => e + near * ray[k])
        const facelet = box.facelets[axis]
        const outward = facelet >= 0 && FACELETS[facelet].normal[axis] === -Math.sign(ray[axis])
        const inside = [0, 1, 2].every(
          (k) =>
            k === axis ||
            (point[k] > box.low[k] + BORDER - GAP && point[k] < box.high[k] - BORDER + GAP),
        )
        const facing = Math.abs(ray[axis]) / Math.hypot(...ray)
        if (outward && inside) {
          color = [...finish.base]
          // Reflejo suave de la habitación más el brillo propio de cada sticker.
          shade = 0.55 + 0.4 * facing + tint[facelet] + 0.05 * Math.sin(1.7 * x + 1.1 * y)
        } else {
          color = PLASTIC
          shade = 0.6 + 0.6 * facing
        }
      }
      // Los dedos, en el plano de la cara y girados con ella, como en `renderFace`.
      const u = x * cr + y * sr + 1.5
      const v = y * cr - x * sr + 1.5
      for (const finger of shot.fingers ?? []) {
        const d = onFinger(finger, u, v)
        if (d >= 1) continue
        color = [...finger.skin]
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
