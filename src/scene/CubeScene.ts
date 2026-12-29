import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  DoubleSide,
  DynamicDrawUsage,
  ExtrudeGeometry,
  HemisphereLight,
  InstancedMesh,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Quaternion,
  Scene,
  Shape,
  Vector3,
  WebGLRenderer,
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { applyMove, type Facelets, type Move } from '../cube/cube.ts'
import { dot, FACELETS, FACES, FRAMES, type Vec3 } from '../cube/geometry.ts'
import { blockAt, type Shape as Relief, SLOTS, tilesOf } from '../cube/mirror.ts'
import { COLORS } from '../cube/palette.ts'

interface View {
  yaw: number
  pitch: number
}
const HOME: View = { yaw: 0.6, pitch: 0.5 }
/** Izquierda, abajo y atrás casi no se ven desde HOME: la cámara se asoma para mostrarlas. */
const VIEWS: Partial<Record<number, View>> = {
  3: { yaw: 0.6, pitch: -0.42 },
  4: { yaw: -0.6, pitch: 0.5 },
  5: { yaw: 0.6, pitch: 0.82 },
}

const QUARTER_MS = 300
const STICKER = 0.86
const FIT_RADIUS = 2.75
/** Mezclado, un Mirror sobresale por todos lados: se lo mira de más lejos y la flecha se abre. */
const MIRROR_SCALE = 1.28
const FOV = 26
const UNKNOWN = new Color('#3a4045')
const PALETTE = COLORS.map(({ hex }) => new Color(hex))
const SILVER = new Color('#c9ced2')
/** Centro y tamaño de las 27 piezas de un 3x3 común; la del medio no se ve. */
const CUBIES = [-1, 0, 1].flatMap((x) =>
  [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z): Vec3 => [x, y, z])),
)

const vector = (v: Vec3) => new Vector3(...v)
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)
/** Ángulo con signo alrededor de la normal de la cara; el sentido horario es negativo. */
const angleOf = (m: Move) => (m.turns === 3 ? 1 : -m.turns) * (Math.PI / 2)

interface Turn {
  move: Move
  after: Facelets
  start: number
  duration: number
  done: () => void
}

/**
 * Dibuja un cubo a partir de su estado: `show` lo muestra quieto y `turn` anima un giro. No
 * guarda piezas ni acumula rotaciones, así que nunca se puede desincronizar del modelo.
 * Son dos mallas instanciadas y solo se renderiza cuando algo cambia.
 */
