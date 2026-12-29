import {
  applyMove,
  applyMoves,
  BLANK,
  type Facelets,
  invertMove,
  type Move,
  readPieces,
  SOLVED,
} from '../cube/cube.ts'
import { isCenter } from '../cube/geometry.ts'
import { flip, NOMINAL_SHAPE, type Shape } from '../cube/mirror.ts'
import type { Pose } from '../cube/pose.ts'
import type { PuzzleId } from '../cube/puzzles.ts'
import { mixFrom, randomScramble } from '../cube/scramble.ts'
import { solve, warmUp } from '../cube/solve.ts'
import type { Status } from '../live/follow.ts'
import type { Spans } from '../vision/blocks.ts'
import { Vision } from '../vision/client.ts'
import { NOMINAL, placeFaces } from '../vision/decode.ts'
import { SEEN_SHAPE } from '../vision/decode-mirror.ts'
import type { Lab } from '../vision/oklab.ts'
import type { FaceView } from '../vision/protocol.ts'
import { type Camera, CameraError, closeCamera, openCamera } from './camera.ts'
import { showMixInUrl } from './share.ts'

export type Phase = 'intro' | 'mix' | 'scan' | 'review' | 'solve'

/**
 * El recorrido completo: leer el cubo, confirmarlo y seguir los giros. Los giros arman el cubo
 * o, con `goal` en 'mix', lo dejan igual a una mezcla para competir.
 */
export class Session {
  readonly vision = new Vision()

  phase = $state<Phase>('intro')
  puzzle = $state<PuzzleId>('classic')
  goal = $state<'solve' | 'mix'>('solve')

  // Mezcla para competir
  scramble = $state.raw<readonly Move[]>([])
  /** Cómo queda un cubo armado después de la mezcla: así tienen que terminar todos. */
  readonly target = $derived(applyMoves(SOLVED, this.scramble))
  generating = $state(false)
  generatorFailed = $state(false)

  // Escaneo
  camera = $state.raw<Camera | null>(null)
  cameraError = $state('')
  scans = $state.raw<readonly FaceView[]>([])
  /** Cara (0..5) que ocupa cada lectura en el desplegado, según su centro. */
  readonly slots = $derived(placeFaces(this.scans.map((s) => s.reading[4])))

  // Mirror: las piezas se distinguen por cuánto sobresalen, no por color.
  /** Caras medidas, en el orden en que se piden. */
  views = $state.raw<readonly Spans[]>([])
  /** Cuánto más gruesa es cada capa en este cubo. Sin escaneo, la de fábrica. */
  shape = $state.raw<Shape>(NOMINAL_SHAPE)
  /** La misma forma como la ve la cámara, para la guía en vivo. */
  seenShape = $state.raw<Shape>(SEEN_SHAPE)
  /** Se empezó a mostrar por otra cara que la pedida. */
  misheld = $state(false)

  /** Cómo ve la cámara los seis colores. Sin escaneo, los de fábrica. */
  palette = $state.raw<readonly Lab[]>(NOMINAL)

  // Revisión
  facelets = $state.raw<Facelets>(BLANK)
  doubtful = $state.raw<readonly number[]>([])
  alternative = $state.raw<Facelets | null>(null)
  readonly check = $derived(readPieces(this.facelets))

  // Solución
  moves = $state.raw<readonly Move[]>([])
  step = $state(0)
  solving = $state(false)
  solverFailed = $state(false)
  readonly current = $derived<Move | undefined>(this.moves[this.step])
  /** Cómo debería estar el cubo ahora. */
  readonly now = $derived(applyMoves(this.facelets, this.moves.slice(0, this.step)))

  // Guía en vivo
  /** Qué entiende la cámara del cubo mientras se resuelve. */
  watch = $state.raw<{ status: Status; pose: Pose | null }>({ status: 'searching', pose: null })
  /** El último giro que vio la cámara no era el indicado: hay que deshacerlo o completarlo. */
  slip = $state<'undo' | 'finish' | null>(null)
  /** Con la cámara prendida la guía va sobre el video, salvo que se pida el cubo 3D. */
  prefer3d = $state(false)
  readonly live = $derived(this.phase === 'solve' && !!this.camera && !this.prefer3d)

  /** Prepara una mezcla nueva al azar. */
  async newMix() {
    if (this.generating) return
    this.generating = true
    this.generatorFailed = false
    try {
      this.openMix(await randomScramble())
    } catch (error) {
      console.error(error)
      this.generatorFailed = true
    } finally {
      this.generating = false
    }
  }

