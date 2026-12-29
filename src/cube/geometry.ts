/**
 * Geometría del 3x3. Los facelets se numeran 0..53 en orden U R F D L B y, dentro de cada
 * cara, por filas mirándola de frente. Todo lo demás (piezas, giros, posiciones 3D) se
 * deriva de los seis marcos de FRAMES: no hay tablas de permutación escritas a mano.
 */

export type Vec3 = readonly [number, number, number]

export const FACES = ['U', 'R', 'F', 'D', 'L', 'B'] as const
export type FaceName = (typeof FACES)[number]
/** Índice en FACES. También identifica al color: el del centro de esa cara. */
export type Face = 0 | 1 | 2 | 3 | 4 | 5

interface Frame {
  normal: Vec3
  right: Vec3
  down: Vec3
}

export const FRAMES: Record<FaceName, Frame> = {
  U: { normal: [0, 1, 0], right: [1, 0, 0], down: [0, 0, 1] },
  R: { normal: [1, 0, 0], right: [0, 0, -1], down: [0, -1, 0] },
  F: { normal: [0, 0, 1], right: [1, 0, 0], down: [0, -1, 0] },
  D: { normal: [0, -1, 0], right: [1, 0, 0], down: [0, 0, -1] },
  L: { normal: [-1, 0, 0], right: [0, 0, 1], down: [0, -1, 0] },
  B: { normal: [0, 0, -1], right: [-1, 0, 0], down: [0, -1, 0] },
}

export const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [
  a[0] + k * b[0],
  a[1] + k * b[1],
  a[2] + k * b[2],
]
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]

export interface Facelet {
  face: Face
  /** Centro de la pieza a la que pertenece, con coordenadas en {-1, 0, 1}. */
  cubie: Vec3
  normal: Vec3
}

export const FACELETS: readonly Facelet[] = FACES.flatMap((name, face) => {
  const { normal, right, down } = FRAMES[name]
  return Array.from({ length: 9 }, (_, i) => ({
    face: face as Face,
    cubie: add(add(normal, right, (i % 3) - 1), down, Math.floor(i / 3) - 1),
    normal,
  }))
})

const key = (cubie: Vec3, normal: Vec3) =>
  [...cubie, ...normal].map((n) => Math.round(n) + 1).join('')
const INDEX = new Map(FACELETS.map((f, i) => [key(f.cubie, f.normal), i]))

export const isCenter = (facelet: number) => facelet % 9 === 4

/** Facelets de una pieza nombrada por sus caras, p. ej. "URF", en ese mismo orden. */
export function pieceFacelets(name: string): number[] {
  const normals = [...name].map((c) => FRAMES[c as FaceName].normal)
  const cubie = normals.reduce((sum, n) => add(sum, n), [0, 0, 0] as Vec3)
  return normals.map((n) => INDEX.get(key(cubie, n))!)
}

/** Gira `v` un cuarto en sentido horario, mirando la cara de normal `axis` desde afuera. */
const quarterTurn = (v: Vec3, axis: Vec3): Vec3 =>
  add([axis[0] * dot(axis, v), axis[1] * dot(axis, v), axis[2] * dot(axis, v)], cross(axis, v), -1)

/** TURN[cara][i] = facelet cuyo color pasa a ocupar la posición i tras un cuarto horario. */
export const TURN: readonly (readonly number[])[] = FACES.map((name) => {
  const axis = FRAMES[name].normal
  const source = FACELETS.map((_, i) => i)
  FACELETS.forEach((f, from) => {
    if (dot(f.cubie, axis) !== 1) return
    source[INDEX.get(key(quarterTurn(f.cubie, axis), quarterTurn(f.normal, axis)))!] = from
  })
  return source
})

/** ROTATED[r][i] = casillero de la lectura que cae en i si la cara se giró r cuartos horarios. */
export const ROTATED: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8],
  [6, 3, 0, 7, 4, 1, 8, 5, 2],
  [8, 7, 6, 5, 4, 3, 2, 1, 0],
  [2, 5, 8, 1, 4, 7, 0, 3, 6],
]
