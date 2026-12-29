/**
 * Asignación de costo mínimo (método húngaro, O(n³)). `cost` es una matriz n×n por filas.
 * Devuelve la columna de cada fila en `columnOf` y el costo total.
 */
export function assign(n: number, cost: ArrayLike<number>, columnOf: Int32Array): number {
  const u = new Float64Array(n + 1)
  const v = new Float64Array(n + 1)
  const rowOf = new Int32Array(n + 1)
  const way = new Int32Array(n + 1)
  const min = new Float64Array(n + 1)
  const used = new Uint8Array(n + 1)

  for (let row = 1; row <= n; row++) {
    rowOf[0] = row
    let col = 0
    min.fill(Number.POSITIVE_INFINITY)
    used.fill(0)
    do {
      used[col] = 1
      const r = rowOf[col]
      let delta = Number.POSITIVE_INFINITY
      let next = 0
      for (let c = 1; c <= n; c++) {
        if (used[c]) continue
        const reduced = cost[(r - 1) * n + c - 1] - u[r] - v[c]
        if (reduced < min[c]) {
          min[c] = reduced
          way[c] = col
        }
        if (min[c] < delta) {
          delta = min[c]
          next = c
        }
      }
      for (let c = 0; c <= n; c++) {
        if (used[c]) {
          u[rowOf[c]] += delta
          v[c] -= delta
        } else min[c] -= delta
      }
      col = next
    } while (rowOf[col] !== 0)
    while (col) {
      rowOf[col] = rowOf[way[col]]
      col = way[col]
    }
  }
  let total = 0
  for (let c = 1; c <= n; c++) {
    columnOf[rowOf[c] - 1] = c - 1
    total += cost[(rowOf[c] - 1) * n + c - 1]
  }
  return total
}
