/**
 * Sigue el cubo mientras la persona lo resuelve, sin que tenga que tocar nada.
 *
 * En cada cuadro compara la cara que ve con todo lo que podría estar viendo: el cubo sin
 * cambios, después del giro indicado o después de cualquier otro de los 18, desde cualquiera de
 * las 24 maneras de tenerlo en la mano. Cuando una explicación le gana con margen a todas las que
 * predicen otra cosa durante varios cuadros seguidos, la da por buena.
 *
 * Girar la cara que mira a la cámara se ve exactamente igual que girar el cubo entero en la mano:
 * los nueve stickers rotan juntos y las caras que cambian distinto quedan fuera de cuadro. Por eso
 * ese giro nunca se da por hecho mirando esa cara; se confirma cuando aparece cualquiera de las
 * cuatro vecinas, que sí cambian.
 */
import { applyMove, type Facelets, type Move } from '../cube/cube.ts'
import { FACES, type Face, FRAMES, type Vec3 } from '../cube/geometry.ts'
import { axesOf, POSES, type Pose, poseIndex } from '../cube/pose.ts'
import type { Lattice } from '../vision/detect.ts'
import type { Optics } from './optics.ts'
import { faceDown } from './view.ts'

export const MOVES: readonly Move[] = FACES.flatMap((_, face) =>
  ([1, 2, 3] as const).map((turns) => ({ face: face as Face, turns })),
)

/** Cuadros seguidos con la misma conclusión antes de dar un giro por hecho. */
const STEADY_FRAMES = 3
/** Cuadros sin ver el cubo que se perdonan: mientras gira la capa la grilla se rompe. */
const GRACE_FRAMES = 12
/** Cuadros viendo algo que no cierra antes de avisar que se perdió el hilo. */
const LOST_FRAMES = 45
/** Celdas a la vista que hacen falta para opinar sobre la cara que se viene siguiendo. */
const MIN_VISIBLE = 4
/** Lo mismo si se la dejó de ver unos cuadros: pudo haber aparecido otra en su lugar. */
const MIN_AFTER_GAP = 5
/**
 * Y para reconocer una cara nueva. Con cuatro o cinco colores alguna de las otras caras, girada
 * de alguna manera, suele coincidir por casualidad.
 */
const MIN_NEW_FACE = 7
/** Cuánto puede correrse la grilla entre un cuadro y el siguiente sin cambiar de cara, en pasos. */
const MAX_JUMP = 0.6
/** Cuadros sin detección después de los cuales la cara que reaparece puede ser otra. */
const MAX_GAP = 2
/**
 * Cuadros seguidos en que la cara que se venía siguiendo no explica lo que se ve, con la grilla
 * en su lugar, antes de buscar entre las seis: el cubo pudo dar vuelta sin que se lo perdiera.
 */
const STUCK_FRAMES = 3
/**
 * Cuadros seguidos con la cara tapada antes de pedir que corran los dedos. A mitad de un giro la
 * fila que se mueve tampoco se ve, y eso no merece un aviso.
 */
const COVERED_FRAMES = 20
/** Suavizado de la grilla dibujada: más alto, más pegada al video y más temblorosa. */
const SMOOTHING = 0.6

export type Status =
  /** No se ve el cubo. */
  | 'searching'
  /** Se ve y coincide con lo esperado. */
  | 'following'
  /** Se ve, pero el giro que toca no cambia esta cara: hay que mostrar otra. */
  | 'blind'
  /** Los dedos tapan lo que hace falta ver: la fila que gira, o tanto que no se entiende. */
  | 'covered'
  /** El giro que toca es el de esta cara, y desde acá no se distingue de girar el cubo. */
  | 'facing'
  /** Esta cara quedó como si se hubiera hecho el giro: falta ver otra para confirmarlo. */
  | 'turned'
  /**
   * La cara se ve igual girada de cualquier manera, como las de un cubo armado, y todavía no se
   * sabe cómo está agarrado: se supone blanco arriba y hay que pedirlo.
   */
  | 'orient'
  /** Se ve una cara pero todavía no está claro qué estado muestra. */
  | 'unsure'
  /** Hace rato que lo que se ve no coincide con nada posible. */
  | 'lost'