export class CubeScene {
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(FOV, 1, 1, 60)
  private readonly bodies: InstancedMesh
  private readonly stickers: InstancedMesh
  private readonly shadow: Mesh
  private readonly arrow: Mesh<BufferGeometry, MeshBasicMaterial>
  private readonly bodyHome = CUBIES.map((c) => new Matrix4().makeTranslation(vector(c)))
  private readonly stickerHome = FACELETS.map(() => new Matrix4())
  private readonly paint3x3 = new MeshLambertMaterial()
  private metal: MeshStandardMaterial | null = null
  /** Con forma, se dibuja un Mirror: el tamaño de cada pieza sale del estado. */
  private shape: Relief | null = null
  private readonly observer: ResizeObserver
  private readonly canvas: HTMLCanvasElement
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)')

  private state: Facelets = []
  private active: Turn | null = null
  private hinted: { move: Move; since: number } | null = null
  private view = { ...HOME }
  private target = { ...HOME }
  private raf = 0
  private lastFrame = 0

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))

    this.bodies = new InstancedMesh(
      new RoundedBoxGeometry(0.985, 0.985, 0.985, 4, 0.1),
      new MeshLambertMaterial({ color: '#15181b' }),
      CUBIES.length,
    )
    this.stickers = new InstancedMesh(stickerGeometry(), this.paint3x3, FACELETS.length)
    for (const mesh of [this.bodies, this.stickers]) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      mesh.frustumCulled = false
    }

    this.shadow = contactShadow()
    this.arrow = new Mesh(
      new BufferGeometry(),
      new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }),
    )
    this.arrow.visible = false
    this.arrow.frustumCulled = false

    // La luz viaja con la cámara: se mire desde donde se mire, los colores se leen igual.
    const key = new DirectionalLight('#fff', 1.6)
    key.position.set(-6, 9, 0)
    this.camera.add(key)
    this.scene.add(
      this.camera,
      this.bodies,
      this.stickers,
      this.shadow,
      this.arrow,
      new HemisphereLight('#fff', '#eef1f3', 1.95),
    )

    this.layout()
    this.place(null, 0)
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(canvas)
    canvas.addEventListener('pointerdown', this.startDrag)
  }

  /** Muestra un estado quieto y cancela lo que se estuviera animando. */
  show(state: Facelets) {
    this.settle()
    if (state !== this.state) this.paint(state)
    this.invalidate()
  }

  /** Pasa a dibujar un Mirror con esa forma o, con `null`, un 3x3 común. */
  setShape(shape: Relief | null) {
    if (shape === this.shape) return
    this.settle()
    this.shape = shape
    if (shape && !this.metal) {
      // El reflejo de una habitación: sin algo que reflejar, el metal se ve negro.
      const generator = new PMREMGenerator(this.renderer)
      const { texture } = generator.fromScene(new RoomEnvironment(), 0.03)
      generator.dispose()
      this.metal = new MeshStandardMaterial({
        metalness: 1,
        roughness: 0.16,
        envMap: texture,
        envMapIntensity: 0.62,
      })
    }
    this.stickers.material = shape && this.metal ? this.metal : this.paint3x3
    this.shadow.scale.setScalar(this.scale)
    this.shadow.position.y = shape ? -2.15 : -1.62
    if (this.state.length) this.paint(this.state)
    this.hint(this.hinted?.move ?? null)
  }

  private get scale() {
    return this.shape ? MIRROR_SCALE : 1
  }

  /** Gira una capa desde el estado actual. Si había otro giro en curso, lo completa. */
  turn(move: Move): Promise<void> {
    this.settle()
    this.hint(null)
    this.target = { ...(VIEWS[move.face] ?? HOME) }
    return new Promise((done) => {
      this.active = {
        move,
        after: applyMove(this.state, move),
        start: performance.now(),
        duration: this.calm.matches ? 1 : QUARTER_MS * (move.turns === 2 ? 1.5 : 1),
        done,
      }
      this.invalidate()
    })
  }

  /** Señala el próximo giro con una flecha y un amague de la capa. `null` lo quita. */
  hint(move: Move | null) {
    if (!move) {
      if (this.hinted) this.place(null, 0)
      this.hinted = null
      this.arrow.visible = false
    } else {
      this.target = { ...(VIEWS[move.face] ?? HOME) }
      this.hinted = { move, since: performance.now() }
      this.arrow.geometry.dispose()
      this.arrow.geometry = arrowGeometry(move, this.target, this.scale)
      this.arrow.visible = true
    }
    this.invalidate()
  }

  lookHome() {
    this.target = { ...HOME }
    this.invalidate()
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    this.observer.disconnect()
    this.canvas.removeEventListener('pointerdown', this.startDrag)
    this.scene.traverse((node) => {
      if (!(node instanceof Mesh)) return
      node.geometry.dispose()
      node.material.map?.dispose()
      node.material.dispose()
    })
    this.metal?.envMap?.dispose()
    this.metal?.dispose()
    this.paint3x3.dispose()
    this.renderer.dispose()
  }

  private paint(state: Facelets) {
    this.state = state
    state.forEach((color, i) => {
      this.stickers.setColorAt(i, color < 0 ? UNKNOWN : this.shape ? SILVER : PALETTE[color])
    })
    this.stickers.instanceColor!.needsUpdate = true
    this.layout()
    this.place(null, 0)
  }

  /** Dónde va cada pieza y cada sticker con el cubo quieto. En un Mirror depende del estado. */
  private layout() {
    const { shape, state } = this
    const blocks = shape && state.length ? SLOTS.map((_, i) => blockAt(state, shape, i)) : null
    const tiles = shape && state.length ? tilesOf(state, shape) : null
    CUBIES.forEach((cubie, i) => {
      const slot = SLOTS.findIndex((s) => s.cubie.every((c, k) => c === cubie[k]))
      const block = blocks?.[slot]
      this.bodyHome[i].makeTranslation(vector(block?.center ?? cubie))
      if (block) this.bodyHome[i].scale(vector(block.size))
    })
    FACELETS.forEach(({ cubie, normal, face }, i) => {
      const { right, down } = FRAMES[FACES[face]]
      const n = vector(normal)
      const home = this.stickerHome[i].makeBasis(vector(right), vector(down).negate(), n)
      const tile = tiles?.[i]
      if (!tile || !blocks) {
        home.setPosition(vector(cubie).addScaledVector(n, 0.488))
        return
      }
      const { center, size } = blocks[SLOTS.findIndex((s) => s.facelets.includes(i))]
      const axis = normal.findIndex(Boolean)
      home.setPosition(vector(center).addScaledVector(n, size[axis] * 0.4925 - 0.004))
      // El borde de plástico mide lo mismo en todas las piezas.
      const border = 1 - STICKER
      home.scale(new Vector3((tile.width - border) / STICKER, (tile.height - border) / STICKER, 1))
    })
  }

  /** Coloca todas las piezas con la capa `face` girada `angle` radianes. */
  private place(face: number | null, angle: number) {
    const axis: Vec3 = face === null ? [0, 0, 0] : FRAMES[FACES[face]].normal
    const spin = new Matrix4().makeRotationAxis(vector(axis), angle)
    const matrix = new Matrix4()
    const apply = (mesh: InstancedMesh, home: Matrix4[], cubieOf: (i: number) => Vec3) => {
      home.forEach((m, i) => {
        const turning = face !== null && dot(cubieOf(i), axis) === 1
        mesh.setMatrixAt(i, turning ? matrix.multiplyMatrices(spin, m) : m)
      })
      mesh.instanceMatrix.needsUpdate = true
    }
    apply(this.bodies, this.bodyHome, (i) => CUBIES[i])
    apply(this.stickers, this.stickerHome, (i) => FACELETS[i].cubie)
  }

  private settle() {
    if (!this.active) return
    const { after, done } = this.active
    this.active = null
    this.paint(after)
    done()
  }

  private invalidate() {
    if (this.raf) return
    this.lastFrame = performance.now()
    this.raf = requestAnimationFrame(this.frame)
  }

  private readonly frame = (now: number) => {
    this.raf = 0
    const elapsed = Math.min(50, now - this.lastFrame)
    this.lastFrame = now
    let moving = this.follow(elapsed)

    if (this.active) {
      const t = (now - this.active.start) / this.active.duration
      if (t >= 1) this.settle()
      else {
        this.place(this.active.move.face, angleOf(this.active.move) * easeInOut(Math.max(0, t)))
        moving = true
      }
    } else if (this.hinted && !this.calm.matches) {
      const { move, since } = this.hinted
      const phase = ((now - since) % 1900) / 1900
      const nudge = phase < 0.45 ? Math.sin((phase / 0.45) * Math.PI) ** 2 : 0
      this.place(move.face, Math.sign(angleOf(move)) * nudge * 0.3)
      moving = true
    }

    this.renderer.render(this.scene, this.camera)
    if (moving && !this.raf) this.raf = requestAnimationFrame(this.frame)
  }

  /** Acerca la cámara a `target`. Devuelve si todavía le falta. */
  private follow(elapsed: number) {
    const k = this.calm.matches ? 1 : 1 - Math.exp(-elapsed / 90)
    this.view.yaw += (this.target.yaw - this.view.yaw) * k
    this.view.pitch += (this.target.pitch - this.view.pitch) * k
    const { yaw, pitch } = this.view
    const { aspect } = this.camera
    const half = MathUtils.degToRad(FOV / 2)
    const distance =
      (FIT_RADIUS * this.scale) / Math.sin(Math.atan(Math.tan(half) * Math.min(1, aspect)))
    this.camera.position.setFromSphericalCoords(distance, Math.PI / 2 - pitch, yaw)
    this.camera.lookAt(0, 0, 0)
    this.shadow.visible = pitch > 0.05
    return Math.abs(this.target.yaw - yaw) + Math.abs(this.target.pitch - pitch) > 0.0005
  }

  private resize() {
    const { clientWidth, clientHeight } = this.canvas
    if (!clientWidth || !clientHeight) return
    this.renderer.setSize(clientWidth, clientHeight, false)
    this.camera.aspect = clientWidth / clientHeight
    this.camera.updateProjectionMatrix()
    this.follow(0)
    this.renderer.render(this.scene, this.camera)
  }

  private readonly startDrag = (down: PointerEvent) => {
    this.canvas.setPointerCapture(down.pointerId)
    let { clientX, clientY } = down
    const drag = (e: PointerEvent) => {
      this.target.yaw -= (e.clientX - clientX) * 0.009
      this.target.pitch = MathUtils.clamp(
        this.target.pitch + (e.clientY - clientY) * 0.009,
        -1.4,
        1.4,
      )
      ;({ clientX, clientY } = e)
      this.invalidate()
    }
    const stop = () => this.canvas.removeEventListener('pointermove', drag)
    this.canvas.addEventListener('pointermove', drag)
    this.canvas.addEventListener('lostpointercapture', stop, { once: true })
  }
}