  /** Muestra la mezcla, propia o llegada por un link, lista para aplicarla a un cubo. */
  openMix(scramble: readonly Move[]) {
    this.stopCamera()
    this.goal = 'mix'
    this.scramble = scramble
    this.phase = 'mix'
    showMixInUrl(scramble, this.puzzle)
  }

  /** Mezcla otro cubo igual: con la cámara lo lee primero; sin ella, lo supone armado. */
  mixAnother() {
    if (!this.camera || this.prefer3d) return this.mixByHand()
    // Con la misma cámara que se venía usando.
    this.clearScans()
    this.phase = 'scan'
  }

  /** Guía la mezcla en el cubo 3D, giro a giro, desde un cubo armado. */
  mixByHand() {
    this.stopCamera()
    this.prefer3d = false
    this.useNominal()
    this.facelets = SOLVED
    this.moves = this.scramble
    this.step = 0
    this.slip = null
    this.phase = 'solve'
  }

  /** Prende la cámara para leer el cubo. Con `deviceId`, cambia de cámara. */
  async startCamera(deviceId?: string) {
    if (!(await this.openCamera(deviceId))) return
    this.phase = 'scan'
    // Las tablas del solver se arman mientras la persona muestra las caras.
    warmUp().catch(() => {})
  }

  /** Sigue la solución sobre el video, prendiendo la cámara si hace falta. */
  async followWithCamera() {
    this.prefer3d = false
    if (!this.camera) await this.openCamera()
  }

  private async openCamera(deviceId?: string) {
    this.cameraError = ''
    try {
      const next = await openCamera(deviceId)
      if (this.camera) closeCamera(this.camera)
      this.camera = next
      return true
    } catch (error) {
      if (!(error instanceof CameraError)) throw error
      this.cameraError = error.message
      return false
    }
  }

  private stopCamera() {
    if (this.camera) closeCamera(this.camera)
    this.camera = null
  }

  private clearScans() {
    this.scans = []
    this.views = []
    this.misheld = false
  }

  /** Sin escaneo no se sabe cómo es este cubo: se lo supone como sale de fábrica. */
  private useNominal() {
    this.palette = NOMINAL
    this.shape = NOMINAL_SHAPE
    this.seenShape = SEEN_SHAPE
  }

  addView(view: Spans) {
    if (this.views.length < 6) this.views = [...this.views, view]
  }

  /** Vuelve a la cara anterior del Mirror: el orden importa, así que se rehace desde ahí. */
  dropView() {
    this.views = this.views.slice(0, -1)
  }

  addScan(view: FaceView) {
    if (this.scans.length < 6) this.scans = [...this.scans, view]
  }

  dropScan(face: number) {
    this.scans = this.scans.filter((_, i) => this.slots[i] !== face)
  }

  /**
   * Arma el cubo con las seis lecturas. Si no hay dudas pasa directo a los giros, con la cámara
   * prendida para guiar sobre el video; si las hay, a revisarlo.
   */
  async finishScan() {
    if (this.scans.length !== 6) return
    const decoded = await this.vision.decode(this.scans.map((s) => s.reading))
    if (this.phase !== 'scan') return
    this.facelets = decoded.facelets
    this.doubtful = decoded.doubtful
    this.alternative = decoded.alternative
    this.palette = decoded.palette
    const solved = decoded.facelets.every((c, i) => c === SOLVED[i])
    // Un cubo armado no tiene nada que resolver, pero es el punto de partida típico de una mezcla.
    const sure =
      !decoded.doubtful.length && !decoded.alternative && (this.goal === 'mix' || !solved)
    if (sure && (await this.startSolving())) return
    this.phase = 'review'
  }

  /** Lo mismo con las seis caras medidas de un Mirror. */
  async finishViews() {
    if (this.views.length !== 6) return
    const decoded = await this.vision.decodeMirror(this.views)
    if (this.phase !== 'scan') return
    this.facelets = decoded.facelets
    this.doubtful = decoded.doubtful
    this.alternative = null
    this.shape = decoded.shape
    this.seenShape = decoded.seen
    this.misheld = decoded.misheld
    const solved = decoded.facelets.every((c, i) => c === SOLVED[i])
    const sure = !decoded.doubtful.length && !decoded.misheld && (this.goal === 'mix' || !solved)
    if (sure && (await this.startSolving())) return
    this.phase = 'review'
  }