export interface Sight {
  lattice: Lattice
  pose: Pose
}

export interface Step {
  status: Status
  sight: Sight | null
  /** Giro que la persona terminó de hacer, confirmado. Se informa una sola vez. */
  moved: Move | null
}

interface Seen<Reading> {
  lattice: Lattice
  reading: Reading
  /** Celdas donde el detector vio un sticker; en las demás puede haber un dedo. */
  stickers?: readonly boolean[]
}

interface Hypothesis {
  move: Move | null
  facelets: Facelets
}

export class Follower<Reading> {
  private readonly optics: Optics<Reading>
  private base: Facelets | null = null
  private hypotheses: Hypothesis[] = []
  private last: Sight | null = null
  /** Última pose segura: entre poses que muestran los mismos colores, se sigue la más cercana. */
  private anchor: Sight | null = null
  /** Pose en que apareció la cara cuando empezó a tocar el giro actual. */
  private start: { pose: Pose; base: Facelets; expected: Move | undefined } | null = null
  /**
   * Dirección del cubo que apuntaba hacia arriba en la imagen la última vez que se lo vio. Antes
   * de verlo, blanco arriba: así se agarra para mezclar.
   */
  private up: Vec3 = FRAMES.U.normal
  /** Si `up` ya salió de algo visto y no de suponer. */
  private oriented = false
  private missed = 0
  private doubts = 0
  private covered = 0
  private stuck = 0
  private candidate: Hypothesis | undefined
  private streak = 0
  private status: Status = 'searching'

  /** `optics`: cómo se reconoce este tipo de cubo, por color o por forma. */
  constructor(optics: Optics<Reading>) {
    this.optics = optics
  }

