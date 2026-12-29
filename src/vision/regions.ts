/**
 * Regiones lisas de una imagen: los bordes entre stickers la cortan en manchas, y cada mancha se
 * resume en sus momentos. No mira el color, solo dónde cambia.
 */
export interface Image {
  data: Uint8ClampedArray
  width: number
  height: number
}

export interface Blob {
  area: number
  x: number
  y: number
  /** Inversa de la covarianza: define una métrica donde el sticker es un cuadrado unitario. */
  ixx: number
  ixy: number
  iyy: number
}

export interface RegionLimits {
  /** Área, como fracción de la imagen. */
  minArea: number
  maxArea: number
  /** Cuánto puede alargarse: 1 es un cuadrado; un rectángulo de 2 a 1 da 1,56. */
  maxSpread: number
}

export class Regions {
  private gradient = new Uint8Array(0)
  private visited = new Uint8Array(0)
  private stack = new Int32Array(0)
  private width = 0

  /** Calcula el gradiente de la imagen: después se pueden pedir regiones con varios umbrales. */
  load({ data, width, height }: Image) {
    const size = width * height
    if (this.gradient.length !== size) {
      this.gradient = new Uint8Array(size)
      this.visited = new Uint8Array(size)
      this.stack = new Int32Array(size)
    }
    this.width = width
    const { gradient } = this
    gradient.fill(255)
    const row = width * 4
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const p = (y * width + x) * 4
        let max = 0
        for (let c = p; c < p + 3; c++) {
          const dx = Math.abs(data[c + 4] - data[c - 4])
          const dy = Math.abs(data[c + row] - data[c - row])
          if (dx > max) max = dx
          if (dy > max) max = dy
        }
        gradient[y * width + x] = max
      }
    }
  }

  /** Las regiones con forma de paralelogramo cuyo gradiente no llega a `threshold`. */
  find(threshold: number, limits: RegionLimits): Blob[] {
    const { gradient, visited, stack, width } = this
    const size = gradient.length
    const minArea = size * limits.minArea
    const maxArea = size * limits.maxArea
    const blobs: Blob[] = []
    visited.fill(0)

    for (let seed = 0; seed < size; seed++) {
      if (visited[seed] || gradient[seed] >= threshold) continue
      let top = 0
      let n = 0
      let sx = 0
      let sy = 0
      let sxx = 0
      let sxy = 0
      let syy = 0
      stack[top++] = seed
      visited[seed] = 1
      while (top) {
        const p = stack[--top]
        const x = p % width
        const y = (p - x) / width
        n++
        sx += x
        sy += y
        sxx += x * x
        sxy += x * y
        syy += y * y
        // El marco exterior vale 255, así que los vecinos nunca se salen de la imagen.
        for (const q of [p - 1, p + 1, p - width, p + width]) {
          if (!visited[q] && gradient[q] < threshold) {
            visited[q] = 1
            stack[top++] = q
          }
        }
      }
      if (n < minArea || n > maxArea) continue

      const cx = sx / n
      const cy = sy / n
      const xx = sxx / n - cx * cx
      const xy = sxy / n - cx * cy
      const yy = syy / n - cy * cy
      const det = xx * yy - xy * xy
      // Invariante afín: vale 1 en cualquier paralelogramo lleno y 1,05 en una elipse.
      const solidity = n / (12 * Math.sqrt(det))
      if (!(solidity > 0.82 && solidity < 1.12)) continue
      const spread = (xx + yy) ** 2 / (4 * det)
      if (spread > limits.maxSpread) continue
      blobs.push({ area: n, x: cx, y: cy, ixx: yy / det, ixy: -xy / det, iyy: xx / det })
    }
    return blobs
  }
}