  /**
   * Cambia entre los dos Mirror que existen, uno la imagen en el espejo del otro. Las alturas
   * pintadas se conservan: son las de derecha e izquierda las que cambian de lado.
   */
  flipShape() {
    this.shape = flip(this.shape)
    this.seenShape = flip(this.seenShape)
    const swap = (side: number) => (side === 1 ? 4 : side === 4 ? 1 : side)
    this.facelets = this.facelets.map((side, f) => (isCenter(f) ? side : swap(side)))
  }

  scanAgain() {
    this.clearScans()
    return this.startCamera()
  }

  enterByHand() {
    this.stopCamera()
    this.clearScans()
    this.useNominal()
    this.facelets = BLANK
    this.doubtful = []
    this.alternative = null
    this.phase = 'review'
    warmUp().catch(() => {})
  }

  paint(facelet: number, color: number) {
    if (isCenter(facelet)) return
    this.doubtful = this.doubtful.filter((f) => f !== facelet)
    if (this.facelets[facelet] !== color) this.facelets = this.facelets.with(facelet, color)
  }

  useAlternative() {
    if (!this.alternative) return
    ;[this.facelets, this.alternative] = [this.alternative, this.facelets]
  }

  /** Calcula los giros, para armarlo o para mezclarlo, y pasa a seguirlos. Devuelve si lo logró. */
  async startSolving() {
    if (!this.check.ok || this.solving) return false
    this.solving = true
    this.solverFailed = false
    try {
      const solved = this.facelets.every((c, i) => c === SOLVED[i])
      // Desde un cubo armado se usa la mezcla tal cual, la misma que se lee en el link.
      this.moves =
        this.goal === 'solve'
          ? await solve(this.check.pieces)
          : solved
            ? this.scramble
            : await mixFrom(this.check.pieces, this.scramble)
      this.step = 0
      this.slip = null
      this.phase = 'solve'
      return true
    } catch (error) {
      console.error(error)
      this.solverFailed = true
      return false
    } finally {
      this.solving = false
    }
  }

  /** Cómo queda el cubo después de los primeros `step` giros. */
  stateAt(step: number): Facelets {
    return applyMoves(this.facelets, this.moves.slice(0, step))
  }

  advance(by: 1 | -1) {
    this.step = Math.min(this.moves.length, Math.max(0, this.step + by))
    this.slip = null
  }

  /**
   * La cámara vio que la persona hizo `move`. Si era el indicado se avanza; si deshizo el
   * anterior se retrocede; si no, la solución se corrige para volver al camino.
   */
  observe(move: Move): 'advanced' | 'undone' | 'corrected' {
    const expected = this.moves[this.step]
    const previous = this.moves[this.step - 1]
    const same = (a: Move | undefined, b: Move) => a?.face === b.face && a.turns === b.turns
    if (same(expected, move)) {
      this.advance(1)
      return 'advanced'
    }
    if (previous && same(invertMove(previous), move)) {
      this.advance(-1)
      return 'undone'
    }

    const done = this.moves.slice(0, this.step)
    const rest = this.moves.slice(this.step)
    if (expected?.face === move.face) {
      // Misma capa, otra cantidad: falta la diferencia.
      const left = ((expected.turns - move.turns + 4) % 4) as Move['turns']
      this.moves = [...done, move, { face: move.face, turns: left }, ...rest.slice(1)]
      this.slip = 'finish'
    } else {
      this.moves = [...done, move, invertMove(move), ...rest]
      this.slip = 'undo'
    }
    this.step = done.length + 1
    return 'corrected'
  }

  backToReview() {
    this.phase = 'review'
  }

  restart() {
    this.stopCamera()
    if (this.goal === 'mix') showMixInUrl(null, this.puzzle)
    this.goal = 'solve'
    this.scramble = []
    this.prefer3d = false
    this.clearScans()
    this.useNominal()
    this.facelets = BLANK
    this.moves = []
    this.step = 0
    this.phase = 'intro'
  }
}

/** Mezcla de la portada: se arma sola, giro a giro, y vuelve a empezar. */
export const DEMO_MOVES: readonly Move[] = [
  { face: 1, turns: 1 },
  { face: 0, turns: 3 },
  { face: 2, turns: 2 },
  { face: 1, turns: 3 },
  { face: 0, turns: 1 },
  { face: 2, turns: 1 },
  { face: 0, turns: 2 },
  { face: 1, turns: 1 },
  { face: 2, turns: 3 },
]
export const DEMO_START = DEMO_MOVES.toReversed().reduce(
  (state, { face, turns }) => applyMove(state, { face, turns: (4 - turns) as Move['turns'] }),
  SOLVED,
)
