import type { Spans } from './blocks.ts'
import type { FaceReading } from './decode.ts'
import type { Result, Task } from './protocol.ts'
import VisionWorker from './vision.worker.ts?worker'

/** Cara visible del worker de visión: una promesa por tarea. */
export class Vision {
  private readonly worker = new VisionWorker()
  private readonly pending = new Map<
    number,
    { resolve: (value: never) => void; reject: (error: Error) => void }
  >()
  private nextId = 0

  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<{ id: number; result: unknown }>) => {
      this.pending.get(data.id)?.resolve(data.result as never)
      this.pending.delete(data.id)
    }
    this.worker.onerror = (event) => {
      for (const { reject } of this.pending.values()) reject(new Error(event.message))
      this.pending.clear()
    }
  }

  look(frame: ImageBitmap, { useGuide = false, track = false } = {}) {
    return this.run({ kind: 'look', frame, useGuide, track }, [frame])
  }

  decode(readings: readonly FaceReading[]) {
    return this.run({ kind: 'decode', readings })
  }

  lookMirror(frame: ImageBitmap, { track = false } = {}) {
    return this.run({ kind: 'look-mirror', frame, track }, [frame])
  }

  decodeMirror(views: readonly Spans[]) {
    return this.run({ kind: 'decode-mirror', views })
  }

  private run<T extends Task>(task: T, transfer: Transferable[] = []): Promise<Result<T['kind']>> {
    return new Promise((resolve, reject) => {
      const id = this.nextId++
      this.pending.set(id, { resolve, reject })
      this.worker.postMessage({ id, task }, transfer)
    })
  }
}