function stickerGeometry() {
  const s = STICKER / 2
  const r = 0.11
  const shape = new Shape()
    .moveTo(-s + r, -s)
    .lineTo(s - r, -s)
    .quadraticCurveTo(s, -s, s, -s + r)
    .lineTo(s, s - r)
    .quadraticCurveTo(s, s, s - r, s)
    .lineTo(-s + r, s)
    .quadraticCurveTo(-s, s, -s, s - r)
    .lineTo(-s, -s + r)
    .quadraticCurveTo(-s, -s, -s + r, -s)
  return new ExtrudeGeometry(shape, {
    depth: 0.012,
    bevelSize: 0.012,
    bevelThickness: 0.012,
    bevelSegments: 2,
    curveSegments: 6,
  })
}

function contactShadow() {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const context = canvas.getContext('2d')!
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  gradient.addColorStop(0, 'rgb(21 24 27 / 0.42)')
  gradient.addColorStop(0.45, 'rgb(21 24 27 / 0.24)')
  gradient.addColorStop(1, 'rgb(21 24 27 / 0)')
  context.fillStyle = gradient
  context.fillRect(0, 0, size, size)
  const mesh = new Mesh(
    new PlaneGeometry(6.4, 6.4),
    new MeshBasicMaterial({ map: new CanvasTexture(canvas), transparent: true, depthWrite: false }),
  )
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = -1.62
  return mesh
}