  /** `state`: cómo debería estar el cubo ahora; `expected`: el giro que toca. */
  push(seen: Seen<Reading> | null, state: Facelets, expected: Move | undefined): Step {
    if (!seen) {
      if (this.last && ++this.missed <= GRACE_FRAMES)
        return { status: this.status, sight: this.last, moved: null }
      this.last = null
      this.status = 'searching'
      return { status: 'searching', sight: null, moved: null }
    }
    // Si la grilla reaparece donde estaba, es la misma cara. Salvo que se haya dejado de ver un
    // rato: el cubo pudo dar vuelta y dejar otra cara en el mismo lugar.
    const near = this.continues(seen.lattice)
    const continuing = near && this.missed <= MAX_GAP
    const gap = this.missed
    this.missed = 0
    if (state !== this.base) {
      this.base = state
      this.hypotheses = [
        { move: null, facelets: state },
        ...MOVES.map((move) => ({ move, facelets: applyMove(state, move) })),
      ]
    }

    // Lo tapado no cuenta para ninguna explicación: si dos difieren solo ahí, empatan.
    const visible = this.optics.visible(seen.reading, seen.stickers)
    const count = visible.filter(Boolean).length
    // Mientras la grilla siga en su lugar es la misma cara. Si se la dejó de ver un momento,
    // también, salvo que se vea casi entera: entonces puede ser cualquiera.
    const known = this.anchor?.pose.face
    const kept = continuing && known !== undefined && this.stuck < STUCK_FRAMES
    let only: Face | null | undefined
    if (kept) only = count >= MIN_VISIBLE ? known : undefined
    else if (count >= MIN_NEW_FACE) only = null
    else only = near && count >= MIN_AFTER_GAP ? known : undefined
    const match = only !== undefined ? this.match(seen, visible, only, expected, continuing) : null
    if (kept && count >= MIN_NEW_FACE) this.stuck = match ? 0 : this.stuck + 1
    else if (match) this.stuck = 0
    if (!match) {
      this.candidate = undefined
      // Con la cara a la vista pero tapada en parte, lo más probable es que un dedo confunda la
      // lectura: se pide correrlo antes que dar por perdido el hilo. Con una sola celda tapada,
      // que puede ser el logo del centro, no.
      if (count < MIN_NEW_FACE || (continuing && count <= 7)) this.cover()
      else {
        this.covered = 0
        if (++this.doubts > LOST_FRAMES) this.status = 'lost'
        else if (this.status !== 'lost') this.status = 'unsure'
      }
      // Mientras la grilla siga en su lugar, las flechas se quedan. Una grilla suelta en otro
      // lado, que no se entiende, cuenta como no haber visto el cubo: no borra dónde estaba.
      let sight: Sight | null = null
      if (this.last && near) sight = { ...this.last, lattice: this.smooth(seen.lattice) }
      else if (this.last && gap < GRACE_FRAMES) {
        sight = this.last
        this.missed = gap + 1
      }
      this.last = sight
      return { status: this.status, sight, moved: null }
    }
    this.doubts = 0
    const { start, anchor } = this
    const next =
      !start || start.base !== state || !sameMove(start.expected ?? null, expected ?? null)
    if (next || start.pose.face !== match.pose.face) {
      // Si cambió el giro que toca, la cara estaba donde se la vio por última vez: puede que el
      // giro nuevo ya se haya hecho antes de este cuadro.
      const same = next && anchor?.pose.face === match.pose.face
      this.start = { pose: same ? anchor.pose : match.pose, base: state, expected }
    }
    const sight = { pose: match.pose, lattice: this.smooth(seen.lattice, match.pose) }
    this.last = sight
    this.anchor = { pose: match.pose, lattice: seen.lattice }
    // Una pose adivinada no enseña nada sobre dónde está arriba: se sigue suponiendo blanco.
    if (!match.guessed) {
      const { down } = axesOf(match.pose)
      this.up = [-down[0], -down[1], -down[2]]
      this.oriented = true
    }

    const { explains } = match
    const has = (move: Move | null) => explains.find((h) => sameMove(h.move, move))
    let found: Hypothesis | undefined
    let hidden = false
    if (!has(null)) {
      found = (expected && has(expected)) || (explains.length === 1 ? explains[0] : undefined)
      // La yema de un dedo puede tener forma y color de sticker. Un solo sticker distinto
      // alcanza para el giro que toca, no para avisar de uno equivocado.
      if (found && !sameMove(found.move, expected ?? null) && this.changes(found, match) < 2)
        found = undefined
      this.status = found ? 'following' : 'unsure'
    } else if (expected?.face === match.pose.face)
      this.status = this.turned(match.colors, match.visible, expected) ? 'turned' : 'facing'
    else {
      // El giro que toca no cambia nada de lo que se ve: o no toca esta cara o está tapado.
      const waiting = expected && has(expected)
      hidden = !!waiting && this.changes(waiting, { pose: match.pose, visible: ALL }) > 0
      if (!hidden) this.status = waiting ? 'blind' : 'following'
    }
    if (hidden) this.cover()
    else this.covered = 0
    if (this.status === 'following' && match.guessed) this.status = 'orient'

    // Un giro se informa una vez por racha: si la sesión no lo aplica, no se repite.
    let moved: Move | null = null
    if (found !== this.candidate) {
      this.candidate = found
      this.streak = 0
    }
    if (found && ++this.streak === STEADY_FRAMES) moved = found.move
    return { status: this.status, sight, moved }
  }

  /** La cara está tapada donde hace falta verla: se avisa si dura más que un giro. */
  private cover() {
    if (++this.covered >= COVERED_FRAMES) this.status = 'covered'
    else if (this.status === 'searching') this.status = 'unsure'
  }

  /** Cuántos stickers a la vista cambia el giro de `hypothesis`. */
  private changes(
    { facelets }: Hypothesis,
    { pose, visible }: { pose: Pose; visible: readonly boolean[] },
  ) {
    const before = this.optics.look(this.hypotheses[0].facelets, pose)
    const after = this.optics.look(facelets, pose)
    return after.filter((look, j) => visible[j] && look !== before[j]).length
  }

