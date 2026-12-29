/** Color en OKLab: distancias perceptuales, con luz (L) separada de tono (a, b). */
export type Lab = readonly [L: number, a: number, b: number]

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
})

export function rgbToOklab(r8: number, g8: number, b8: number): Lab {
  const r = LINEAR[r8]
  const g = LINEAR[g8]
  const b = LINEAR[b8]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

export const hexToOklab = (hex: string): Lab => {
  const n = Number.parseInt(hex.slice(1), 16)
  return rgbToOklab(n >> 16, (n >> 8) & 255, n & 255)
}

/** Distancia² con la luz atenuada: una sombra cambia mucho L y poco el tono. */
export function distance2(p: Lab, q: Lab, lightness = 0.35) {
  const dL = (p[0] - q[0]) * lightness
  const da = p[1] - q[1]
  const db = p[2] - q[2]
  return dL * dL + da * da + db * db
}