/** `offset`: un poco hacia afuera de la capa, si no la perspectiva la corre sobre la vecina. */
const ARROW = { radius: 2.3, offset: 1.5, width: 0.13, head: 0.36, headAngle: 0.27, border: 0.07 }
const INK = new Color('#15181b')
const PAPER = new Color('#ffffff')

/**
 * Cinta con punta que abraza la capa en el sentido del giro, centrada hacia la cámara para que
 * la punta nunca quede de canto. Media vuelta lleva dos puntas.
 */
function arrowGeometry(move: Move, view: View, scale: number) {
  const axis = vector(FRAMES[FACES[move.face]].normal)
  const facing = new Vector3().setFromSphericalCoords(1, Math.PI / 2 - view.pitch, view.yaw)
  const origin = facing.projectOnPlane(axis).normalize()
  const sign = Math.sign(angleOf(move))
  const heads = move.turns === 2 ? 2 : 1
  const { radius, offset, width, head, border } = Object.fromEntries(
    Object.entries(ARROW).map(([name, value]) => [name, value * scale]),
  ) as typeof ARROW
  const { headAngle } = ARROW
  const spin = new Quaternion()
  const positions: number[] = []
  const colors: number[] = []

  /** Tramo de cinta entre dos ángulos, cuyo semiancho pasa de `w0` a `w1`. */
  const band = (from: number, to: number, w0: number, w1: number, radius: number, color: Color) => {
    // Se divide en tramos cortos para seguir la curva.
    const steps = Math.max(1, Math.ceil(Math.abs(to - from) / 0.06))
    const corner = (t: number, side: 1 | -1) => {
      const angle = sign * MathUtils.lerp(from, to, t)
      const p = origin.clone().multiplyScalar(radius)
      p.applyQuaternion(spin.setFromAxisAngle(axis, angle))
      p.addScaledVector(axis, offset + side * MathUtils.lerp(w0, w1, t))
      positions.push(p.x, p.y, p.z)
      colors.push(color.r, color.g, color.b)
    }
    for (let i = 0; i < steps; i++) {
      const [a, b] = [i / steps, (i + 1) / steps]
      corner(a, -1)
      corner(a, 1)
      corner(b, 1)
      corner(a, -1)
      corner(b, 1)
      corner(b, -1)
    }
  }

  const edge = border / radius
  const start = heads === 2 ? -0.95 : -0.7
  const tail = -start - heads * headAngle
  band(start - edge, tail, width + border, width + border, radius, PAPER)
  band(start, tail, width, width, radius + 0.02, INK)
  for (let h = 0; h < heads; h++) {
    const at = tail + h * headAngle
    band(at - edge, at + headAngle + 2 * edge, head + 2 * border, 0, radius, PAPER)
    band(at, at + headAngle, head, 0, radius + 0.02, INK)
  }
  return new BufferGeometry()
    .setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
    .setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
}