  /**
   * Si la cara se ve como quedaría después de `expected` sin haber movido el cubo desde que
   * apareció. Puede ser el giro o el cubo rotado en la mano: lo decide la próxima cara que se vea.
   */
  private turned(colors: string, visible: readonly boolean[], expected: Move) {
    const { start, hypotheses, optics } = this
    if (!start) return false
    const at = (h: Hypothesis | undefined) =>
      !!h && key(optics.look(h.facelets, start.pose), visible) === colors
    return at(hypotheses.find((h) => sameMove(h.move, expected))) && !at(hypotheses[0])
  }

  /**
   * La explicación ganadora, si gana con margen: la pose y los estados que la comparten. Con
   * `only`, solo se consideran las poses de esa cara.
   */
  private match(
    { lattice, reading }: Seen<Reading>,
    visible: readonly boolean[],
    only: Face | null,
    expected: Move | undefined,
    continuing: boolean,
  ) {
    const { hypotheses, optics } = this
    const P = POSES.length
    const costs = new Float64Array(hypotheses.length * P).fill(Number.POSITIVE_INFINITY)
    const keys: string[] = new Array(costs.length).fill('')
    let best = 0
    for (let h = 0; h < hypotheses.length; h++) {
      const { facelets } = hypotheses[h]
      for (let p = 0; p < P; p++) {
        if (only !== null && POSES[p].face !== only) continue
        const look = optics.look(facelets, POSES[p])
        const at = h * P + p
        costs[at] = optics.cost(reading, look, visible)
        keys[at] = key(look, visible)
        if (costs[at] < costs[best]) best = at
      }
    }
    let rival = Number.POSITIVE_INFINITY
    for (let at = 0; at < costs.length; at++)
      if (keys[at] !== keys[best] && costs[at] < rival) rival = costs[at]
    const { fit, margin, ratio } = optics.limits
    const clear = rival - costs[best] > margin && rival > costs[best] * ratio
    if (!(costs[best] < fit && clear)) return null

    // Los mismos colores pueden salir de varias poses: una cara pareja se ve igual girada, y
    // girar la cara que mira a la cámara se ve igual que girar el cubo entero. Lo segundo se toma
    // siempre como el cubo: el giro, si lo hubo, aparece en la próxima cara que se vea.
    const face = POSES[best % P].face
    const anchor = this.anchor?.pose.face === face ? this.anchor : null
    const allowed = hypotheses.map(({ move }) => !move || move.face !== face)
    const explainsAt = (p: number) =>
      hypotheses.some((_, h) => allowed[h] && keys[h * P + p] === keys[best])
    let poses = POSES.map((_, p) => p).filter(explainsAt)
    // Varias poses dan los mismos colores y nunca se vio una cara que admitiera una sola: la
    // elegida es una suposición, aunque la continuidad la arrastre de cuadro en cuadro.
    const guessed = poses.length > 1 && !this.oriented
    const still = (p: number) => keys[p] === keys[best]
    if (anchor && continuing) {
      // Siguiendo la cara cuadro a cuadro: girar una capa no la rota en la imagen, y rotarla en
      // la mano no cambia el cubo. Las dos cosas a la vez, de un cuadro al otro, no pasan.
      const steady = poses.filter((p) => this.aligned(POSES[p], lattice, anchor))
      poses = steady.length ? steady : poses.filter(still)
      if (!poses.length) return null
    } else {
      // Una cara que aparece pudo llegar girada de cualquier manera: su rotación no es evidencia
      // de nada. Primero, que no cambió nada; si no, el giro que toca.
      const at = hypotheses.findIndex((h) => sameMove(h.move, expected ?? null))
      const expects = (p: number) => at > 0 && keys[at * P + p] === keys[best]
      const preferred = [poses.filter(still), poses.filter(expects)].find((list) => list.length)
      if (preferred) poses = preferred
    }
    const pose = this.closest(
      poses.map((p) => POSES[p]),
      lattice,
      anchor,
    )
    const p = poseIndex(pose)
    const explains = hypotheses.filter((_, h) => allowed[h] && keys[h * P + p] === keys[best])
    return { pose, explains, colors: keys[best], visible, guessed }
  }

