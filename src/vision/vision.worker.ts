import { BlockDetector, type BlocksView } from './blocks.ts'
import { decode } from './decode.ts'
import { decodeMirror } from './decode-mirror.ts'
import { Detector, type Lattice, sampleCells } from './detect.ts'
import { GUIDE_PITCH, type Seen, type Task } from './protocol.ts'
import type { Image } from './regions.ts'

declare const self: DedicatedWorkerGlobalScope

/** Con esta cantidad de píxeles la detección tarda pocos ms y las costuras siguen visibles. */
const WORK_AREA = 320 * 240

/** Una grilla vista hace más que esto ya no dice dónde buscar la cara. */
const TRACK_MS = 400

const detector = new Detector()
const blocks = new BlockDetector()
/** Última cara vista mientras se guía, para seguirla aunque la tapen los dedos. */
let tracked: { lattice: Lattice; at: number } | null = null
const canvas = new OffscreenCanvas(1, 1)
const context = canvas.getContext('2d', { willReadFrequently: true })!

function read(frame: ImageBitmap): Image {
  const scale = Math.min(1, Math.sqrt(WORK_AREA / (frame.width * frame.height)))
  const width = Math.round(frame.width * scale)
  const height = Math.round(frame.height * scale)
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  context.imageSmoothingQuality = 'medium'
  context.drawImage(frame, 0, 0, width, height)
  frame.close()
  return context.getImageData(0, 0, width, height)
}

/** Recuadro fijo en el centro, para la captura manual cuando la detección no engancha. */
function guide({ width, height }: Image): Lattice {
  const pitch = Math.min(width, height) * GUIDE_PITCH
  return { x: width / 2, y: height / 2, ux: pitch, uy: 0, vx: 0, vy: pitch }
}

/** Detecta sabiendo, si se viene siguiendo la cara, dónde estaba recién. */
function follow<Found extends { lattice: Lattice }>(
  track: boolean,
  detect: (near?: Lattice) => Found | null,
): Found | null {
  const now = performance.now()
  const found = detect(
    track && tracked && now - tracked.at < TRACK_MS ? tracked.lattice : undefined,
  )
  if (track && found) tracked = { lattice: found.lattice, at: now }
  return found
}

function lookMirror(frame: ImageBitmap, track: boolean): Seen<BlocksView> {
  const image = read(frame)
  const face = follow(track, (near) => blocks.detect(image, near))
  return { width: image.width, height: image.height, face }
}

function look(frame: ImageBitmap, useGuide: boolean, track: boolean): Seen {
  const image = read(frame)
  const found = follow(track, (near) => detector.detect(image, near))
  const lattice = found?.lattice ?? (useGuide ? guide(image) : null)
  const size = { width: image.width, height: image.height }
  if (!lattice) return { ...size, face: null }
  const samples = sampleCells(image, lattice)
  return {
    ...size,
    face: {
      lattice,
      reading: samples.map((s) => s.lab),
      stickers: samples.map((s, j) => s.even && (found?.stickers[j] ?? true)),
      css: samples.map((s) => `rgb(${s.rgb.join()})`),
    },
  }
}

function run(task: Task) {
  switch (task.kind) {
    case 'look':
      return look(task.frame, task.useGuide, task.track)
    case 'decode':
      return decode(task.readings)
    case 'look-mirror':
      return lookMirror(task.frame, task.track)
    case 'decode-mirror':
      return decodeMirror(task.views)
  }
}

self.onmessage = ({ data }: MessageEvent<{ id: number; task: Task }>) => {
  self.postMessage({ id: data.id, result: run(data.task) })
}