  /** Si en `pose` la cara apunta, en la imagen, más o menos adonde apuntaba en `anchor`. */
  private aligned(pose: Pose, lattice: Lattice, anchor: Sight) {
    const pixels = ([a, b]: readonly [number, number], l: Lattice) => [
      a * l.ux + b * l.vx,
      a * l.uy + b * l.vy,
    ]
    const [x0, y0] = pixels(faceDown(anchor.pose), anchor.lattice)
    const [x1, y1] = pixels(faceDown(pose), lattice)
    // Menos de 45 grados: entre un cuadro y el siguiente no gira más que eso.
    return x0 * x1 + y0 * y1 > Math.SQRT1_2 * Math.hypot(x0, y0) * Math.hypot(x1, y1)
  }

  /** Entre poses igual de creíbles, la que sigue a la última vista de la misma cara. */
  private closest(poses: Pose[], lattice: Lattice, anchor: Sight | null): Pose {
    if (poses.length === 1) return poses[0]
    const { up } = this
    const pixels = ([a, b]: readonly [number, number], l: Lattice) => [
      a * l.ux + b * l.vx,
      a * l.uy + b * l.vy,
    ]
    const score = (pose: Pose) => {
      if (anchor) {
        // El "abajo" de la cara en píxeles, antes y ahora: entre cuadros el giro es chico.
        const [x0, y0] = pixels(faceDown(anchor.pose), anchor.lattice)
        const [x1, y1] = pixels(faceDown(pose), lattice)
        return x0 * x1 + y0 * y1
      }
      const down = axesOf(pose).down
      return -(down[0] * up[0] + down[1] * up[1] + down[2] * up[2])
    }
    return poses.reduce((a, b) => (score(b) > score(a) ? b : a))
  }

  /** Si la grilla está donde estaba la del cuadro anterior: la misma cara, quizás girando. */
  private continues(lattice: Lattice) {
    const last = this.last?.lattice
    if (!last) return false
    const area = (l: Lattice) => Math.abs(l.ux * l.vy - l.uy * l.vx)
    const pitch = Math.sqrt(area(last))
    const scale = area(lattice) / area(last)
    return (
      Math.hypot(lattice.x - last.x, lattice.y - last.y) < MAX_JUMP * pitch &&
      scale < 1.7 &&
      scale > 1 / 1.7
    )
  }

  /** Grilla suavizada, para que las flechas no tiemblen con el ruido del detector. */
  private smooth(lattice: Lattice, pose?: Pose): Lattice {
    const last = this.last?.lattice
    if (!last || (pose && pose.face !== this.last?.pose.face)) return lattice
    const pitch = Math.hypot(last.ux, last.uy)
    const aligned = (lattice.ux * last.ux + lattice.uy * last.uy) / (pitch * pitch) > 0.8
    const near = Math.hypot(lattice.x - last.x, lattice.y - last.y) < pitch * 0.6
    if (!aligned || !near) return lattice
    const k = SMOOTHING
    return {
      x: last.x + (lattice.x - last.x) * k,
      y: last.y + (lattice.y - last.y) * k,
      ux: last.ux + (lattice.ux - last.ux) * k,
      uy: last.uy + (lattice.uy - last.uy) * k,
      vx: last.vx + (lattice.vx - last.vx) * k,
      vy: last.vy + (lattice.vy - last.vy) * k,
    }
  }
}

const sameMove = (a: Move | null, b: Move | null) =>
  a === b || (!!a && !!b && a.face === b.face && a.turns === b.turns)

const ALL: readonly boolean[] = new Array(9).fill(true)

/** Lo que predice una explicación en las celdas a la vista: es lo que la distingue de otra. */
const key = (look: readonly number[], visible: readonly boolean[]) =>
  look.map((c, j) => (visible[j] ? c : '-')).join()
